import {
  auditPageSchema,
  transferProposalSchema,
} from "../../shared/schemas.js";
import type {
  AuditPage,
  Role,
  TransferProposal,
  WorkflowDecision,
  WorkflowState,
} from "../../shared/types.js";
import {
  createWorkflowState,
  recordDataChange,
  recordProposalCreated,
  reviewTransferProposal,
} from "../domain/workflow.js";

/** Read/write interface for the in-memory simulated approval workflow. */
export interface WorkflowRepository {
  listProposals(): TransferProposal[];
  createProposal(
    proposal: TransferProposal,
    actorRole: Role,
    occurredAt: string,
  ): TransferProposal;
  reviewProposal(
    proposalId: string,
    actorRole: Role,
    decision: WorkflowDecision,
    occurredAt: string,
  ): TransferProposal;
  recordDataChange(entityId: string, actorRole: Role, occurredAt: string): void;
  listAuditPage(cursor: number, limit: number): AuditPage;
}

/** Create a process-local repository; data resets when the server restarts. */
export function createInMemoryWorkflowRepository(): WorkflowRepository {
  let state: WorkflowState = createWorkflowState();
  let proposalSequence = 0;
  let auditSequence = 0;

  return {
    listProposals: () => [...state.proposals],
    createProposal: (proposal, actorRole, occurredAt) => {
      const nextSequence = proposalSequence + 1;
      const candidate = transferProposalSchema.parse({
        ...proposal,
        id: `proposal-${String(nextSequence)}`,
        status: "pending",
      });
      const nextState = recordProposalCreated(
        state,
        candidate,
        actorRole,
        `audit-${String(auditSequence + 1)}`,
        occurredAt,
      );
      state = nextState;
      proposalSequence = nextSequence;
      auditSequence += 1;
      return candidate;
    },
    reviewProposal: (proposalId, actorRole, decision, occurredAt) => {
      const nextState = reviewTransferProposal(
        state,
        proposalId,
        actorRole,
        decision,
        `audit-${String(auditSequence + 1)}`,
        occurredAt,
      );
      state = nextState;
      auditSequence += 1;
      const proposal = state.proposals.find((entry) => entry.id === proposalId);
      if (!proposal) throw new Error("Reviewed proposal was not retained.");
      return proposal;
    },
    recordDataChange: (entityId, actorRole, occurredAt) => {
      state = recordDataChange(
        state,
        actorRole,
        entityId,
        `audit-${String(auditSequence + 1)}`,
        occurredAt,
      );
      auditSequence += 1;
    },
    listAuditPage: (cursor, limit) => {
      const newestFirst = [...state.auditEntries].reverse();
      const items = newestFirst.slice(cursor, cursor + limit);
      const nextIndex = cursor + items.length;
      return auditPageSchema.parse({
        items,
        nextCursor: nextIndex < newestFirst.length ? String(nextIndex) : null,
      });
    },
  };
}
