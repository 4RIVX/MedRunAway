import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../server/app.js";

const openServers: Array<ReturnType<ReturnType<typeof createApp>["listen"]>> =
  [];

afterEach(async () => {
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

  it("rejects unknown request keys and creates a fixed validated proposal", async () => {
    const baseUrl = await startTestServer();
    const invalid = await fetch(`${baseUrl}/api/proposals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenarioId: "medicine-x-stockout", extra: "no" }),
    });
    const valid = await fetch(`${baseUrl}/api/proposals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenarioId: "medicine-x-stockout" }),
    });

    expect(invalid.status).toBe(400);
    expect(valid.status).toBe(201);
    expect(await valid.json()).toMatchObject({
      proposal: {
        donorFacilityId: "facility-b",
        recipientFacilityId: "facility-a",
      },
      source: "template",
    });
  });

  it("does not log the request body", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const baseUrl = await startTestServer();
    await fetch(`${baseUrl}/api/proposals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenarioId: "medicine-x-stockout",
        privateMarker: "do-not-log-this",
      }),
    });

    expect(JSON.stringify(log.mock.calls)).not.toContain("do-not-log-this");
    log.mockRestore();
  });
});
