import {
  procurementPlanSchema,
  procurementPlanningInputSchema,
  procurementRecommendationSchema,
} from "../../shared/schemas.js";
import type {
  AcceptedTransfer,
  IncomingOrder,
  ProcurementPlan,
  ProcurementPlanningInput,
  ProcurementRecommendation,
} from "../../shared/types.js";

const MILLIS_PER_DAY = 86_400_000;
const MAX_HASH = (1n << 64n) - 1n;
const FNV_OFFSET = 14_695_981_039_346_656_037n;
const FNV_PRIME = 1_099_511_628_211n;

/** Recommend a reorder quantity from demand, lead time, and expected receipts. */
export function calculateProcurementPlan(
  input: ProcurementPlanningInput,
): ProcurementPlan {
  const validated = procurementPlanningInputSchema.parse(input);
  validateProcurementInputs(validated);
  const cutoffDate = addDays(validated.asOfDate, validated.planningHorizonDays);
  const incomingOrderUnits = getIncomingOrderUnits(validated, cutoffDate);
  const acceptedTransferUnits = getAcceptedTransferUnits(validated, cutoffDate);
  const netAvailableUnits =
    validated.currentStockUnits + incomingOrderUnits + acceptedTransferUnits;
  const safetyStockUnits = Math.ceil(
    validated.dailyDemand * validated.safetyStockDays,
  );
  const leadTimeDemandUnits = Math.ceil(
    validated.dailyDemand * validated.supplier.leadTimeDays,
  );
  const reorderPoint = leadTimeDemandUnits + safetyStockUnits;
  const targetStockUnits =
    Math.ceil(
      validated.dailyDemand *
        (validated.supplier.leadTimeDays + validated.planningHorizonDays),
    ) + safetyStockUnits;
  const orderUnits = applyMinimumOrder(
    Math.max(0, targetStockUnits - netAvailableUnits),
    validated.supplier.minimumOrderQuantity,
  );
  const recommendation = createRecommendation(
    validated,
    orderUnits,
    reorderPoint,
    netAvailableUnits,
    incomingOrderUnits,
    acceptedTransferUnits,
    targetStockUnits,
    cutoffDate,
  );

  return procurementPlanSchema.parse({
    asOfDate: validated.asOfDate,
    facilityId: validated.facilityId,
    medicineId: validated.medicineId,
    planningHorizonDays: validated.planningHorizonDays,
    leadTimeDemandUnits,
    safetyStockUnits,
    targetStockUnits,
    incomingOrderUnits,
    acceptedTransferUnits,
    netAvailableUnits,
    recommendation,
  });
}

function validateProcurementInputs(input: ProcurementPlanningInput): void {
  if (input.supplier.medicineId !== input.medicineId) {
    throw new Error(
      "Supplier lead-time record must match the planned medicine.",
    );
  }
  const transactionIds = new Set<string>();
  for (const order of input.incomingOrders) {
    addUniqueId(transactionIds, order.id);
  }
  for (const transfer of input.acceptedTransfers) {
    addUniqueId(transactionIds, transfer.id);
  }
}

function addUniqueId(ids: Set<string>, id: string): void {
  if (ids.has(id)) throw new Error("Inbound transaction IDs must be unique.");
  ids.add(id);
}

function getIncomingOrderUnits(
  input: ProcurementPlanningInput,
  cutoffDate: string,
): number {
  return input.incomingOrders
    .filter((order) => isIncludedOrder(order, input, cutoffDate))
    .reduce((total, order) => total + order.quantity, 0);
}

function isIncludedOrder(
  order: IncomingOrder,
  input: ProcurementPlanningInput,
  cutoffDate: string,
): boolean {
  return (
    order.facilityId === input.facilityId &&
    order.medicineId === input.medicineId &&
    (order.status === "planned" || order.status === "confirmed") &&
    isWithinPlanningWindow(order.expectedOn, input.asOfDate, cutoffDate)
  );
}

function getAcceptedTransferUnits(
  input: ProcurementPlanningInput,
  cutoffDate: string,
): number {
  return input.acceptedTransfers
    .filter((transfer) => isIncludedTransfer(transfer, input, cutoffDate))
    .reduce((total, transfer) => total + transfer.units, 0);
}

function isIncludedTransfer(
  transfer: AcceptedTransfer,
  input: ProcurementPlanningInput,
  cutoffDate: string,
): boolean {
  return (
    transfer.recipientFacilityId === input.facilityId &&
    transfer.medicineId === input.medicineId &&
    isWithinPlanningWindow(transfer.expectedOn, input.asOfDate, cutoffDate)
  );
}

function isWithinPlanningWindow(
  expectedOn: string,
  asOfDate: string,
  cutoffDate: string,
): boolean {
  return expectedOn >= asOfDate && expectedOn <= cutoffDate;
}

function applyMinimumOrder(
  neededUnits: number,
  minimumOrderQuantity: number,
): number {
  return neededUnits === 0 ? 0 : Math.max(neededUnits, minimumOrderQuantity);
}

function createRecommendation(
  input: ProcurementPlanningInput,
  units: number,
  reorderPoint: number,
  netAvailableUnits: number,
  incomingOrderUnits: number,
  acceptedTransferUnits: number,
  targetStockUnits: number,
  cutoffDate: string,
): ProcurementRecommendation {
  const id = createRecommendationId(input);
  const reason = `Reorder point ${String(reorderPoint)} = ${String(input.supplier.leadTimeDays)} days of lead-time demand (${String(Math.ceil(input.dailyDemand * input.supplier.leadTimeDays))} units) plus ${String(Math.ceil(input.dailyDemand * input.safetyStockDays))} units of safety stock. Target ${String(targetStockUnits)} units through the ${String(input.planningHorizonDays)}-day horizon; ${String(netAvailableUnits)} net units include ${String(input.currentStockUnits)} on hand, ${String(incomingOrderUnits)} due-order, and ${String(acceptedTransferUnits)} approved-transfer units by ${cutoffDate}. Supplier lead time: ${String(input.supplier.leadTimeDays)} days; minimum order quantity: ${String(input.supplier.minimumOrderQuantity)} units; recommend ordering ${String(units)} units.`;
  return procurementRecommendationSchema.parse({
    id,
    facilityId: input.facilityId,
    medicineId: input.medicineId,
    supplierId: input.supplier.supplierId,
    units,
    reorderPoint,
    reason,
  });
}

function createRecommendationId(input: ProcurementPlanningInput): string {
  const key = `${input.asOfDate}|${input.facilityId}|${input.medicineId}|${input.supplier.supplierId}`;
  let hash = FNV_OFFSET;
  for (const character of key) {
    hash =
      ((hash ^ BigInt(character.codePointAt(0) ?? 0)) * FNV_PRIME) & MAX_HASH;
  }
  return `pr-${hash.toString(36)}`;
}

function addDays(date: string, days: number): string {
  const timestamp = Date.parse(`${date}T00:00:00.000Z`) + days * MILLIS_PER_DAY;
  return new Date(timestamp).toISOString().slice(0, 10);
}
