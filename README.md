# MedRunway

> Prevent essential-medicine stockouts before they happen—with transparent, constraint-checked planning.

MedRunway is a synthetic-first medicine supply intelligence prototype. It turns inventory, consumption history, expiry data, and simulated replenishment into explainable shortage warnings and reviewable transfer or procurement recommendations. Calculations stay deterministic; optional Gemini only explains validated facts, and no physical stock movement occurs.

[![CI](https://github.com/4RIVX/MedRunAway/actions/workflows/ci.yml/badge.svg)](https://github.com/4RIVX/MedRunAway/actions/workflows/ci.yml) · [Open the live demo](https://medrunway.onrender.com/)

## How this meets the problem statement

| Requirement / expected outcome                                                                                                                                                         | Screen                                                                | Implementation                                                                                     | Test evidence                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Predict shortages from inventory, historical consumption, and simulated supply-chain data                                                                                              | Dashboard and forecast watchlist                                      | `server/domain/decision.ts`, `server/domain/forecast.ts`, `server/repositories/demoScenario.ts`    | `tests/domain/forecast.test.ts`, `tests/repositories/demoScenario.test.ts`                                                     |
| Preserve the example quantities: X = A 5 / B 100 / C 20; Y = A 80 / B 10 / C 15; Z = A 20 / B 15 / C 120                                                                               | Medicine inventory by facility                                        | `server/repositories/demoScenario.ts`                                                              | `tests/repositories/demoScenario.test.ts`                                                                                      |
| Warn early with days of cover, demand range, and confidence; Medicine X at A is about four days                                                                                        | Watchlist and inventory table                                         | `server/domain/forecast.ts`, `src/main.ts`                                                         | `tests/domain/forecast.test.ts`; built-app assertions in `e2e/medrunway.spec.ts`                                               |
| Simulate batch-level FEFO expiry, projected loss, value at risk, and recovery action                                                                                                   | FEFO watchlist                                                        | `server/domain/expiry.ts`, `src/main.ts`                                                           | `tests/domain/expiry.test.ts`, `tests/domain/analytics.test.ts`; `e2e/medrunway.spec.ts`                                       |
| Recommend surplus-to-shortage transfers while checking transit cutoff, donor safety stock and buffer, recipient demand and capacity, and shelf life on arrival                         | Transfer proposal, reasons, and rejected alternatives                 | `server/domain/redistributionPlanner.ts`, `server/domain/decision.ts`, `src/main.ts`               | `tests/domain/redistributionPlanner.test.ts`; proposal flow in `e2e/medrunway.spec.ts`                                         |
| Plan reorders using demand, lead time, supplier minimum order quantity, current stock, incoming orders, and approved transfers                                                         | Reorder recommendations with calculation rationale                    | `server/domain/procurement.ts`, `server/domain/analytics.ts`, `src/main.ts`                        | `tests/domain/procurement.test.ts`, `tests/domain/analytics.test.ts`; `e2e/medrunway.spec.ts`                                  |
| Explain each displayed recommendation with its relevant quantities and timing                                                                                                          | FEFO and reorder panels; “Why this action?” transfer panel            | `server/domain/expiry.ts`, `server/domain/procurement.ts`, `server/ai/explainer.ts`, `src/main.ts` | `tests/domain/expiry.test.ts`, `tests/domain/procurement.test.ts`, `tests/ai/geminiExplainer.test.ts`; `e2e/medrunway.spec.ts` |
| Show computed shortage drivers per at-risk facility: recent demand versus history, upward trend, cover versus supplier lead time, missing/late orders, and batches expiring before use | “Why this action?” panel and affected-facilities list                 | `server/domain/decision.ts`, `server/ai/geminiExplainer.ts`, `src/main.ts`                         | `tests/domain/redistribution.test.ts`, `tests/ai/geminiExplainer.test.ts`; `e2e/medrunway.spec.ts`                             |
| Provide an AI-assisted explanation of affected facilities and a suggested action, with a deterministic no-key fallback                                                                 | “Why this action?” panel with source label                            | `server/domain/decision.ts`, `server/ai/geminiExplainer.ts`, `server/ai/explainer.ts`              | `tests/ai/geminiExplainer.test.ts`; no-key demo path in `e2e/medrunway.spec.ts`                                                |
| Require simulated human approval/rejection and retain an append-only audit trail; never dispatch stock                                                                                 | Transfer proposal and audit trail                                     | `server/domain/workflow.ts`, `server/routes/api.ts`, `src/main.ts`                                 | `tests/domain/workflow.test.ts`, `tests/api.test.ts`, `e2e/medrunway.spec.ts`                                                  |
| Run Medicine X, Y, or Z from the home screen; display rejected alternatives and procurement fallback when no transfer is proposed                                                      | Home screen medicine selector and scenario result                     | `index.html`, `src/main.ts`, `server/domain/decision.ts`                                           | `tests/domain/redistribution.test.ts`; selected-medicine flow in `e2e/medrunway.spec.ts`                                       |
| Keep data provenance, assumptions, and limitations visible                                                                                                                             | Header, provenance cards, and “Planning assumptions and limits” panel | `index.html`, `server/repositories/demoScenario.ts`                                                | Built-app assertions in `e2e/medrunway.spec.ts`                                                                                |

## Assumptions and limits

- Inventory, consumption, lead-time, and expiry records are synthetic; there are no live integrations.
- Forecasts are deterministic planning estimates with an uncalibrated uncertainty band, not clinical advice or a guarantee.
- Proposals and approvals are simulated only: no inventory is moved and no purchase order is placed.
- User roles are simulated; this is not authentication or a clinical system.
- Challenge weights and evaluator details are unknown; no score or rank is predicted.

## Product overview

The core user question is: **Which essential medicines may run short, and can another facility safely help?** MedRunway answers with a forecast, expiry-aware transfer assessment, procurement fallback, and a recommendation that a person can review before taking any action.

### Why this demo is trustworthy

- **Deterministic decisions:** forecasts, FEFO expiry estimates, transfer quantities, and reorder calculations are computed in application code—not invented by a language model.
- **Constraint-aware plans:** transfer checks account for donor reserves and buffers, transit cutoffs, recipient demand and capacity, and batch shelf life; rejected alternatives explain failed constraints.
- **Grounded explanations:** the optional Gemini path receives allow-listed computed facts and is schema-checked; a deterministic template keeps the no-key demo usable.
- **Human review and honest boundaries:** simulated approval and an append-only audit trail demonstrate the workflow, while synthetic-data labels and recommendation-only behavior avoid implying live operations.

## How it works

```text
90-day synthetic history + on-hand units
    -> recency-weighted demand and trend
    -> days of cover + FEFO expiry + supplier reorder calculations
    -> constraint-checked transfer plan and rejected alternatives
    -> deterministic, source-labelled explanation
```

## Try it in 30 seconds

1. Open the [live demo](https://medrunway.onrender.com/) or install Node.js `20.19+`, run `npm ci`, then `npm run dev`.
2. Select Medicine X, Y, or Z and choose **Run selected medicine scenario**.
3. Select the simulated **Approver** role and approve the proposed transfer to see the audit entry.

No account or API key is required. The initial dashboard uses the seeded synthetic scenario.

## Six scoring dimensions

The supplied challenge description names Code Quality, Security, Efficiency, Testing, Accessibility, and Problem Statement Alignment but publishes no weights. This project treats all six as important; no numeric score or rank is predicted.

<table>
  <thead>
    <tr>
      <th scope="col">Dimension</th>
      <th scope="col">Evidence in this slice</th>
      <th scope="col">Known limits</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <th scope="row">Code Quality</th>
      <td>Strict TypeScript, shared schemas, separated layers, and lint</td>
      <td>Some long functions and broad modules remain.</td>
    </tr>
    <tr>
      <th scope="row">Security</th>
      <td>Strict request allow-lists, `SECURITY.md`/`security.txt`, restrictive CSP, 16 KB body cap, throttling, and content-free logs</td>
      <td>Roles and request limits are process-local demo controls.</td>
    </tr>
    <tr>
      <th scope="row">Efficiency</th>
      <td>107.49 kB JavaScript (30.87 kB gzip), 6.32 kB CSS</td>
      <td>Asset measurements do not represent production traffic.</td>
    </tr>
    <tr>
      <th scope="row">Testing</th>
      <td>88 tests; 95.71% statements, 83.10% branches, 96.96% functions, 96.89% lines; built-server Playwright E2E passed</td>
      <td>Real-key Gemini behavior has not been tested.</td>
    </tr>
    <tr>
      <th scope="row">Accessibility</th>
      <td>Skip link, semantic tables, visible focus, axe UI states and keyboard review</td>
      <td>Deployed Lighthouse and 200% zoom checks are not recorded.</td>
    </tr>
    <tr>
      <th scope="row">Problem Statement Alignment</th>
      <td>Requirement-by-requirement screen, code, and test evidence above</td>
      <td>Scoring weights and evaluator behavior are unknown.</td>
    </tr>
  </tbody>
</table>

## Run checks

```text
npm run typecheck
npm run lint
npx vitest run --coverage
npx prettier --check .
npm run build
```

The latest complete verification measured `95.71%` statements, `83.10%` branches, `96.96%` functions, and `96.89%` lines across 88 tests. Vitest enforces these rounded-down global thresholds (`95%`, `83%`, `96%`, and `96%` respectively), plus `96%` statements and `88%` branches for `server/domain/`. Files below 90% branch coverage on that run: `server/app.ts` (71.42%), `server/ai/explainer.ts` (75%), `server/ai/geminiClient.ts` (85.71%), `server/ai/geminiExplainer.ts` (80.48%), `server/domain/analytics.ts` (88.23%), `server/domain/decision.ts` (85%), `server/domain/expiry.ts` (85.29%), `server/domain/workflow.ts` (88%), `server/lib/rateLimiter.ts` (46.66%), `server/repositories/demoScenario.ts` (85.71%), `server/repositories/inMemoryWorkflowRepository.ts` (75%), `server/routes/api.ts` (85.10%), and `src/main.ts` (78.44%). The built JavaScript grew from `105.35 kB` to `107.49 kB` (+2.03%; below the 5% cap), with gzip size `30.87 kB` and CSS `6.32 kB`. These are local measurements, not competition scores. The live Gemini response path has not been tested with a real API key.

## Deployment

The Render free-tier Blueprint uses branch `main`, `npm ci --include=dev && npm run build`, `npm start`, and `/api/health`. The deployed demo is [medrunway.onrender.com](https://medrunway.onrender.com/); Render free services may cold-start after inactivity.

To enable Gemini outside demo mode, set `GEMINI_API_KEY` as a server-only environment variable and set `DEMO_MODE=false`; the app verifies that `GEMINI_MODEL` supports content generation before using it. Without a key, in demo mode, or on an AI error, explanations use the deterministic template. A real-key model call has not been verified in this environment.

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/DECISIONS.md](docs/DECISIONS.md).
