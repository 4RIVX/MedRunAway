import { expiryReportSchema } from "../../shared/schemas.js";
import type {
  AcceptedTransfer,
  Dashboard,
  ExpiryReport,
  Facility,
  ForecastResult,
  Medicine,
  ProcurementPlan,
} from "../../shared/types.js";
import type { DemoScenario } from "../repositories/demoScenario.js";
import { simulateExpiry } from "./expiry.js";
import { calculateProcurementPlan } from "./procurement.js";

const EXPIRY_PLANNING_HORIZON_DAYS = 30;
const PROCUREMENT_PLANNING_HORIZON_DAYS = 30;
const PROCUREMENT_SAFETY_STOCK_DAYS = 7;

/** Simulate FEFO expiry loss and ranked actions for every stock position. */
export function buildExpiryReports(
  scenario: DemoScenario,
  forecasts: Dashboard["forecasts"],
): ExpiryReport[] {
  return scenario.positions.map((position) => {
    const forecast = findForecast(
      forecasts,
      position.facilityId,
      position.medicineId,
    );
    const medicine = findMedicine(scenario.medicines, position.medicineId);
    const facility = findFacility(scenario.facilities, position.facilityId);
    const batches = scenario.batches.filter(
      (batch) =>
        batch.facilityId === position.facilityId &&
        batch.medicineId === position.medicineId,
    );
    const result = simulateExpiry({
      asOfDate: scenario.asOfDate,
      horizonDays: EXPIRY_PLANNING_HORIZON_DAYS,
      dailyDemand: forecast.dailyDemand,
      unitValue: medicine.unitValue,
      transportDays: facility.transportTimeDays,
      batches,
    });
    return expiryReportSchema.parse({
      facilityId: position.facilityId,
      medicineId: position.medicineId,
      result,
    });
  });
}

/** Calculate supplier-aware procurement plans, net of approved transfers. */
export function buildProcurementPlans(
  scenario: DemoScenario,
  forecasts: Dashboard["forecasts"],
  acceptedTransfers: AcceptedTransfer[] = [],
): ProcurementPlan[] {
  return scenario.positions.map((position) => {
    const forecast = findForecast(
      forecasts,
      position.facilityId,
      position.medicineId,
    );
    const supplier = scenario.supplierLeadTimes.find(
      (entry) => entry.medicineId === position.medicineId,
    );
    if (!supplier) {
      throw new Error(`Missing supplier lead time for ${position.medicineId}.`);
    }
    return calculateProcurementPlan({
      asOfDate: scenario.asOfDate,
      facilityId: position.facilityId,
      medicineId: position.medicineId,
      currentStockUnits: position.units,
      dailyDemand: forecast.dailyDemand,
      safetyStockDays: PROCUREMENT_SAFETY_STOCK_DAYS,
      planningHorizonDays: PROCUREMENT_PLANNING_HORIZON_DAYS,
      supplier,
      incomingOrders: scenario.incomingOrders.filter(
        (order) =>
          order.facilityId === position.facilityId &&
          order.medicineId === position.medicineId,
      ),
      acceptedTransfers: acceptedTransfers.filter(
        (transfer) =>
          transfer.recipientFacilityId === position.facilityId &&
          transfer.medicineId === position.medicineId,
      ),
    });
  });
}

function findForecast(
  forecasts: Dashboard["forecasts"],
  facilityId: string,
  medicineId: string,
): ForecastResult {
  const forecast = forecasts.find(
    (entry) =>
      entry.facilityId === facilityId && entry.medicineId === medicineId,
  );
  if (!forecast) {
    throw new Error(`Missing forecast for ${facilityId}/${medicineId}.`);
  }
  return forecast;
}

function findMedicine(medicines: Medicine[], medicineId: string): Medicine {
  const medicine = medicines.find((entry) => entry.id === medicineId);
  if (!medicine) {
    throw new Error(`Unknown medicine: ${medicineId}.`);
  }
  return medicine;
}

function findFacility(facilities: Facility[], facilityId: string): Facility {
  const facility = facilities.find((entry) => entry.id === facilityId);
  if (!facility) {
    throw new Error(`Unknown facility: ${facilityId}.`);
  }
  return facility;
}
