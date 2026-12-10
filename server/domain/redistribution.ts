import { transferProposalSchema } from "../../shared/schemas.js";
import type {
  Facility,
  ForecastResult,
  InventoryPosition,
  TransferProposal,
} from "../../shared/types.js";

const DONOR_BUFFER_DAYS = 30;
const RECIPIENT_TARGET_COVER_DAYS = 14;
const STOCKOUT_ALERT_DAYS = 7;

/** Propose a transfer only when the donor buffer and recipient timing are feasible. */
export function proposeTransfer(
  donor: InventoryPosition,
  recipient: InventoryPosition,
  donorFacility: Facility,
  recipientFacility: Facility,
  donorForecast: ForecastResult,
  recipientForecast: ForecastResult,
): TransferProposal | null {
  if (!isCompatible(donor, recipient)) return null;
  if (
    !isAtRisk(recipientForecast) ||
    !canReachInTime(recipient, recipientForecast, recipientFacility)
  )
    return null;
  const surplus = getSurplus(donor, donorForecast);
  const requestedUnits = getRequestedUnits(recipient, recipientForecast);
  const units = Math.min(surplus, requestedUnits);
  if (units < 1) return null;

  return transferProposalSchema.parse({
    id: `demo-${donor.medicineId}-${donor.facilityId}-to-${recipient.facilityId}`,
    medicineId: donor.medicineId,
    donorFacilityId: donor.facilityId,
    recipientFacilityId: recipient.facilityId,
    units,
    status: "pending",
    reason: `${donorFacility.name} retains its ${String(DONOR_BUFFER_DAYS)}-day buffer; ${recipientFacility.name} is projected to stock out in about ${formatDays(recipientForecast.stockoutDays)} days.`,
  });
}

function isCompatible(
  donor: InventoryPosition,
  recipient: InventoryPosition,
): boolean {
  return (
    donor.medicineId === recipient.medicineId &&
    donor.facilityId !== recipient.facilityId
  );
}

function isAtRisk(forecast: ForecastResult): boolean {
  return (
    forecast.stockoutDays !== null &&
    forecast.stockoutDays <= STOCKOUT_ALERT_DAYS
  );
}

function canReachInTime(
  position: InventoryPosition,
  forecast: ForecastResult,
  facility: Facility,
): boolean {
  return (
    forecast.stockoutDays !== null &&
    position.units > forecast.dailyDemand * facility.transportTimeDays
  );
}

function getSurplus(
  position: InventoryPosition,
  forecast: ForecastResult,
): number {
  const bufferedUnits = Math.ceil(forecast.dailyDemand * DONOR_BUFFER_DAYS);
  return Math.max(0, position.units - bufferedUnits);
}

function getRequestedUnits(
  position: InventoryPosition,
  forecast: ForecastResult,
): number {
  const targetUnits = Math.ceil(
    forecast.dailyDemand * RECIPIENT_TARGET_COVER_DAYS,
  );
  return Math.max(0, targetUnits - position.units);
}

function formatDays(days: number | null): string {
  return days === null ? "unknown" : days.toFixed(1);
}
