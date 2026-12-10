import { explanationSchema } from "../../shared/schemas.js";
import type {
  DecisionExplanation,
  Facility,
  ForecastResult,
  TransferProposal,
} from "../../shared/types.js";

/** Explain deterministic facts without generating or changing numeric results. */
export function explainProposal(
  proposal: TransferProposal,
  forecast: ForecastResult,
  recipient: Facility,
): DecisionExplanation {
  return explanationSchema.parse({
    why: `${recipient.name} has ${forecast.stockoutDays?.toFixed(1) ?? "unknown"} days of cover at the estimated ${forecast.dailyDemand.toFixed(2)} units per day. The proposal moves ${String(proposal.units)} units from a donor that remains above its modeled buffer.`,
    affectedFacilities: [recipient.name],
    suggestedAction: `Review the ${String(proposal.units)}-unit transfer proposal; approval is simulated and does not dispatch stock.`,
    caveats: [
      "Inventory and consumption are synthetic demo data.",
      "The forecast is a planning estimate, not clinical advice.",
    ],
  });
}
