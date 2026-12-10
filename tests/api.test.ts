import { afterEach, describe, expect, it, vi } from "vitest";
import {
  auditPageSchema,
  expiryReportsResponseSchema,
  procurementPlansResponseSchema,
  proposalResponseSchema,
  proposalsResponseSchema,
  transferProposalSchema,
} from "../shared/schemas.js";
import { createApp } from "../server/app.js";
import type { Role } from "../shared/types.js";

const openServers: Array<ReturnType<ReturnType<typeof createApp>["listen"]>> =
  [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    openServers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => {
            if (error) reject(error);
            else resolve();
          });
        }),
    ),
  );
});

async function startTestServer(): Promise<string> {
  const server = createApp().listen(0, "127.0.0.1");
  openServers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Test server did not bind a TCP port.");
  return `http://127.0.0.1:${String(address.port)}`;
}

async function postJson(
  baseUrl: string,
  path: string,
  body: unknown,
  role?: Role,
): Promise<Response> {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (role) headers.set("X-Demo-Role", role);
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("API safety and demo workflow", () => {
  it("returns an uncached health response with security headers", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/api/health`);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'self'",
    );
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("permissions-policy")).toContain("camera=()");
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });

  it("validates proposal creation requests", async () => {
    const baseUrl = await startTestServer();
    const invalid = await postJson(
      baseUrl,
      "/api/proposals",
      { scenarioId: "medicine-x-stockout", extra: "no" },
      "planner",
    );
    const valid = await postJson(
      baseUrl,
      "/api/proposals",
      { scenarioId: "medicine-x-stockout" },
      "planner",
    );

    expect(invalid.status).toBe(400);
    expect(valid.status).toBe(201);
    const result = proposalResponseSchema.parse(await valid.json());
    expect(result.proposal.donorFacilityId).toBe("facility-b");
    expect(result.proposal.recipientFacilityId).toBe("facility-a");
    expect(result.source).toBe("template");
  });

  it("does not log the request body", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const baseUrl = await startTestServer();
    await postJson(
      baseUrl,
      "/api/proposals",
      {
        scenarioId: "medicine-x-stockout",
        privateMarker: "do-not-log-this",
      },
      "planner",
    );

    expect(JSON.stringify(log.mock.calls)).not.toContain("do-not-log-this");
  });

  it("requires a role and blocks viewer mutations", async () => {
    const baseUrl = await startTestServer();
    const missingRole = await fetch(`${baseUrl}/api/proposals`);
    const viewerList = await fetch(`${baseUrl}/api/proposals`, {
      headers: { "X-Demo-Role": "viewer" },
    });
    const viewerCreate = await postJson(
      baseUrl,
      "/api/proposals",
      { scenarioId: "medicine-x-stockout" },
      "viewer",
    );

    expect(missingRole.status).toBe(401);
    expect(viewerList.status).toBe(200);
    const viewerProposals = proposalsResponseSchema.parse(
      await viewerList.json(),
    );
    expect(viewerProposals.items).toEqual([]);
    expect(viewerCreate.status).toBe(403);
  });

  it("approves proposals and pages the append-only audit", async () => {
    const baseUrl = await startTestServer();
    const createdResponse = await postJson(
      baseUrl,
      "/api/proposals",
      { scenarioId: "medicine-x-stockout" },
      "planner",
    );
    const created = proposalResponseSchema.parse(await createdResponse.json());
    const proposalId = created.proposal.id;
    const approvedResponse = await postJson(
      baseUrl,
      `/api/proposals/${proposalId}/approve`,
      {},
      "approver",
    );
    const rejectedReview = await postJson(
      baseUrl,
      `/api/proposals/${proposalId}/reject`,
      {},
      "approver",
    );
    const latestAudit = await fetch(`${baseUrl}/api/audit?limit=1`, {
      headers: { "X-Demo-Role": "viewer" },
    });
    const olderAudit = await fetch(`${baseUrl}/api/audit?cursor=1&limit=1`, {
      headers: { "X-Demo-Role": "viewer" },
    });

    expect(approvedResponse.status).toBe(200);
    const approved = transferProposalSchema.parse(
      await approvedResponse.json(),
    );
    expect(approved.status).toBe("approved");
    expect(rejectedReview.status).toBe(409);
    const latestPage = auditPageSchema.parse(await latestAudit.json());
    const olderPage = auditPageSchema.parse(await olderAudit.json());
    expect(latestPage.items[0]?.action).toBe("proposal_approved");
    expect(olderPage.items[0]?.action).toBe("proposal_created");
  });

  it("audits data changes and scopes incoming transfers", async () => {
    const baseUrl = await startTestServer();
    const dataChange = await postJson(
      baseUrl,
      "/api/audit/data-change",
      { entityId: "medicine-x" },
      "planner",
    );
    const auditPage = auditPageSchema.parse(await dataChange.json());
    const expiryResponse = await fetch(`${baseUrl}/api/expiry`);
    const expiry = expiryReportsResponseSchema.parse(
      await expiryResponse.json(),
    );
    const unauthorizedProcurement = await fetch(`${baseUrl}/api/procurement`);
    const procurementResponse = await fetch(`${baseUrl}/api/procurement`, {
      headers: { "X-Demo-Role": "viewer" },
    });
    const procurement = procurementPlansResponseSchema.parse(
      await procurementResponse.json(),
    );

    expect(dataChange.status).toBe(201);
    expect(auditPage.items[0]?.action).toBe("data_changed");
    expect(auditPage.items[0]?.details).not.toContain("units");
    expect(expiry.items).toHaveLength(48);
    expect(unauthorizedProcurement.status).toBe(401);
    expect(procurement.items).toHaveLength(48);
  });
});
