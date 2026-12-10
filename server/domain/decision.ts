import {
  aiExplanationFactsSchema,
  dashboardSchema,
  explanationSchema,
  proposalResponseSchema,
} from "../../shared/schemas.js";
import type {
  Dashboard,
  AIExplanationFacts,
  Facility,
  InventoryPosition,
  RedistributionDonor,
  RedistributionPlan,
  ProposalResponse,
  ProposalRequest,
  TransferProposal,
} from "../../shared/types.js";
import { explainProposal, explainProposalWithSource } from "../ai/explainer.js";
import { forecastStockout } from "./forecast.js";
import { buildExpiryReports, buildProcurementPlans } from "./analytics.js";
import { proposeTransfer } from "./redistribution.js";
import { getDemoScenario } from "../repositories/demoScenario.js";

const RECIPIENT_TARGET_COVER_DAYS = 14;
const DONOR_SAFETY_STOCK_DAYS = 7;
const DONOR_POST_TRANSFER_BUFFER_DAYS = 30;
const MINIMUM_ARRIVAL_SHELF_LIFE_DAYS = 2;
type ProposalResponseResult = Promise<ProposalResponse | null>;

/** Calculate the complete, deterministic synthetic dashboard model. */
export function buildDashboard(): Dashboard {
  const generatedAt = new Date().toISOString();
  const scenario = getDemoScenario(generatedAt.slice(0, 10));
  const forecasts = scenario.positions.map((position) =>
    forecastStockout(
      position,
      getFacility(scenario.facilities, position.facilityId),
      getSupplierLeadTime(scenario, position.medicineId),
    ),
  );
  const redistributionPlan = buildMedicineXRedistributionPlan(
    scenario,
    forecasts,
  );
  const proposal = buildMedicineXProposal(redistributionPlan);
  const expiryReports = buildExpiryReports(scenario, forecasts);
  const procurementPlans = buildProcurementPlans(scenario, forecasts);

  return dashboardSchema.parse({
    generatedAt,
    source: "synthetic",
    facilities: scenario.facilities,
    medicines: scenario.medicines,
    batches: scenario.batches,
    positions: scenario.positions,
    forecasts,
    expiryReports,
    procurementPlans,
    proposal,
    redistributionPlan,
  });
}

/** Recalculate a selected seeded-medicine plan and explain computed facts. */
export async function buildProposalResponse(
  scenarioId: ProposalRequest["scenarioId"] = "medicine-x-stockout",
): ProposalResponseResult {
  const medicineId = scenarioId.replace("-stockout", "");
  const scenario = getDemoScenario(new Date().toISOString().slice(0, 10));
  const forecasts = scenario.positions.map((position) =>
    forecastStockout(
      position,
      getFacility(scenario.facilities, position.facilityId),
      getSupplierLeadTime(scenario, position.medicineId),
    ),
  );
  const redistributionPlan = buildMedicineRedistributionPlan(
    scenario,
    forecasts,
    medicineId,
  );
  if (!redistributionPlan) return null;
  const proposal = redistributionPlan.transfers[0] ?? null;
  const forecast = forecasts.find(
    (entry) =>
      entry.facilityId === "facility-a" && entry.medicineId === medicineId,
  );
  const medicine = scenario.medicines.find((entry) => entry.id === medicineId);
  const recipient = scenario.facilities.find(
    (entry) => entry.id === "facility-a",
  );
  const procurementFallback = buildProcurementPlans(scenario, forecasts).find(
    (plan) =>
      plan.facilityId === "facility-a" && plan.medicineId === medicineId,
  );
  if (!forecast || !medicine || !recipient || !procurementFallback) return null;
  const donorForecast = proposal
    ? forecasts.find(
        (entry) =>
          entry.facilityId === proposal.donorFacilityId &&
          entry.medicineId === medicineId,
      )
    : undefined;
  const donor = proposal
    ? scenario.facilities.find((entry) => entry.id === proposal.donorFacilityId)
    : undefined;
  const shortageDrivers = buildShortageDrivers(scenario, forecasts, medicineId);
  const facts = aiExplanationFactsSchema.parse({
    medicineName: medicine.name,
    recipientFacilityName: recipient.name,
    donorFacilityName: donor?.name ?? null,
    daysOfCover: forecast.stockoutDays ?? 0,
    dailyDemand: forecast.dailyDemand,
    leadTimeDays: forecast.leadTimeDays,
    transferUnits: proposal?.units ?? 0,
    donorReserveUnits: donorForecast
      ? Math.ceil(donorForecast.dailyDemand * DONOR_SAFETY_STOCK_DAYS) +
        Math.ceil(donorForecast.dailyDemand * DONOR_POST_TRANSFER_BUFFER_DAYS)
      : 0,
    confidence: forecast.confidence,
    shortageDrivers,
  });
  const fallback = proposal
    ? explainProposal(proposal, forecast, recipient)
    : explanationSchema.parse({
        why: shortageDrivers.length
          ? `Computed shortage drivers affect ${shortageDrivers.map((driver) => driver.facilityName).join(", ")}.`
          : `No near-term stockout driver was found for ${medicine.name} at ${recipient.name}; projected cover is ${forecast.stockoutDays?.toFixed(1) ?? "unknown"} days against ${String(forecast.leadTimeDays)} days of lead time.`,
        affectedFacilities: shortageDrivers.map(
          (driver) => driver.facilityName,
        ),
        suggestedAction:
          procurementFallback.recommendation.units > 0
            ? `No safe transfer is available; review the ${String(procurementFallback.recommendation.units)}-unit procurement fallback.`
            : "No safe transfer or reorder is indicated by the current synthetic data.",
        caveats: [
          "Inventory and consumption are synthetic demo data.",
          "Recommendations are planning estimates; no stock or purchase order is moved.",
        ],
      });
  const result = await explainProposalWithSource(facts, fallback);

  return proposalResponseSchema.parse({
    proposal,
    redistributionPlan,
    facts,
    explanation: result.explanation,
    source: result.source,
    procurementFallback,
  });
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
  return buildMedicineRedistributionPlan(scenario, forecasts, "medicine-x");
}

function buildMedicineRedistributionPlan(
  scenario: ReturnType<typeof getDemoScenario>,
  forecasts: Dashboard["forecasts"],
  medicineId: string,
): RedistributionPlan | null {
  const recipient = scenario.positions.find(
    (position) =>
      position.facilityId === "facility-a" &&
      position.medicineId === medicineId,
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

type ShortageDriver = AIExplanationFacts["shortageDrivers"][number];

function buildShortageDrivers(
  scenario: ReturnType<typeof getDemoScenario>,
  forecasts: Dashboard["forecasts"],
  medicineId: string,
): ShortageDriver[] {
  return scenario.positions.flatMap((position) => {
    if (position.medicineId !== medicineId) return [];
    const forecast = forecasts.find(
      (entry) =>
        entry.facilityId === position.facilityId &&
        entry.medicineId === medicineId,
    );
    if (forecast?.stockoutDays === null || !forecast) return [];
    const orders = scenario.incomingOrders.filter(
      (order) =>
        order.facilityId === position.facilityId &&
        order.medicineId === medicineId &&
        ["planned", "confirmed"].includes(order.status),
    );
    const incomingOrderStatus = getIncomingOrderStatus(
      scenario.asOfDate,
      forecast.stockoutDays,
      orders,
    );
    const expiringBatchCount = getBatchesExpiringBeforeUse(
      scenario,
      position.facilityId,
      medicineId,
      forecast.dailyDemand,
    );
    if (
      forecast.stockoutDays > forecast.leadTimeDays &&
      expiringBatchCount === 0
    )
      return [];
    const recentDailyDemand = average(position.history.slice(-14));
    const historicalDailyDemand = average(position.history.slice(0, -14));
    const reasons: ShortageDriver["reasons"] = [];
    if (recentDailyDemand > historicalDailyDemand * 1.05)
      reasons.push("recent_demand_above_history");
    if (forecast.trendPerDay > 0) reasons.push("upward_trend");
    if (forecast.stockoutDays < forecast.leadTimeDays)
      reasons.push("cover_below_lead_time");
    if (incomingOrderStatus === "none") reasons.push("no_incoming_order");
    if (incomingOrderStatus === "late")
      reasons.push("incoming_order_after_stockout");
    if (expiringBatchCount > 0) reasons.push("batch_expires_before_use");
    if (reasons.length === 0) return [];
    return [
      {
        facilityName: getFacility(scenario.facilities, position.facilityId)
          .name as ShortageDriver["facilityName"],
        reasons,
        recentDailyDemand,
        historicalDailyDemand,
        trendPerDay: forecast.trendPerDay,
        daysOfCover: forecast.stockoutDays,
        leadTimeDays: forecast.leadTimeDays,
        incomingOrderStatus,
        expiringBatchCount,
      },
    ];
  });
}

function average(values: Array<number | null>): number {
  const observed = values.filter((value): value is number => value !== null);
  return observed.length === 0
    ? 0
    : observed.reduce((total, value) => total + value, 0) / observed.length;
}

function getIncomingOrderStatus(
  asOfDate: string,
  daysOfCover: number,
  orders: ReturnType<typeof getDemoScenario>["incomingOrders"],
): ShortageDriver["incomingOrderStatus"] {
  if (orders.length === 0) return "none";
  const stockoutDate = new Date(asOfDate);
  stockoutDate.setUTCDate(stockoutDate.getUTCDate() + Math.ceil(daysOfCover));
  return orders.every(
    (order) => order.expectedOn > stockoutDate.toISOString().slice(0, 10),
  )
    ? "late"
    : "on_time";
}

function getBatchesExpiringBeforeUse(
  scenario: ReturnType<typeof getDemoScenario>,
  facilityId: string,
  medicineId: string,
  dailyDemand: number,
): number {
  if (dailyDemand <= 0) return 0;
  let cumulativeUnits = 0;
  return scenario.batches
    .filter(
      (batch) =>
        batch.facilityId === facilityId && batch.medicineId === medicineId,
    )
    .sort((left, right) => left.expiresOn.localeCompare(right.expiresOn))
    .filter((batch) => {
      cumulativeUnits += batch.quantity;
      const daysUntilUse = cumulativeUnits / dailyDemand;
      return (
        batch.expiresOn < addDays(scenario.asOfDate, Math.ceil(daysUntilUse))
      );
    }).length;
}

function addDays(date: string, days: number): string {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function getSupplierLeadTime(
  scenario: ReturnType<typeof getDemoScenario>,
  medicineId: string,
): number {
  return (
    scenario.supplierLeadTimes.find(
      (supplier) => supplier.medicineId === medicineId,
    )?.leadTimeDays ?? 0
  );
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
