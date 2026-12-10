# MedRunway

[![CI](https://github.com/4RIVX/MedRunAway/actions/workflows/ci.yml/badge.svg)](https://github.com/4RIVX/MedRunAway/actions/workflows/ci.yml)

## Chosen vertical

**Last-mile healthcare medicine supply intelligence.** MedRunway helps a planner spot a possible shortage and review a constrained redistribution recommendation before stock reaches zero.

## Approach and logic

The current slice is a single-origin TypeScript application. It computes a recency-weighted demand estimate, days of cover, a bounded variability range, FEFO expiry loss, and a constrained transfer plan using deterministic rules. The plan includes batch allocations and explicit rejected alternatives. When configured, Gemini supplies schema-checked narrative from allow-listed computed facts; otherwise the deterministic template is used. Neither path calculates quantities. All example inventory and consumption are synthetic, and there are no live integrations or physical stock actions.

## How it works

```text
90-day synthetic history + on-hand units
    -> recency-weighted demand and trend
    -> days of cover + FEFO expiry + supplier reorder calculations
    -> constraint-checked transfer plan and rejected alternatives
    -> deterministic, source-labelled explanation
```

## Try it in 30 seconds

1. Install Node.js `20.19+` and run `npm ci`.
2. Run `npm run dev` (builds the client and API, then starts the local server).
3. Use **Try the Medicine X scenario**; Facility A is projected to run out in four days and the app proposes a transfer from Facility B.

No API key or account is required for the synthetic demo.

## Current feature-to-evidence map

| Core feature                     | Screen                                         | Code path                                | Verification                                 |
| -------------------------------- | ---------------------------------------------- | ---------------------------------------- | -------------------------------------------- |
| Predictive stockout intelligence | Watchlist and inventory table                  | `server/domain/forecast.ts`              | `tests/domain/forecast.test.ts`              |
| Medicine expiry intelligence     | Domain simulation; UI integration pending      | `server/domain/expiry.ts`                | `tests/domain/expiry.test.ts`                |
| Smart resource redistribution    | Proposal, reasons and rejected alternatives    | `server/domain/redistributionPlanner.ts` | `tests/domain/redistributionPlanner.test.ts` |
| Intelligent procurement planning | Domain calculation; UI/API integration pending | `server/domain/procurement.ts`           | `tests/domain/procurement.test.ts`           |
| AI decision intelligence         | “Why this action?” panel (Gemini/template)     | `server/ai/geminiExplainer.ts`           | `tests/ai/geminiExplainer.test.ts`           |

## Six scoring dimensions

The supplied challenge description names Code Quality, Security, Efficiency, Testing, Accessibility, and Problem Statement Alignment but publishes no weights. This project treats all six as important; no numeric score or rank is predicted.

| Dimension                   | Evidence in this slice                                                              | Remaining evidence needed                                               |
| --------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Code Quality                | Strict TypeScript, shared schemas, separated layers, and lint                       | Final hardening and hostile-review audit                                |
| Security                    | Helmet CSP, request body validation, no-store API, request-ID logs                  | Rate limits, permissions workflow, dependency audit and hardening tests |
| Efficiency                  | `97.90 kB` JavaScript (`28.16 kB` gzip), `5.41 kB` CSS                              | Profiling and memoization only if measurements warrant it               |
| Testing                     | 66 tests; `97.13%` statement / `88.42%` branch coverage                             | UI and built-server E2E checks                                          |
| Accessibility               | Skip link, semantic headings/table, visible focus, live status and keyboard buttons | Axe/Lighthouse and zoom checks on the actual built/deployed UI          |
| Problem Statement Alignment | Medicine X forecast, FEFO, transfers and procurement model                          | Procurement UI, role workflow and complete demo-readiness review        |

## Assumptions and limits

- The challenge weights, evaluator implementation, and exact external judging environment are **unknown**; all six dimensions are prioritized equally.
- Seed data is synthetic: four facilities, twelve medicines, 90 dated consumption observations per position, batches, lead times, and incoming orders. Forecast uncertainty is a simple variability band and is not empirically calibrated.
- Recommendations are for planning demonstration only. Approvals are simulated; no stock is dispatched, no purchase order is sent, and no clinical decision is made.
- The Render free service is configured in `render.yaml`, but a live URL is not available until the repository is connected and a Render service is provisioned. Free services can cold-start after inactivity.

## Run checks

```text
npm run typecheck
npm run lint
npx vitest run --coverage
npx prettier --check .
npm run build
```

The most recent completed local verification run passed 66 tests and measured `97.13%` overall statement coverage / `88.42%` branch coverage; `server/domain/` measured `97.83%` statement / `89.95%` branch coverage. The built JavaScript asset measured `97.90 kB` (`28.16 kB` gzip) and CSS `5.41 kB`. These are local measurements, not competition scores. Gemini's live response path has not been tested with a real API key.

## Deployment

The Render Blueprint uses branch `main`, the free Node web-service plan, `npm ci && npm run build`, `npm start`, and `/api/health`. Review `render.yaml` and connect the repository in Render to provision the service. No live URL is claimed yet.

To enable Gemini outside demo mode, set `GEMINI_API_KEY` as a server-only environment variable and set `DEMO_MODE=false`; the app verifies that `GEMINI_MODEL` supports content generation before using it. Without a key, in demo mode, or on an AI error, explanations use the deterministic template. A real-key model call has not been verified in this environment.

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/DECISIONS.md](docs/DECISIONS.md).
