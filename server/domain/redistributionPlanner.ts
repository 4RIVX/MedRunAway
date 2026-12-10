import {
  redistributionInputSchema,
  redistributionPlanSchema,
  transferProposalSchema,
} from "../../shared/schemas.js";
import type {
  BatchTransferAllocation,
  RedistributionDonor,
  RedistributionInput,
  RedistributionPlan,
  RejectedAlternative,
  TransferProposal,
} from "../../shared/types.js";

const MILLIS_PER_DAY = 86_400_000;
const MAX_HASH = (1n << 64n) - 1n;
const FNV_OFFSET = 14_695_981_039_346_656_037n;
const FNV_PRIME = 1_099_511_628_211n;

interface DonorPlan {
  transfer: TransferProposal | null;
  allocations: BatchTransferAllocation[];
  rejection: RejectedAlternative | null;
}

/** Allocate only validated, reachable, shelf-stable surplus across donors. */
export function recommendRedistribution(
  input: RedistributionInput,
): RedistributionPlan {
  const validated = redistributionInputSchema.parse(input);
  validateDonorInventory(validated.donors);
  const donors = [...validated.donors].sort(compareDonors);
  const allocationLimit = Math.min(
    validated.recipientDemandUnits,
    validated.recipientAvailableCapacityUnits,
  );
  const planned = planAllDonors(donors, validated, allocationLimit);
  const allocatedUnits = planned.transfers.reduce(
    (total, transfer) => total + transfer.units,
    0,
  );
  const result = {
    medicineId: validated.medicineId,
    recipientFacilityId: validated.recipientFacilityId,
    requestedUnits: validated.recipientDemandUnits,
    allocatedUnits,
    unallocatedUnits: validated.recipientDemandUnits - allocatedUnits,
    transfers: planned.transfers,
    batchAllocations: planned.batchAllocations,
    reasons: buildReasons(validated, planned.transfers, allocatedUnits),
    rejectedAlternatives: planned.rejectedAlternatives,
  };
  return redistributionPlanSchema.parse(result);
}

function planAllDonors(
  donors: RedistributionDonor[],
  input: RedistributionInput,
  allocationLimit: number,
): {
  transfers: TransferProposal[];
  batchAllocations: BatchTransferAllocation[];
  rejectedAlternatives: RejectedAlternative[];
} {
  const result = {
    transfers: [] as TransferProposal[],
    batchAllocations: [] as BatchTransferAllocation[],
    rejectedAlternatives: [] as RejectedAlternative[],
  };
  let remainingUnits = allocationLimit;
  for (const donor of donors) {
    if (remainingUnits === 0) {
      result.rejectedAlternatives.push(
        rejectForRecipientLimit(donor, input, allocationLimit),
      );
      continue;
    }
    const plan = planDonor(donor, input, remainingUnits);
    if (plan.rejection) {
      result.rejectedAlternatives.push(plan.rejection);
      continue;
    }
    if (!plan.transfer) continue;
    result.transfers.push(plan.transfer);
    result.batchAllocations.push(...plan.allocations);
    remainingUnits -= plan.transfer.units;
  }
  return result;
}

function planDonor(
  donor: RedistributionDonor,
  input: RedistributionInput,
  remainingNeed: number,
): DonorPlan {
  const failed = getDonorFailure(donor, input);
  if (failed) return { transfer: null, allocations: [], rejection: failed };
  const surplus = getDonorSurplus(donor);
  const eligibleBatches = donor.batches
    .filter((batch) => hasShelfLifeOnArrival(batch.expiresOn, donor, input))
    .sort(
      (left, right) =>
        left.expiresOn.localeCompare(right.expiresOn) ||
        left.id.localeCompare(right.id),
    );
  if (eligibleBatches.length === 0) {
    return {
      transfer: null,
      allocations: [],
      rejection: createRejection(
        donor,
        "batch_shelf_life",
        surplus,
        "No batch retains the required shelf life after transit.",
      ),
    };
  }
  return allocateEligibleBatches(
    donor,
    eligibleBatches,
    input,
    surplus,
    remainingNeed,
  );
}

function allocateEligibleBatches(
  donor: RedistributionDonor,
  batches: RedistributionDonor["batches"],
  input: RedistributionInput,
  surplus: number,
  remainingNeed: number,
): DonorPlan {
  let donorSurplus = surplus;
  let donorAllocation = 0;
  const allocations: BatchTransferAllocation[] = [];
  for (const batch of batches) {
    const availableUnits = Math.min(batch.quantity, donorSurplus);
    const units = Math.min(availableUnits, remainingNeed - donorAllocation);
    if (units <= 0) continue;
    allocations.push({
      batchId: batch.id,
      donorFacilityId: donor.donorFacilityId,
      recipientFacilityId: input.recipientFacilityId,
      units,
    });
    donorAllocation += units;
    donorSurplus -= units;
    if (donorAllocation === remainingNeed) break;
  }
  if (donorAllocation === 0) {
    return {
      transfer: null,
      allocations,
      rejection: createRejection(
        donor,
        "batch_shelf_life",
        surplus,
        "Eligible batches have no transferable units.",
      ),
    };
  }
  return {
    transfer: makeTransfer(donor, input, donorAllocation, allocations.length),
    allocations,
    rejection: null,
  };
}

function getDonorFailure(
  donor: RedistributionDonor,
  input: RedistributionInput,
): RejectedAlternative | null {
  if (donor.medicineId !== input.medicineId) {
    return createRejection(
      donor,
      "medicine_mismatch",
      donor.onHandUnits,
      "Donor holds a different medicine.",
    );
  }
  if (donor.donorFacilityId === input.recipientFacilityId) {
    return createRejection(
      donor,
      "same_facility",
      donor.onHandUnits,
      "Donor and recipient are the same facility.",
    );
  }
  if (donor.transportDays >= input.recipientStockoutDays) {
    return createRejection(
      donor,
      "transit_cutoff",
      getDonorSurplus(donor),
      "Transit would not arrive before the projected stockout.",
    );
  }
  if (getDonorSurplus(donor) === 0) {
    const reserve = getRequiredDonorReserve(donor);
    const constraint =
      reserve >= donor.onHandUnits && reserve > 0
        ? "donor_buffer"
        : "donor_surplus";
    return createRejection(
      donor,
      constraint,
      0,
      "Donor stock cannot preserve its safety stock and post-transfer buffer.",
    );
  }
  return null;
}

function getDonorSurplus(donor: RedistributionDonor): number {
  return Math.max(0, donor.onHandUnits - getRequiredDonorReserve(donor));
}

function getRequiredDonorReserve(donor: RedistributionDonor): number {
  return (
    donor.safetyStockUnits +
    Math.ceil(donor.dailyDemand * donor.postTransferBufferDays)
  );
}

function hasShelfLifeOnArrival(
  expiresOn: string,
  donor: RedistributionDonor,
  input: RedistributionInput,
): boolean {
  const daysUntilExpiry = differenceInDays(expiresOn, input.asOfDate);
  const daysOnArrival = daysUntilExpiry - donor.transportDays;
  return daysOnArrival >= input.minimumShelfLifeDaysOnArrival;
}

function makeTransfer(
  donor: RedistributionDonor,
  input: RedistributionInput,
  units: number,
  batchCount: number,
): TransferProposal {
  const reserve = getRequiredDonorReserve(donor);
  return transferProposalSchema.parse({
    id: createTransferId(donor, input),
    medicineId: input.medicineId,
    donorFacilityId: donor.donorFacilityId,
    recipientFacilityId: input.recipientFacilityId,
    units,
    status: "pending",
    reason: `Keeps ${String(reserve)} units reserved at the donor and allocates from ${String(batchCount)} FEFO batch(es).`,
  });
}

function createTransferId(
  donor: RedistributionDonor,
  input: RedistributionInput,
): string {
  const key = `${input.medicineId}|${donor.donorFacilityId}|${input.recipientFacilityId}`;
  let hash = FNV_OFFSET;
  for (const character of key) {
    hash =
      ((hash ^ BigInt(character.codePointAt(0) ?? 0)) * FNV_PRIME) & MAX_HASH;
  }
  return `tr-${hash.toString(36)}`;
}

function rejectForRecipientLimit(
  donor: RedistributionDonor,
  input: RedistributionInput,
  allocationLimit: number,
): RejectedAlternative {
  const failedConstraint =
    input.recipientAvailableCapacityUnits <= allocationLimit
      ? "recipient_storage_capacity"
      : "recipient_demand";
  const reason =
    failedConstraint === "recipient_storage_capacity"
      ? "Recipient storage capacity is already fully allocated."
      : "Recipient demand is already covered by higher-priority donors.";
  return createRejection(
    donor,
    failedConstraint,
    getDonorSurplus(donor),
    reason,
  );
}

function createRejection(
  donor: RedistributionDonor,
  failedConstraint: RejectedAlternative["failedConstraint"],
  availableUnits: number,
  reason: string,
): RejectedAlternative {
  return {
    donorFacilityId: donor.donorFacilityId,
    failedConstraint,
    availableUnits,
    reason,
  };
}

function buildReasons(
  input: RedistributionInput,
  transfers: TransferProposal[],
  allocatedUnits: number,
): string[] {
  const reasons = transfers.map((transfer) => transfer.reason);
  if (input.recipientAvailableCapacityUnits < input.recipientDemandUnits) {
    reasons.push("Recipient storage capacity limits the requested quantity.");
  }
  if (allocatedUnits < input.recipientDemandUnits) {
    reasons.push(
      `Unallocated demand: ${String(input.recipientDemandUnits - allocatedUnits)} units remain after constraints.`,
    );
  }
  return reasons;
}

function validateDonorInventory(donors: RedistributionDonor[]): void {
  const donorIds = new Set<string>();
  const batchIds = new Set<string>();
  for (const donor of donors) {
    if (donorIds.has(donor.donorFacilityId)) {
      throw new Error(
        "Each donor facility must appear once in a redistribution request.",
      );
    }
    donorIds.add(donor.donorFacilityId);
    validateDonorBatches(donor, batchIds);
  }
}

function validateDonorBatches(
  donor: RedistributionDonor,
  batchIds: Set<string>,
): void {
  let batchUnits = 0;
  for (const batch of donor.batches) {
    if (
      batch.facilityId !== donor.donorFacilityId ||
      batch.medicineId !== donor.medicineId
    ) {
      throw new Error(
        "Donor batches must match the donor facility and medicine.",
      );
    }
    if (batchIds.has(batch.id))
      throw new Error(
        "A batch can only appear once in a redistribution request.",
      );
    batchIds.add(batch.id);
    batchUnits += batch.quantity;
  }
  if (batchUnits > donor.onHandUnits) {
    throw new Error("Donor batch totals cannot exceed on-hand inventory.");
  }
}

function compareDonors(
  left: RedistributionDonor,
  right: RedistributionDonor,
): number {
  return (
    left.transportDays - right.transportDays ||
    left.distanceKm - right.distanceKm ||
    left.donorFacilityId.localeCompare(right.donorFacilityId)
  );
}

function differenceInDays(laterDate: string, earlierDate: string): number {
  const later = Date.parse(`${laterDate}T00:00:00.000Z`);
  const earlier = Date.parse(`${earlierDate}T00:00:00.000Z`);
  return Math.round((later - earlier) / MILLIS_PER_DAY);
}
