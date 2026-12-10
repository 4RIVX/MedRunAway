import type {
  RedistributionInput,
  RedistributionPlan,
} from "../../shared/types.js";
import { recommendRedistribution } from "./redistributionPlanner.js";

/** Propose transfers through the validated, constraint-aware domain planner. */
export function proposeTransfer(
  input: RedistributionInput,
): RedistributionPlan {
  return recommendRedistribution(input);
}
