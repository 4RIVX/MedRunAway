import { dashboardSchema } from "../../shared/schemas.js";
import type {
  Dashboard,
  Facility,
  InventoryPosition,
  TransferProposal,
} from "../../shared/types.js";
import { explainProposal } from "../ai/explainer.js";
import { forecastStockout } from "./forecast.js";
import { proposeTransfer } from "./redistribution.js";
import { getDemoScenario } from "../repositories/demoScenario.js";

/** Calculate the complete, deterministic synthetic dashboard model. */
export function buildDashboard(): Dashboard {
  const scenario = getDemoScenario();
  const forecasts = scenario.positions.map((position) =>
    forecastStockout(
      position,
      getFacility(scenario.facilities, position.facilityId),
    ),
  );
  const proposal = buildMedicineXProposal(
    scenario.positions,
    scenario.facilities,
    forecasts,
  );

  return dashboardSchema.parse({
    generatedAt: new Date().toISOString(),
    source: "synthetic",
    facilities: scenario.facilities,
    medicines: scenario.medicines,
    positions: scenario.positions,
    forecasts,
    proposal,
  });
}

/** Recalculate the fixed demo proposal and its template explanation. */
export function buildProposalResponse(): {
  proposal: TransferProposal;
  explanation: ReturnType<typeof explainProposal>;
} | null {
  const scenario = getDemoScenario();
  const dashboard = buildDashboard();
  const proposal = dashboard.proposal;
  if (!proposal) return null;
  const forecast = dashboard.forecasts.find(
    (entry) =>
      entry.facilityId === proposal.recipientFacilityId &&
      entry.medicineId === proposal.medicineId,
  );
  if (!forecast) return null;
  return {
    proposal,
    explanation: explainProposal(
      proposal,
      forecast,
      getFacility(scenario.facilities, proposal.recipientFacilityId),
    ),
  };
}

function buildMedicineXProposal(
  positions: InventoryPosition[],
  facilities: Facility[],
  forecasts: Dashboard["forecasts"],
): TransferProposal | null {
  const donor = positions.find(
    (position) =>
      position.facilityId === "facility-b" &&
      position.medicineId === "medicine-x",
  );
  const recipient = positions.find(
    (position) =>
      position.facilityId === "facility-a" &&
      position.medicineId === "medicine-x",
  );
  if (!donor || !recipient) return null;
  const donorForecast = forecasts.find(
    (entry) =>
      entry.facilityId === donor.facilityId &&
      entry.medicineId === donor.medicineId,
  );
  const recipientForecast = forecasts.find(
    (entry) =>
      entry.facilityId === recipient.facilityId &&
      entry.medicineId === recipient.medicineId,
  );
  if (!donorForecast || !recipientForecast) return null;
  return proposeTransfer(
    donor,
    recipient,
    getFacility(facilities, donor.facilityId),
    getFacility(facilities, recipient.facilityId),
    donorForecast,
    recipientForecast,
  );
}

function getFacility(facilities: Facility[], facilityId: string): Facility {
  const facility = facilities.find((entry) => entry.id === facilityId);
  if (!facility) throw new Error(`Unknown facility: ${facilityId}`);
  return facility;
}
