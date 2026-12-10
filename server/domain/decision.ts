import { dashboardSchema } from "../../shared/schemas.js";
import type {
  Dashboard,
  Facility,
  InventoryPosition,
  RedistributionDonor,
  RedistributionPlan,
  TransferProposal,
} from "../../shared/types.js";
import { explainProposal } from "../ai/explainer.js";
import { forecastStockout } from "./forecast.js";
import { proposeTransfer } from "./redistribution.js";
import { getDemoScenario } from "../repositories/demoScenario.js";

const RECIPIENT_TARGET_COVER_DAYS = 14;
const DONOR_SAFETY_STOCK_DAYS = 7;
const DONOR_POST_TRANSFER_BUFFER_DAYS = 30;
const MINIMUM_ARRIVAL_SHELF_LIFE_DAYS = 2;

/** Calculate the complete, deterministic synthetic dashboard model. */
export function buildDashboard(): Dashboard {
  const generatedAt = new Date().toISOString();
  const scenario = getDemoScenario(generatedAt.slice(0, 10));
  const forecasts = scenario.positions.map((position) =>
    forecastStockout(
      position,
      getFacility(scenario.facilities, position.facilityId),
    ),
  );
  const redistributionPlan = buildMedicineXRedistributionPlan(
    scenario,
    forecasts,
  );
  const proposal = buildMedicineXProposal(redistributionPlan);

  return dashboardSchema.parse({
    generatedAt,
    source: "synthetic",
    facilities: scenario.facilities,
    medicines: scenario.medicines,
    batches: scenario.batches,
    positions: scenario.positions,
    forecasts,
    proposal,
    redistributionPlan,
  });
}

/** Recalculate the fixed demo proposal and its template explanation. */
export function buildProposalResponse(): {
  proposal: TransferProposal;
  redistributionPlan: RedistributionPlan;
  explanation: ReturnType<typeof explainProposal>;
} | null {
  const dashboard = buildDashboard();
  const proposal = dashboard.proposal;
  const redistributionPlan = dashboard.redistributionPlan;
  if (!proposal || !redistributionPlan) return null;
  const forecast = dashboard.forecasts.find(
    (entry) =>
      entry.facilityId === proposal.recipientFacilityId &&
      entry.medicineId === proposal.medicineId,
  );
  if (!forecast) return null;
  return {
    proposal,
    redistributionPlan,
    explanation: explainProposal(
      proposal,
      forecast,
      getFacility(dashboard.facilities, proposal.recipientFacilityId),
    ),
  };
}

function buildMedicineXProposal(
  plan: RedistributionPlan | null,
): TransferProposal | null {
  return plan?.transfers[0] ?? null;
}

/** Build the synthetic Medicine X plan from forecasts and current batch facts. */
export function buildMedicineXRedistributionPlan(
  scenario: ReturnType<typeof getDemoScenario>,
  forecasts: Dashboard["forecasts"],
): RedistributionPlan | null {
  const recipient = scenario.positions.find(
    (position) =>
      position.facilityId === "facility-a" &&
      position.medicineId === "medicine-x",
  );
  if (!recipient) return null;
  const recipientForecast = forecasts.find(
    (entry) =>
      entry.facilityId === recipient.facilityId &&
      entry.medicineId === recipient.medicineId,
  );
  if (!recipientForecast) return null;
  const recipientFacility = getFacility(
    scenario.facilities,
    recipient.facilityId,
  );
  const currentStorageUnits = scenario.positions
    .filter((position) => position.facilityId === recipient.facilityId)
    .reduce((total, position) => total + position.units, 0);
  const requestedUnits = Math.max(
    0,
    Math.ceil(recipientForecast.dailyDemand * RECIPIENT_TARGET_COVER_DAYS) -
      recipient.units,
  );
  const plan = proposeTransfer({
    asOfDate: scenario.asOfDate,
    medicineId: recipient.medicineId,
    recipientFacilityId: recipient.facilityId,
    recipientStockoutDays: recipientForecast.stockoutDays ?? 0,
    recipientDemandUnits: requestedUnits,
    recipientAvailableCapacityUnits: Math.max(
      0,
      recipientFacility.storageCapacityUnits - currentStorageUnits,
    ),
    minimumShelfLifeDaysOnArrival: MINIMUM_ARRIVAL_SHELF_LIFE_DAYS,
    donors: buildDonorCandidates(scenario, recipient, forecasts),
  });
  return plan;
}

function buildDonorCandidates(
  scenario: ReturnType<typeof getDemoScenario>,
  recipient: InventoryPosition,
  forecasts: Dashboard["forecasts"],
): RedistributionDonor[] {
  return scenario.positions
    .filter(
      (position) =>
        position.medicineId === recipient.medicineId &&
        position.facilityId !== recipient.facilityId,
    )
    .flatMap((position) => {
      const forecast = forecasts.find(
        (entry) =>
          entry.facilityId === position.facilityId &&
          entry.medicineId === position.medicineId,
      );
      if (!forecast) return [];
      const facility = getFacility(scenario.facilities, position.facilityId);
      return [
        {
          donorFacilityId: position.facilityId,
          medicineId: position.medicineId,
          onHandUnits: position.units,
          dailyDemand: forecast.dailyDemand,
          safetyStockUnits: Math.ceil(
            forecast.dailyDemand * DONOR_SAFETY_STOCK_DAYS,
          ),
          postTransferBufferDays: DONOR_POST_TRANSFER_BUFFER_DAYS,
          distanceKm: facility.distanceKm,
          transportDays: facility.transportTimeDays,
          batches: scenario.batches.filter(
            (batch) =>
              batch.facilityId === position.facilityId &&
              batch.medicineId === position.medicineId,
          ),
        },
      ];
    });
}

function getFacility(facilities: Facility[], facilityId: string): Facility {
  const facility = facilities.find((entry) => entry.id === facilityId);
  if (!facility) throw new Error(`Unknown facility: ${facilityId}`);
  return facility;
}
