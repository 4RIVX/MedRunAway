import { Router } from "express";
import { proposalRequestSchema } from "../../shared/schemas.js";
import { buildDashboard, buildProposalResponse } from "../domain/decision.js";

/** Create the versioned API router; request bodies are parsed at this boundary. */
export function createApiRouter(): Router {
  const router = Router();

  router.get("/health", (_request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.json({ status: "ok" });
  });
  router.get("/dashboard", (_request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.json(buildDashboard());
  });
  router.get("/proposals", (_request, response) => {
    response.setHeader("Cache-Control", "no-store");
    const proposal = buildDashboard().proposal;
    response.json(proposal ? [proposal] : []);
  });
  router.post("/proposals", (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    const parsedRequest = proposalRequestSchema.safeParse(request.body);
    if (!parsedRequest.success) {
      response.status(400).json({
        error: "Invalid demo scenario request.",
        fields: parsedRequest.error.issues.map((issue) => issue.path.join(".")),
      });
      return;
    }
    const result = buildProposalResponse();
    if (!result) {
      response.status(409).json({
        error: "No feasible transfer proposal is available for this scenario.",
      });
      return;
    }
    response.status(201).json({ ...result, source: "template" });
  });

  return router;
}
