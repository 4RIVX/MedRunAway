import { describe, expect, it } from "vitest";
import {
  createWorkflowState,
  recordDataChange,
  recordProposalCreated,
  reviewTransferProposal,
} from "../../server/domain/workflow.js";
import type { TransferProposal } from "../../shared/types.js";

const proposal: TransferProposal = {
  id: "proposal-x-a",
  medicineId: "medicine-x",
  donorFacilityId: "facility-b",
  recipientFacilityId: "facility-a",
  units: 10,
  status: "pending",
  reason: "Synthetic donor buffer remains protected.",
};
const eventTime = "2026-12-10T12:00:00.000Z";

function createPendingWorkflowState() {
  return recordProposalCreated(
    createWorkflowState(),
    proposal,
    "planner",
    "audit-created",
    eventTime,
  );
}

describe("simulated transfer approval workflow", () => {
  it("creates a pending transfer", () => {
    const initial = createWorkflowState();

    const next = recordProposalCreated(
      initial,
      proposal,
      "planner",
      "audit-created",
      eventTime,
    );

    expect(initial.proposals).toHaveLength(0);
    expect(initial.auditEntries).toHaveLength(0);
    expect(next.proposals).toEqual([proposal]);
    expect(next.auditEntries[0]).toMatchObject({
      actorRole: "planner",
      action: "proposal_created",
      entityId: proposal.id,
    });
    expect(next.auditEntries[0]?.details).toContain("no stock was moved");
  });

  it("blocks viewer mutations", () => {
    const initial = createWorkflowState();

    expect(() =>
      recordProposalCreated(
        initial,
        proposal,
        "viewer",
        "audit-viewer-create",
        eventTime,
      ),
    ).toThrow("Viewer role cannot create proposals");
    expect(() =>
      recordDataChange(
        initial,
        "viewer",
        "medicine-x",
        "audit-viewer-change",
        eventTime,
      ),
    ).toThrow("Viewer role cannot record data changes");
  });

  it("approves pending transfers", () => {
    const pending = createPendingWorkflowState();

    const approved = reviewTransferProposal(
      pending,
      proposal.id,
      "approver",
      "approve",
      "audit-approved",
      eventTime,
    );

    expect(pending.proposals[0]?.status).toBe("pending");
    expect(approved.proposals[0]?.status).toBe("approved");
    expect(approved.auditEntries).toHaveLength(2);
    expect(approved.auditEntries[1]).toMatchObject({
      actorRole: "approver",
      action: "proposal_approved",
      entityId: proposal.id,
    });
    expect(approved.auditEntries[1]?.details).toContain("no stock was moved");
  });

  it("records approver rejections", () => {
    const pending = createPendingWorkflowState();

    const rejected = reviewTransferProposal(
      pending,
      proposal.id,
      "approver",
      "reject",
      "audit-rejected",
      eventTime,
    );

    expect(rejected.proposals[0]?.status).toBe("rejected");
    expect(rejected.auditEntries.map((entry) => entry.action)).toEqual([
      "proposal_created",
      "proposal_rejected",
    ]);
  });

  it("rejects unauthorized and repeated reviews", () => {
    const pending = createPendingWorkflowState();

    expect(() =>
      reviewTransferProposal(
        pending,
        proposal.id,
        "planner",
        "approve",
        "audit-planner-review",
        eventTime,
      ),
    ).toThrow("Only approvers may review");
    expect(() =>
      reviewTransferProposal(
        pending,
        "unknown-proposal",
        "approver",
        "approve",
        "audit-missing",
        eventTime,
      ),
    ).toThrow("Proposal was not found");

    const approved = reviewTransferProposal(
      pending,
      proposal.id,
      "approver",
      "approve",
      "audit-approved",
      eventTime,
    );
    expect(() =>
      reviewTransferProposal(
        approved,
        proposal.id,
        "approver",
        "reject",
        "audit-repeated",
        eventTime,
      ),
    ).toThrow("Only pending proposals may be reviewed");
  });

  it("rejects duplicate IDs", () => {
    const pending = createPendingWorkflowState();

    expect(() =>
      recordProposalCreated(
        pending,
        proposal,
        "planner",
        "audit-another",
        eventTime,
      ),
    ).toThrow("Proposal ID already exists");
    expect(() =>
      recordDataChange(
        pending,
        "planner",
        "medicine-x",
        "audit-created",
        eventTime,
      ),
    ).toThrow("Audit entry ID already exists");
  });

  it("logs data changes without values", () => {
    const next = recordDataChange(
      createWorkflowState(),
      "planner",
      "medicine-x",
      "audit-data-change",
      eventTime,
    );

    expect(next.auditEntries[0]).toMatchObject({
      actorRole: "planner",
      action: "data_changed",
      entityId: "medicine-x",
    });
    expect(next.auditEntries[0]?.details).not.toContain("units");
  });
});
