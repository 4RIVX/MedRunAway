import { readFile } from "node:fs/promises";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  auditPageSchema,
  expiryReportsResponseSchema,
  predictionsResponseSchema,
  procurementPlansResponseSchema,
  proposalResponseSchema,
  proposalsResponseSchema,
  transferProposalSchema,
} from "../shared/schemas.js";
import { createApp, createStaticCacheHeaders } from "../server/app.js";
import type { Role } from "../shared/types.js";

const openServers: Array<ReturnType<ReturnType<typeof createApp>["listen"]>> =
  [];

interface RawResponse {
  statusCode: number | undefined;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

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

function getGzipResponse(url: string): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      url,
      { headers: { "Accept-Encoding": "gzip" } },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer | string) =>
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)),
        );
        response.on("end", () => {
          resolve({
            statusCode: response.statusCode,
            headers: response.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    request.on("error", reject);
    request.end();
  });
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

function fetchAuditPage(baseUrl: string, cursor?: string): Promise<Response> {
  const url = new URL(`${baseUrl}/api/audit`);
  url.searchParams.set("limit", "1");
  if (cursor) url.searchParams.set("cursor", cursor);
  return fetch(url, { headers: { "X-Demo-Role": "viewer" } });
}

function fetchProcurement(baseUrl: string, role?: Role): Promise<Response> {
  const url = `${baseUrl}/api/procurement`;
  if (!role) return fetch(url);
  return fetch(url, { headers: { "X-Demo-Role": role } });
}

describe("API safety and demo workflow", () => {
  it("serves static assets and predictions", async () => {
    const baseUrl = await startTestServer();
    const robots = await fetch(`${baseUrl}/robots.txt`);
    const favicon = await fetch(`${baseUrl}/favicon.svg`);
    const securityUrl = `${baseUrl}/.well-known/security.txt`;
    const securityContact = await fetch(securityUrl);
    const fallback = await fetch(`${baseUrl}/planner/stock`);
    const unknownFile = await fetch(`${baseUrl}/missing-asset.svg`);
    const predictions = await fetch(`${baseUrl}/api/predictions`);
    const predictionData = predictionsResponseSchema.parse(
      await predictions.json(),
    );

    expect(robots.status).toBe(200);
    expect(favicon.headers.get("content-type")).toContain("image/svg+xml");
    expect(securityContact.status).toBe(200);
    expect(fallback.status).toBe(200);
    expect(await fallback.text()).toContain('id="main-content"');
    expect(unknownFile.status).toBe(404);
    expect(predictionData.items).toHaveLength(48);
  });

  it("returns an uncached health response with security headers", async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/api/health`);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'self'",
    );
    const policy = response.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("style-src 'self'");
    expect(policy).toContain("img-src 'self' data: blob:");
    expect(policy).toContain("connect-src 'self'");
    expect(policy).toContain("font-src 'self'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'self'");
    expect(policy).toContain("form-action 'self'");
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
    expect(result.proposal?.donorFacilityId).toBe("facility-b");
    expect(result.proposal?.recipientFacilityId).toBe("facility-a");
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
    await fetch(`${baseUrl}/api/proposals/sensitive-path-marker/approve`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Demo-Role": "viewer",
      },
      body: "{}",
    });

    expect(JSON.stringify(log.mock.calls)).not.toContain("do-not-log-this");
    expect(JSON.stringify(log.mock.calls)).not.toContain(
      "sensitive-path-marker",
    );
  });

  it("rejects unrecognized fields across API inputs", async () => {
    const baseUrl = await startTestServer();
    const unknownDashboardQuery = await fetch(
      `${baseUrl}/api/dashboard?unexpected=marker`,
    );
    const unknownAuditQuery = await fetch(
      `${baseUrl}/api/audit?limit=1&unexpected=marker`,
      { headers: { "X-Demo-Role": "viewer" } },
    );
    const unknownRole = await fetch(`${baseUrl}/api/proposals`, {
      headers: { "X-Demo-Role": "administrator" },
    });
    const invalidProposalId = await fetch(
      `${baseUrl}/api/proposals/invalid%20id/approve`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Demo-Role": "approver",
        },
        body: "{}",
      },
    );
    const unknownBodyField = await postJson(
      baseUrl,
      "/api/audit/data-change",
      { entityId: "medicine-x", privateNote: "not-accepted" },
      "planner",
    );

    expect(unknownDashboardQuery.status).toBe(400);
    expect(unknownAuditQuery.status).toBe(400);
    expect(unknownRole.status).toBe(401);
    expect(invalidProposalId.status).toBe(400);
    expect(unknownBodyField.status).toBe(400);
  });

  it("documents the security policy and private reporting route", async () => {
    const baseUrl = await startTestServer();
    const contact = await fetch(`${baseUrl}/.well-known/security.txt`);
    const contactText = await contact.text();
    const policy = await readFile(
      new URL("../SECURITY.md", import.meta.url),
      "utf8",
    );

    expect(contact.status).toBe(200);
    expect(contactText).toContain("Contact:");
    expect(contactText).toContain("Policy:");
    expect(contactText).toContain(
      "Canonical: https://medrunway.onrender.com/.well-known/security.txt",
    );
    expect(policy).toContain("## Scope and threat model");
    expect(policy).toContain("Report security issues privately");
    expect(policy).toContain("Security Advisories");
  });

  it("returns 404 for dotfiles without hiding the well-known contact file", async () => {
    const baseUrl = await startTestServer();
    const environmentFile = await fetch(`${baseUrl}/.env`);
    const gitConfig = await fetch(`${baseUrl}/.git/config`);
    const securityContact = await fetch(`${baseUrl}/.well-known/security.txt`);

    expect(environmentFile.status).toBe(404);
    expect(gitConfig.status).toBe(404);
    expect(securityContact.status).toBe(200);
  });

  it("rejects malformed audit pagination and non-empty review requests", async () => {
    const baseUrl = await startTestServer();
    const invalidAudit = await fetch(`${baseUrl}/api/audit?limit=99999`, {
      headers: { "X-Demo-Role": "viewer" },
    });
    const invalidReview = await postJson(
      baseUrl,
      "/api/proposals/proposal-example/approve",
      { unexpected: true },
      "approver",
    );

    expect(invalidAudit.status).toBe(400);
    expect(invalidReview.status).toBe(400);
  });

  it("returns a no-transfer proposal result without inventing a transfer", async () => {
    const baseUrl = await startTestServer();
    const response = await postJson(
      baseUrl,
      "/api/proposals",
      { scenarioId: "medicine-y-stockout" },
      "planner",
    );
    const result = proposalResponseSchema.parse(await response.json());

    expect(response.status).toBe(201);
    expect(result.proposal).toBeNull();
    expect(result.redistributionPlan.transfers).toEqual([]);
    expect(result.procurementFallback.medicineId).toBe("medicine-y");
  });

  it("only gives hashed assets a year-long immutable cache", async () => {
    const baseUrl = await startTestServer();
    const shortCachePaths = [
      "/",
      "/favicon.svg",
      "/robots.txt",
      "/.well-known/security.txt",
    ];
    for (const path of shortCachePaths) {
      const response = await fetch(`${baseUrl}${path}`);
      expect(response.headers.get("cache-control"), path).toContain("no-cache");
    }
    const staticDirectory = resolve("test-static");
    const setHeaders = createStaticCacheHeaders(staticDirectory);
    const response = { setHeader: vi.fn() };
    setHeaders(
      response as unknown as import("express").Response,
      resolve(staticDirectory, "assets", "index-12345678.js"),
    );

    expect(response.setHeader).toHaveBeenCalledWith(
      "Cache-Control",
      "public, max-age=31536000, immutable",
    );
    response.setHeader.mockClear();
    setHeaders(
      response as unknown as import("express").Response,
      resolve(staticDirectory, "favicon.svg"),
    );
    expect(response.setHeader).toHaveBeenCalledWith(
      "Cache-Control",
      "no-cache",
    );
  });

  it("gzips text responses and varies by accepted encoding", async () => {
    const baseUrl = await startTestServer();
    const response = await getGzipResponse(`${baseUrl}/`);
    const vary = response.headers.vary?.toLowerCase() ?? "";

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-encoding"]).toBe("gzip");
    expect(vary).toContain("accept-encoding");
    expect(gunzipSync(response.body).toString("utf8")).toContain(
      "See the stockout before it happens.",
    );
  });

  it("never returns or logs a submitted API-key marker", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const baseUrl = await startTestServer();
    const marker = "test-api-key-marker-never-expose";
    const invalidBody = await postJson(
      baseUrl,
      "/api/proposals",
      { scenarioId: "medicine-x-stockout", apiKey: marker },
      "planner",
    );
    const invalidQuery = await fetch(
      `${baseUrl}/api/dashboard?apiKey=${encodeURIComponent(marker)}`,
    );
    const responseText = `${await invalidBody.text()} ${await invalidQuery.text()}`;

    expect(invalidBody.status).toBe(400);
    expect(invalidQuery.status).toBe(400);
    expect(responseText).not.toContain(marker);
    expect(
      JSON.stringify([...info.mock.calls, ...error.mock.calls]),
    ).not.toContain(marker);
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
    const proposalId = created.proposal?.id;
    expect(proposalId).toBeTruthy();
    if (!proposalId) throw new Error("Expected a proposal for Medicine X.");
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
    const latestAudit = await fetchAuditPage(baseUrl);
    const olderAudit = await fetchAuditPage(baseUrl, "1");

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
    const unauthorizedProcurement = await fetchProcurement(baseUrl);
    const procurementResponse = await fetchProcurement(baseUrl, "viewer");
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

  it("rejects bad media types and oversized JSON", async () => {
    const baseUrl = await startTestServer();
    const unsupported = await fetch(`${baseUrl}/api/proposals`, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain",
        "X-Demo-Role": "planner",
      },
      body: "{}",
    });
    const oversized = await fetch(`${baseUrl}/api/proposals`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Demo-Role": "planner",
      },
      body: JSON.stringify({
        scenarioId: "medicine-x-stockout",
        padding: "x".repeat(20_000),
      }),
    });

    expect(unsupported.status).toBe(415);
    expect(oversized.status).toBe(413);
    expect(await oversized.text()).toBe('{"error":"Request is too large."}');
  });

  it("returns 429 after the API request limit", async () => {
    const log = vi.spyOn(console, "info");
    log.mockImplementation(() => undefined);
    const baseUrl = await startTestServer();
    let status = 0;
    let retryAfter: string | null = null;

    for (let requestCount = 0; requestCount < 125; requestCount += 1) {
      const response = await fetch(`${baseUrl}/api/health`);
      status = response.status;
      retryAfter = response.headers.get("retry-after");
      await response.arrayBuffer();
      if (status === 429) break;
    }

    expect(status).toBe(429);
    expect(retryAfter).toBeTruthy();
    log.mockRestore();
  });
});
