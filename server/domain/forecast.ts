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
const LOW_CONFIDENCE_VARIABILITY_LIMIT = 2;
const MINIMUM_SPIKE_CEILING_UNITS = 1;

/** Build a recency-weighted demand estimate and bounded uncertainty band. */
export function forecastStockout(
  position: InventoryPosition,
  facility: Facility,
  leadTimeDays = facility.transportTimeDays,
): ForecastResult {
  const validatedPosition = inventoryPositionSchema.parse(position);
  const recent = validatedPosition.history.slice(-FORECAST_WINDOW_DAYS);
  const demand = weightedMean(recent);
  const trendPerDay = limitTrend(
    demand,
    calculateTrend(validatedPosition.history),
  );
  const dailyDemand = Math.max(0, demand + trendPerDay);
  const variation = standardDeviation(observedValues(recent));
  const lowerDailyDemand = Math.max(0, dailyDemand - variation);
  const upperDailyDemand = dailyDemand + variation;
  const stockoutDays =
    dailyDemand > 0 ? validatedPosition.units / dailyDemand : null;
  const confidence = calculateConfidence(
    validatedPosition.history.length,
    observedValues(validatedPosition.history).length,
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
    leadTimeDays,
    stockoutBeforeLeadTime:
      stockoutDays !== null && stockoutDays < leadTimeDays,
    confidence,
    lowConfidence: confidence === "low",
  });
}

function weightedMean(values: Array<number | null>): number {
  const window = values.slice(-FORECAST_WINDOW_DAYS);
  const observed = observedValues(window);
  if (observed.length === 0) return 0;
  const spikeCeiling = getSpikeCeiling(observed);
  const weighted = window.reduce(
    (result, value, index) => {
      if (value === null) return result;
      const weight = index + 1;
      return {
        demand: result.demand + Math.min(value, spikeCeiling) * weight,
        weight: result.weight + weight,
      };
    },
    { demand: 0, weight: 0 },
  );
  return weighted.weight === 0 ? 0 : weighted.demand / weighted.weight;
}

function getSpikeCeiling(values: number[]): number {
  const center = median(values);
  const deviations = values.map((value) => Math.abs(value - center));
  const medianDeviation = median(deviations);
  const robustSpread = 3 * 1.4826 * medianDeviation;
  return Math.max(
    MINIMUM_SPIKE_CEILING_UNITS,
    center + Math.max(center, robustSpread),
  );
}

function calculateTrend(history: Array<number | null>): number {
  const previous = history.slice(-2 * TREND_WINDOW_DAYS, -TREND_WINDOW_DAYS);
  const recent = history.slice(-TREND_WINDOW_DAYS);
  const previousValues = observedValues(previous);
  const recentValues = observedValues(recent);
  if (previousValues.length === 0 || recentValues.length === 0) return 0;
  return (mean(recentValues) - mean(previousValues)) / TREND_WINDOW_DAYS;
}

function limitTrend(demand: number, trend: number): number {
  const limit = demand * 0.5;
  return Math.max(-limit, Math.min(limit, trend));
}

function calculateConfidence(
  historyDays: number,
  observedDays: number,
  meanDemand: number,
  variation: number,
): "low" | "medium" | "high" {
  const observationRatio = historyDays === 0 ? 0 : observedDays / historyDays;
  const variabilityRatio = meanDemand === 0 ? Infinity : variation / meanDemand;
  if (
    historyDays < MEDIUM_CONFIDENCE_HISTORY_DAYS ||
    observedDays < MEDIUM_CONFIDENCE_HISTORY_DAYS ||
    observationRatio < 0.7 ||
    meanDemand === 0 ||
    variabilityRatio > LOW_CONFIDENCE_VARIABILITY_LIMIT
  )
    return "low";
  if (
    historyDays < HIGH_CONFIDENCE_HISTORY_DAYS ||
    observationRatio < 0.9 ||
    variabilityRatio > HIGH_VARIABILITY_LIMIT
  )
    return "medium";
  return "high";
}

function observedValues(values: Array<number | null>): number[] {
  return values.filter((value): value is number => value !== null);
}

function mean(values: number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    const lower = sorted[middle - 1] ?? 0;
    const upper = sorted[middle] ?? 0;
    return (lower + upper) / 2;
  }
  return sorted[middle] ?? 0;
}

function standardDeviation(values: number[]): number {
  if (values.length < 2) return 0;
  const average = mean(values);
  const variance =
    values.reduce((total, value) => total + (value - average) ** 2, 0) /
    values.length;
  return Math.sqrt(variance);
}
