import { explanationSchema } from "../../shared/schemas.js";
import type {
  AIExplanationFacts,
  DecisionExplanation,
  Facility,
  ForecastResult,
  TransferProposal,
} from "../../shared/types.js";
import { runtimeConfig } from "../config/runtime.js";
import { createGeminiExplainer } from "./geminiExplainer.js";
import type { ExplanationResult } from "./geminiExplainer.js";

const geminiExplainer = createGeminiExplainer({
  apiKey: runtimeConfig.GEMINI_API_KEY ?? "",
  modelId: runtimeConfig.GEMINI_MODEL,
  demoMode: runtimeConfig.DEMO_MODE,
  dailyCallLimit: runtimeConfig.AI_DAILY_CALL_LIMIT,
});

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

/** Use Gemini only for bounded narrative; fall back to the deterministic template. */
export function explainProposalWithSource(
  facts: AIExplanationFacts,
  fallback: DecisionExplanation,
): Promise<ExplanationResult> {
  return geminiExplainer.explain(facts, fallback);
}
