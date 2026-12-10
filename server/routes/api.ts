import {
  Router,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import {
  acceptedTransferSchema,
  auditQuerySchema,
  dataChangeRequestSchema,
  emptyRequestSchema,
  expiryReportsResponseSchema,
  predictionsResponseSchema,
  procurementPlansResponseSchema,
  proposalIdSchema,
  proposalRequestSchema,
  proposalResponseSchema,
  proposalsResponseSchema,
  roleSchema,
  transferProposalSchema,
} from "../../shared/schemas.js";
import type {
  Role,
  TransferProposal,
  WorkflowDecision,
} from "../../shared/types.js";
import { buildProcurementPlans } from "../domain/analytics.js";
import { buildDashboard, buildProposalResponse } from "../domain/decision.js";
import { getDemoScenario } from "../repositories/demoScenario.js";
import {
  createInMemoryWorkflowRepository,
  type WorkflowRepository,
} from "../repositories/workflowRepository.js";
import { runtimeConfig } from "../config/runtime.js";
import { createRateLimiter } from "../lib/rateLimiter.js";

const READ_ROLES: readonly Role[] = ["viewer", "planner", "approver"];
const PLANNER_ROLES: readonly Role[] = ["planner", "approver"];
const APPROVER_ROLES: readonly Role[] = ["approver"];
const MILLIS_PER_DAY = 86_400_000;

/** Build the API router and validate requests at the route boundary. */
export function createApiRouter(
  workflow: WorkflowRepository = createInMemoryWorkflowRepository(),
): Router {
  const router = Router();
  const apiRateLimiter = createRateLimiter({
    windowMs: runtimeConfig.RATE_LIMIT_WINDOW_MS,
    maxRequests: runtimeConfig.API_RATE_LIMIT_PER_WINDOW,
    maxTrackedClients: runtimeConfig.RATE_LIMIT_MAX_CLIENTS,
  });
  const aiRateLimiter = createRateLimiter({
    windowMs: runtimeConfig.RATE_LIMIT_WINDOW_MS,
    maxRequests: runtimeConfig.AI_RATE_LIMIT_PER_WINDOW,
    maxTrackedClients: runtimeConfig.RATE_LIMIT_MAX_CLIENTS,
  });
  router.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });
  router.use(apiRateLimiter);
  router.use((request, response, next) => {
    if (request.path === "/audit") {
      next();
      return;
    }
    if (!emptyRequestSchema.safeParse(request.query).success) {
      response.status(400).json({ error: "Unexpected query parameters." });
      return;
    }
    next();
  });

  router.get("/health", (_request, response) => {
    response.json({ status: "ok" });
  });
  router.get("/dashboard", (_request, response) => {
    response.json(buildDashboard());
  });
  router.get("/predictions", (_request, response) => {
    const dashboard = buildDashboard();
    response.json(
      predictionsResponseSchema.parse({
        source: "synthetic",
        items: dashboard.forecasts,
      }),
    );
  });
  router.get("/expiry", (_request, response) => {
    const dashboard = buildDashboard();
    response.json(
      expiryReportsResponseSchema.parse({
        source: "synthetic",
        items: dashboard.expiryReports,
      }),
    );
  });
  router.get("/procurement", (request, response) => {
    if (!requireRole(request, response, READ_ROLES)) return;
    const dashboard = buildDashboard();
    const scenario = getDemoScenario(dashboard.generatedAt.slice(0, 10));
    const acceptedTransfers = workflow
      .listProposals()
      .filter((proposal) => proposal.status === "approved")
      .map((proposal) => toAcceptedTransfer(proposal, scenario));
    const plans = buildProcurementPlans(
      scenario,
      dashboard.forecasts,
      acceptedTransfers,
    );
    response.json(
      procurementPlansResponseSchema.parse({
        source: "synthetic",
        items: plans,
      }),
    );
  });
  router.get("/proposals", (request, response) => {
    if (!requireRole(request, response, READ_ROLES)) return;
    response.json(
      proposalsResponseSchema.parse({ items: workflow.listProposals() }),
    );
  });
  router.post(
    "/proposals",
    requireJsonContentType,
    aiRateLimiter,
    async (request, response) => {
      const actorRole = requireRole(request, response, PLANNER_ROLES);
      if (!actorRole) return;
      const parsedRequest = proposalRequestSchema.safeParse(request.body);
      if (!parsedRequest.success) {
        response.status(400).json({
          error: "Invalid demo scenario request.",
          fields: parsedRequest.error.issues.map((issue) =>
            issue.path.join("."),
          ),
        });
        return;
      }
      const result = await buildProposalResponse(parsedRequest.data.scenarioId);
      if (!result) {
        response.status(409).json({
          error:
            "No feasible transfer proposal is available for this scenario.",
        });
        return;
      }
      const proposal = result.proposal
        ? workflow.createProposal(
            result.proposal,
            actorRole,
            new Date().toISOString(),
          )
        : null;
      const redistributionPlan = proposal
        ? {
            ...result.redistributionPlan,
            transfers: result.redistributionPlan.transfers.map((transfer) =>
              transfer.id === result.proposal?.id ? proposal : transfer,
            ),
          }
        : result.redistributionPlan;
      response.status(201).json(
        proposalResponseSchema.parse({
          ...result,
          proposal,
          redistributionPlan,
        }),
      );
    },
  );
  registerReviewEndpoint(router, workflow, "approve", "approve");
  registerReviewEndpoint(router, workflow, "reject", "reject");
  router.get("/audit", (request, response) => {
    if (!requireRole(request, response, READ_ROLES)) return;
    const query = auditQuerySchema.safeParse(request.query);
    if (!query.success) {
      response.status(400).json({
        error: "Invalid audit pagination request.",
        fields: query.error.issues.map((issue) => issue.path.join(".")),
      });
      return;
    }
    const cursor = query.data.cursor ? Number(query.data.cursor) : 0;
    response.json(workflow.listAuditPage(cursor, query.data.limit));
  });
  router.post(
    "/audit/data-change",
    requireJsonContentType,
    (request, response) => {
      const actorRole = requireRole(request, response, PLANNER_ROLES);
      if (!actorRole) return;
      const body = dataChangeRequestSchema.safeParse(request.body);
      if (!body.success) {
        response.status(400).json({
          error: "Invalid data-change audit request.",
          fields: body.error.issues.map((issue) => issue.path.join(".")),
        });
        return;
      }
      workflow.recordDataChange(
        body.data.entityId,
        actorRole,
        new Date().toISOString(),
      );
      response.status(201).json(workflow.listAuditPage(0, 1));
    },
  );

  return router;
}

function registerReviewEndpoint(
  router: Router,
  workflow: WorkflowRepository,
  action: "approve" | "reject",
  decision: WorkflowDecision,
): void {
  router.post(
    `/proposals/:proposalId/${action}`,
    requireJsonContentType,
    (request, response) => {
      const actorRole = requireRole(request, response, APPROVER_ROLES);
      if (!actorRole) return;
      const body = emptyRequestSchema.safeParse(request.body ?? {});
      if (!body.success) {
        response.status(400).json({
          error: "Review request body must be empty.",
        });
        return;
      }
      const parsedId = proposalIdSchema.safeParse(request.params.proposalId);
      if (!parsedId.success) {
        response.status(400).json({ error: "Invalid proposal identifier." });
        return;
      }
      const proposal = workflow.reviewProposal(
        parsedId.data,
        actorRole,
        decision,
        new Date().toISOString(),
      );
      response.json(transferProposalSchema.parse(proposal));
    },
  );
}

const requireJsonContentType: RequestHandler = (request, response, next) => {
  if (!request.is(["application/json", "application/*+json"])) {
    response.status(415).json({ error: "Content-Type must be JSON." });
    return;
  }
  next();
};

function requireRole(
  request: Request,
  response: Response,
  allowedRoles: readonly Role[],
): Role | null {
  const parsedRole = roleSchema.safeParse(request.header("x-demo-role"));
  if (!parsedRole.success) {
    response.status(401).json({ error: "Choose a simulated demo role." });
    return null;
  }
  if (!allowedRoles.includes(parsedRole.data)) {
    response.status(403).json({ error: "That demo role is not permitted." });
    return null;
  }
  return parsedRole.data;
}

function toAcceptedTransfer(
  proposal: TransferProposal,
  scenario: ReturnType<typeof getDemoScenario>,
) {
  const donor = scenario.facilities.find(
    (facility) => facility.id === proposal.donorFacilityId,
  );
  if (!donor) {
    throw new Error("Approved transfer donor is not in the demo data.");
  }
  const expectedOn = new Date(
    Date.parse(`${scenario.asOfDate}T00:00:00.000Z`) +
      donor.transportTimeDays * MILLIS_PER_DAY,
  )
    .toISOString()
    .slice(0, 10);
  return acceptedTransferSchema.parse({
    id: proposal.id,
    medicineId: proposal.medicineId,
    recipientFacilityId: proposal.recipientFacilityId,
    units: proposal.units,
    expectedOn,
    status: "approved",
  });
}
