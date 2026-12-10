import {
  forecastResultSchema,
  inventoryPositionSchema,
} from "../../shared/schemas.js";
import type {
  Facility,
  ForecastResult,
  InventoryPosition,
} from "../../shared/types.js";

const FORECAST_WINDOW_DAYS = 14;
const TREND_WINDOW_DAYS = 7;
const MEDIUM_CONFIDENCE_HISTORY_DAYS = 14;
const HIGH_CONFIDENCE_HISTORY_DAYS = 28;
const HIGH_VARIABILITY_LIMIT = 0.8;

/** Build a recency-weighted demand estimate and bounded uncertainty band. */
export function forecastStockout(
  position: InventoryPosition,
  facility: Facility,
): ForecastResult {
  const validatedPosition = inventoryPositionSchema.parse(position);
  const recent = validatedPosition.history.slice(-FORECAST_WINDOW_DAYS);
  const demand = weightedMean(recent);
  const trendPerDay = calculateTrend(validatedPosition.history);
  const dailyDemand = Math.max(0, demand + trendPerDay);
  const variation = standardDeviation(recent);
  const lowerDailyDemand = Math.max(0, dailyDemand - variation);
  const upperDailyDemand = dailyDemand + variation;
  const stockoutDays =
    dailyDemand > 0 ? validatedPosition.units / dailyDemand : null;
  const confidence = calculateConfidence(
    validatedPosition.history.length,
    demand,
    variation,
  );

  return forecastResultSchema.parse({
    facilityId: validatedPosition.facilityId,
    medicineId: validatedPosition.medicineId,
    dailyDemand,
    lowerDailyDemand,
    upperDailyDemand,
    trendPerDay,
    stockoutDays,
    leadTimeDays: facility.transportTimeDays,
    stockoutBeforeLeadTime:
      stockoutDays !== null && stockoutDays < facility.transportTimeDays,
    confidence,
    lowConfidence: confidence === "low",
  });
}

function weightedMean(values: number[]): number {
  if (values.length === 0) return 0;
  const window = values.slice(-FORECAST_WINDOW_DAYS);
  const weightedTotal = window.reduce(
    (total, value, index) => total + value * (index + 1),
    0,
  );
  const totalWeight = (window.length * (window.length + 1)) / 2;
  return weightedTotal / totalWeight;
}

function calculateTrend(history: number[]): number {
  const previous = history.slice(-2 * TREND_WINDOW_DAYS, -TREND_WINDOW_DAYS);
  const recent = history.slice(-TREND_WINDOW_DAYS);
  if (previous.length === 0 || recent.length === 0) return 0;
  return (mean(recent) - mean(previous)) / TREND_WINDOW_DAYS;
}

function calculateConfidence(
  historyDays: number,
  meanDemand: number,
  variation: number,
): "low" | "medium" | "high" {
  if (historyDays < MEDIUM_CONFIDENCE_HISTORY_DAYS || meanDemand === 0)
    return "low";
  if (
    historyDays < HIGH_CONFIDENCE_HISTORY_DAYS ||
    variation / meanDemand > HIGH_VARIABILITY_LIMIT
  )
    return "medium";
  return "high";
}

function mean(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function standardDeviation(values: number[]): number {
  if (values.length < 2) return 0;
  const average = mean(values);
  const variance =
    values.reduce((total, value) => total + (value - average) ** 2, 0) /
    values.length;
  return Math.sqrt(variance);
}
