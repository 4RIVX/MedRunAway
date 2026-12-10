// @vitest-environment jsdom

import "vitest-axe/extend-expect";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import {
  buildDashboard,
  buildProposalResponse,
} from "../../server/domain/decision.js";
import {
  auditPageSchema,
  proposalResponseSchema,
} from "../../shared/schemas.js";
import type {
  AuditEntry,
  ProposalRequest,
  Role,
  TransferProposal,
} from "../../shared/types.js";

const canvasContextDescriptor = Object.getOwnPropertyDescriptor(
  HTMLCanvasElement.prototype,
  "getContext",
);

beforeAll(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    configurable: true,
    value: () => null,
  });
});

afterAll(() => {
  if (canvasContextDescriptor) {
    Object.defineProperty(
      HTMLCanvasElement.prototype,
      "getContext",
      canvasContextDescriptor,
    );
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function parseRequestUrl(input: RequestInfo | URL): URL {
  if (input instanceof URL) return input;
  if (typeof input === "string") return new URL(input, "http://localhost");
  return new URL(input.url);
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function waitForStatus(expectedText: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const text = document.getElementById("status-message")?.textContent ?? "";
    if (text.includes(expectedText)) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for status: ${expectedText}`);
}

async function waitForEnabledButton(id: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const button = document.getElementById(id);
    if (button instanceof HTMLButtonElement && !button.disabled) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for button: ${id}`);
}

async function expectNoAccessibilityViolations(): Promise<void> {
  const results = await axe(document.body);
  expect(results.violations).toEqual([]);
}

it("keeps loading, empty, proposal, review, and error states accessible", async () => {
  const html = await readFile(resolve(process.cwd(), "index.html"), "utf8");
  const dashboard = buildDashboard();
  const proposalResponse = await buildProposalResponse();
  if (!proposalResponse?.proposal)
    throw new Error("Synthetic proposal fixture is missing.");
  const proposals: TransferProposal[] = [];
  const auditEntries: AuditEntry[] = [];
  let proposalSequence = 0;
  let auditSequence = 0;
  let failDashboard = false;
  let emptyAnalytics = false;
  let delayDashboard = true;
  let releaseDashboard: (() => void) | null = null;

  const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
    const url = parseRequestUrl(input);
    const path = url.pathname;
    const method = init?.method ?? "GET";
    if (path === "/api/dashboard" && failDashboard) {
      return jsonResponse({ error: "Unavailable" }, 503);
    }
    if (path === "/api/dashboard" && delayDashboard) {
      delayDashboard = false;
      return new Promise<Response>((resolve, reject) => {
        const signal = init?.signal;
        const onAbort = () => {
          releaseDashboard = null;
          reject(new DOMException("Request cancelled.", "AbortError"));
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        releaseDashboard = () => {
          signal?.removeEventListener("abort", onAbort);
          releaseDashboard = null;
          resolve(jsonResponse(dashboard));
        };
      });
    }
    if (path === "/api/dashboard") return jsonResponse(dashboard);
    if (path === "/api/expiry") {
      return jsonResponse({
        source: "synthetic",
        items: emptyAnalytics ? [] : dashboard.expiryReports,
      });
    }
    if (path === "/api/procurement") {
      return jsonResponse({
        source: "synthetic",
        items: emptyAnalytics ? [] : dashboard.procurementPlans,
      });
    }
    if (path === "/api/proposals" && method === "GET") {
      return jsonResponse({ items: proposals });
    }
    if (path === "/api/proposals" && method === "POST") {
      const requestBody = JSON.parse(
        typeof init?.body === "string" ? init.body : "{}",
      ) as ProposalRequest;
      if (requestBody.scenarioId !== "medicine-x-stockout") {
        const noTransfer = await buildProposalResponse(requestBody.scenarioId);
        if (!noTransfer) throw new Error("Selected demo plan is unavailable.");
        return jsonResponse(noTransfer, 201);
      }
      proposalSequence += 1;
      const proposal = {
        ...proposalResponse.proposal,
        id: `proposal-${String(proposalSequence)}`,
      };
      const redistributionPlan = {
        ...proposalResponse.redistributionPlan,
        transfers: proposalResponse.redistributionPlan.transfers.map(
          (transfer) =>
            transfer.id === proposalResponse.proposal?.id ? proposal : transfer,
        ),
      };
      const result = proposalResponseSchema.parse({
        ...proposalResponse,
        proposal,
        redistributionPlan,
      });
      proposals.push(proposal);
      auditSequence += 1;
      auditEntries.unshift(
        createAuditEntry(
          auditSequence,
          "proposal_created",
          proposal.id,
          "planner",
        ),
      );
      return jsonResponse(result, 201);
    }
    if (path.startsWith("/api/proposals/") && method === "POST") {
      const [, , , proposalId, decision] = path.split("/");
      const existing = proposals.find((proposal) => proposal.id === proposalId);
      if (!existing || existing.status !== "pending") {
        return jsonResponse({ error: "Proposal cannot be reviewed." }, 409);
      }
      const status: TransferProposal["status"] =
        decision === "approve" ? "approved" : "rejected";
      const updated: TransferProposal = {
        ...existing,
        status,
      };
      proposals.splice(proposals.indexOf(existing), 1, updated);
      auditSequence += 1;
      auditEntries.unshift(
        createAuditEntry(
          auditSequence,
          decision === "approve" ? "proposal_approved" : "proposal_rejected",
          updated.id,
          "approver",
        ),
      );
      return jsonResponse(updated);
    }
    if (path === "/api/audit") {
      const cursor = Number(url.searchParams.get("cursor") ?? "0");
      const limit = Number(url.searchParams.get("limit") ?? "10");
      const items = auditEntries.slice(cursor, cursor + limit);
      const next = cursor + items.length;
      return jsonResponse(
        auditPageSchema.parse({
          items,
          nextCursor: next < auditEntries.length ? String(next) : null,
        }),
      );
    }
    return jsonResponse({ error: "Not found." }, 404);
  });
  vi.stubGlobal("fetch", mockFetch);
  const parsedHtml = new DOMParser().parseFromString(html, "text/html");
  document.documentElement.innerHTML = parsedHtml.documentElement.innerHTML;
  await import("../../src/main.js");

  await waitForStatus("Loading synthetic inventory");
  await expectNoAccessibilityViolations();
  releaseDashboard?.();
  await waitForStatus("Synthetic dashboard ready.");
  await expectNoAccessibilityViolations();

  emptyAnalytics = true;
  document.getElementById("refresh-button")?.click();
  await waitForEnabledButton("refresh-button");
  await expectNoAccessibilityViolations();

  emptyAnalytics = false;
  document.getElementById("refresh-button")?.click();
  await waitForEnabledButton("refresh-button");
  document.getElementById("propose-button")?.click();
  await waitForStatus("Proposal calculated.");
  expect(document.activeElement?.id).toBe("explanation-heading");
  await expectNoAccessibilityViolations();

  const medicineSelect = document.getElementById("demo-medicine");
  if (!(medicineSelect instanceof HTMLSelectElement))
    throw new Error("Medicine selector is missing.");
  medicineSelect.value = "medicine-y-stockout";
  document.getElementById("propose-button")?.click();
  await waitForStatus("Proposal calculated.");
  expect(document.querySelector(".review-actions")).toBeNull();
  expect(document.getElementById("proposal-content")?.textContent).toContain(
    "Procurement fallback:",
  );
  await expectNoAccessibilityViolations();
  medicineSelect.value = "medicine-x-stockout";
  document.getElementById("propose-button")?.click();
  await waitForStatus("Proposal calculated.");

  const roleSelect = document.getElementById("demo-role");
  if (!(roleSelect instanceof HTMLSelectElement))
    throw new Error("Role selector is missing.");
  roleSelect.value = "approver";
  roleSelect.dispatchEvent(new Event("change", { bubbles: true }));
  await waitForStatus("Synthetic dashboard ready.");
  await expectNoAccessibilityViolations();

  document.querySelector<HTMLButtonElement>(".review-actions button")?.click();
  await waitForStatus("Proposal approved.");
  expect(document.activeElement?.id).toBe("proposal-heading");
  await expectNoAccessibilityViolations();

  document.getElementById("propose-button")?.click();
  await waitForStatus("Proposal calculated.");
  const rejectButton = [
    ...document.querySelectorAll<HTMLButtonElement>(".review-actions button"),
  ].find((button) => button.textContent === "Reject proposal");
  rejectButton?.click();
  await waitForStatus("Proposal rejected.");
  await expectNoAccessibilityViolations();

  for (let index = 0; index < 8; index += 1) {
    auditSequence += 1;
    auditEntries.unshift(
      createAuditEntry(auditSequence, "data_changed", "medicine-x", "planner"),
    );
  }
  document.getElementById("refresh-button")?.click();
  await waitForStatus("Synthetic dashboard ready.");
  const loadMore = document.getElementById("audit-more");
  if (!(loadMore instanceof HTMLButtonElement))
    throw new Error("Audit pagination button is missing.");
  expect(loadMore.disabled).toBe(false);
  loadMore.click();
  await waitForStatus("Audit events loaded.");
  expect(document.getElementById("audit-status")?.textContent).toContain("13");
  await expectNoAccessibilityViolations();

  delayDashboard = true;
  document.getElementById("refresh-button")?.click();
  await waitForStatus("Loading synthetic inventory");
  document.getElementById("cancel-button")?.click();
  await waitForStatus("Request cancelled.");
  await waitForEnabledButton("refresh-button");
  await expectNoAccessibilityViolations();

  failDashboard = true;
  document.getElementById("refresh-button")?.click();
  await waitForStatus("The request did not complete.");
  expect(document.getElementById("error-message")?.hidden).toBe(false);
  await expectNoAccessibilityViolations();
  failDashboard = false;
  document.getElementById("refresh-button")?.click();
  await waitForStatus("Synthetic dashboard ready.");
  await expectNoAccessibilityViolations();
}, 30_000);

function createAuditEntry(
  sequence: number,
  action: AuditEntry["action"],
  entityId: string,
  actorRole: Role,
): AuditEntry {
  return {
    id: `audit-${String(sequence)}`,
    occurredAt: "2026-12-10T12:00:00.000Z",
    actorRole,
    action,
    entityId,
    details: "Simulated event; no source values are stored.",
  };
}
