import {
  expirySimulationInputSchema,
  expirySimulationResultSchema,
} from "../../shared/schemas.js";
import type {
  Batch,
  ExpiryAction,
  ExpirySimulationInput,
  ExpirySimulationResult,
} from "../../shared/types.js";

const MILLIS_PER_DAY = 86_400_000;
const DISCOUNT_NOTICE_DAYS = 14;
const ACTION_PRIORITY = {
  "write-off": 1,
  transfer: 2,
  discount: 3,
  "use-first": 4,
} as const;

interface BatchState {
  batch: Batch;
  remainingUnits: number;
  expiredUnits: number;
  daysUntilExpiry: number;
}

/** Simulate daily demand against batches in FEFO order and rank recovery actions. */
export function simulateExpiry(
  input: ExpirySimulationInput,
): ExpirySimulationResult {
  const validated = expirySimulationInputSchema.parse(input);
  const states = createBatchStates(validated);
  consumeThroughHorizon(states, validated);
  const batches = states.map((state) => ({
    batchId: state.batch.id,
    remainingUnitsAtHorizon: state.remainingUnits,
    projectedExpiredUnits: state.expiredUnits,
    daysUntilExpiry: state.daysUntilExpiry,
  }));
  const projectedExpiredUnits = sumExpiredUnits(states);
  const valueAtRisk = roundCurrency(
    projectedExpiredUnits * validated.unitValue,
  );

  return expirySimulationResultSchema.parse({
    projectedExpiredUnits,
    valueAtRisk,
    batches,
    rankedActions: rankActions(states, validated),
  });
}

function createBatchStates(input: ExpirySimulationInput): BatchState[] {
  const states = input.batches.map((batch) => ({
    batch,
    remainingUnits: batch.quantity,
    expiredUnits: 0,
    daysUntilExpiry: differenceInDays(batch.expiresOn, input.asOfDate),
  }));
  states.sort(compareBatchStates);
  return states;
}

function consumeThroughHorizon(
  states: BatchState[],
  input: ExpirySimulationInput,
): void {
  for (let offset = 0; offset < input.horizonDays; offset += 1) {
    const currentDate = addDays(input.asOfDate, offset);
    expireBeforeDate(states, currentDate);
    consumeDailyDemand(states, input.dailyDemand, currentDate);
    expireOnDate(states, currentDate);
  }
}

function expireBeforeDate(states: BatchState[], currentDate: string): void {
  for (const state of states) {
    if (state.batch.expiresOn < currentDate) recordExpiry(state);
  }
}

function consumeDailyDemand(
  states: BatchState[],
  dailyDemand: number,
  currentDate: string,
): void {
  let remainingDemand = dailyDemand;
  for (const state of states) {
    if (state.batch.expiresOn < currentDate) continue;
    const consumed = Math.min(state.remainingUnits, remainingDemand);
    state.remainingUnits -= consumed;
    remainingDemand -= consumed;
    if (remainingDemand <= 0) break;
  }
}

function expireOnDate(states: BatchState[], currentDate: string): void {
  for (const state of states) {
    if (state.batch.expiresOn === currentDate) recordExpiry(state);
  }
}

function recordExpiry(state: BatchState): void {
  state.expiredUnits += state.remainingUnits;
  state.remainingUnits = 0;
}

function rankActions(
  states: BatchState[],
  input: ExpirySimulationInput,
): ExpiryAction[] {
  return states
    .map((state) => createAction(state, input))
    .filter((action): action is ExpiryAction => action !== null)
    .sort(compareActions);
}

function createAction(
  state: BatchState,
  input: ExpirySimulationInput,
): ExpiryAction | null {
  const units =
    state.expiredUnits > 0
      ? state.expiredUnits
      : state.daysUntilExpiry < input.horizonDays
        ? state.remainingUnits
        : 0;
  if (units <= 0) return null;
  const action = chooseAction(state, input);
  return {
    batchId: state.batch.id,
    action,
    units,
    daysUntilExpiry: state.daysUntilExpiry,
    priority: ACTION_PRIORITY[action],
    reason: describeAction(action, units, state.daysUntilExpiry),
  };
}

function chooseAction(
  state: BatchState,
  input: ExpirySimulationInput,
): ExpiryAction["action"] {
  if (state.daysUntilExpiry < 0) return "write-off";
  if (state.daysUntilExpiry > input.transportDays) return "transfer";
  if (input.dailyDemand > 0) return "use-first";
  if (state.daysUntilExpiry <= DISCOUNT_NOTICE_DAYS) return "discount";
  return "write-off";
}

function describeAction(
  action: ExpiryAction["action"],
  units: number,
  daysUntilExpiry: number,
): string {
  const unitsText = String(Math.ceil(units));
  if (action === "write-off")
    return `${unitsText} units are already expired or have no feasible recovery path.`;
  if (action === "transfer")
    return `Review transfer options for ${unitsText} units before expiry.`;
  if (action === "discount")
    return `Consider a controlled discount for ${unitsText} units with ${String(daysUntilExpiry)} days remaining.`;
  return `Prioritize ${unitsText} units in local use before expiry.`;
}

function compareBatchStates(left: BatchState, right: BatchState): number {
  return (
    left.batch.expiresOn.localeCompare(right.batch.expiresOn) ||
    left.batch.id.localeCompare(right.batch.id)
  );
}

function compareActions(left: ExpiryAction, right: ExpiryAction): number {
  return (
    left.priority - right.priority ||
    left.daysUntilExpiry - right.daysUntilExpiry ||
    right.units - left.units ||
    left.batchId.localeCompare(right.batchId)
  );
}

function sumExpiredUnits(states: BatchState[]): number {
  return states.reduce((total, state) => total + state.expiredUnits, 0);
}

function addDays(date: string, days: number): string {
  const timestamp = Date.parse(`${date}T00:00:00.000Z`) + days * MILLIS_PER_DAY;
  return new Date(timestamp).toISOString().slice(0, 10);
}

function differenceInDays(laterDate: string, earlierDate: string): number {
  const later = Date.parse(`${laterDate}T00:00:00.000Z`);
  const earlier = Date.parse(`${earlierDate}T00:00:00.000Z`);
  return Math.round((later - earlier) / MILLIS_PER_DAY);
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}
