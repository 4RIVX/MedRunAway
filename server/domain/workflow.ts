import {
  auditEntrySchema,
  roleSchema,
  transferProposalSchema,
  workflowDecisionSchema,
  workflowStateSchema,
} from "../../shared/schemas.js";
import type {
  AuditEntry,
  Role,
  TransferProposal,
  WorkflowDecision,
  WorkflowState,
} from "../../shared/types.js";

const ENTITY_ID_MAX_LENGTH = 48;
const AUDIT_ID_MAX_LENGTH = 48;

/** Expected workflow failures mapped to safe HTTP status codes. */
export class WorkflowError extends Error {
  readonly type = "workflow_error";

  constructor(
    message: string,
    readonly statusCode: 400 | 403 | 404 | 409,
  ) {
    super(message);
    this.name = "WorkflowError";
  }
}

/** Proposal status and audit details determined by an approver's decision. */
interface ReviewOutcome {
  status: "approved" | "rejected";
  action: AuditEntry["action"];
  details: string;
}

/** Create empty immutable state for simulated proposal and audit workflows. */
export function createWorkflowState(): WorkflowState {
  return workflowStateSchema.parse({ proposals: [], auditEntries: [] });
}

/** Append a pending proposal and an audit record for an authorized planner. */
export function recordProposalCreated(
  state: WorkflowState,
  proposal: TransferProposal,
  actorRole: Role,
  auditId: string,
  occurredAt: string,
): WorkflowState {
  const current = workflowStateSchema.parse(state);
  const actor = roleSchema.parse(actorRole);
  const candidate = transferProposalSchema.parse(proposal);
  if (actor === "viewer") {
    throw new WorkflowError("Viewer role cannot create proposals.", 403);
  }
  if (candidate.status !== "pending") {
    throw new WorkflowError(
      "Only pending proposals can enter the approval workflow.",
      409,
    );
  }
  if (current.proposals.some((entry) => entry.id === candidate.id)) {
    throw new WorkflowError("Proposal ID already exists.", 409);
  }
  const audit = createAuditEntry(
    auditId,
    occurredAt,
    actor,
    "proposal_created",
    candidate.id,
    "Created a recommend-only transfer proposal; no stock was moved.",
  );
  return appendWorkflowChanges(
    current,
    [...current.proposals, candidate],
    audit,
  );
}

/** Approve or reject a pending proposal; only an approver may decide. */
export function reviewTransferProposal(
  state: WorkflowState,
  proposalId: string,
  actorRole: Role,
  decision: WorkflowDecision,
  auditId: string,
  occurredAt: string,
): WorkflowState {
  const current = workflowStateSchema.parse(state);
  const actor = roleSchema.parse(actorRole);
  const decisionValue = workflowDecisionSchema.parse(decision);
  const candidateId = parseIdentifier(proposalId, "proposal ID");
  if (actor !== "approver") {
    throw new WorkflowError("Only approvers may review proposals.", 403);
  }
  const proposal = current.proposals.find((entry) => entry.id === candidateId);
  if (!proposal) throw new WorkflowError("Proposal was not found.", 404);
  if (proposal.status !== "pending") {
    throw new WorkflowError("Only pending proposals may be reviewed.", 409);
  }
  const outcome = resolveReviewOutcome(decisionValue);
  const updated = current.proposals.map((entry) => {
    if (entry.id !== candidateId) return entry;
    return { ...entry, status: outcome.status };
  });
  const audit = createAuditEntry(
    auditId,
    occurredAt,
    actor,
    outcome.action,
    candidateId,
    outcome.details,
  );
  return appendWorkflowChanges(current, updated, audit);
}

function resolveReviewOutcome(decision: WorkflowDecision): ReviewOutcome {
  if (decision === "approve") {
    return {
      status: "approved",
      action: "proposal_approved",
      details: "Approver accepted the recommendation; no stock was moved.",
    };
  }
  return {
    status: "rejected",
    action: "proposal_rejected",
    details: "Approver rejected the recommendation; no stock was moved.",
  };
}

/** Append a value-free data-change event for a planner or approver. */
export function recordDataChange(
  state: WorkflowState,
  actorRole: Role,
  entityId: string,
  auditId: string,
  occurredAt: string,
): WorkflowState {
  const current = workflowStateSchema.parse(state);
  const actor = roleSchema.parse(actorRole);
  if (actor === "viewer") {
    throw new WorkflowError("Viewer role cannot record data changes.", 403);
  }
  const audit = createAuditEntry(
    auditId,
    occurredAt,
    actor,
    "data_changed",
    parseIdentifier(entityId, "entity ID"),
    "Synthetic data changed by an authorized user; source values are omitted.",
  );
  return appendWorkflowChanges(current, current.proposals, audit);
}

function createAuditEntry(
  id: string,
  occurredAt: string,
  actorRole: Role,
  action: AuditEntry["action"],
  entityId: string,
  details: string,
): AuditEntry {
  return auditEntrySchema.parse({
    id: parseIdentifier(id, "audit ID", AUDIT_ID_MAX_LENGTH),
    occurredAt,
    actorRole,
    action,
    entityId,
    details,
  });
}

function appendWorkflowChanges(
  state: WorkflowState,
  proposals: TransferProposal[],
  audit: AuditEntry,
): WorkflowState {
  if (state.auditEntries.some((entry) => entry.id === audit.id)) {
    throw new WorkflowError("Audit entry ID already exists.", 409);
  }
  return workflowStateSchema.parse({
    proposals,
    auditEntries: [...state.auditEntries, audit],
  });
}

function parseIdentifier(
  value: string,
  name: string,
  maximumLength = ENTITY_ID_MAX_LENGTH,
): string {
  const identifier = value.trim();
  if (identifier.length === 0 || identifier.length > maximumLength) {
    throw new WorkflowError(`${name} is invalid.`, 400);
  }
  return identifier;
}
