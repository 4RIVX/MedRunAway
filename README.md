# MedRunway

[![CI](https://github.com/4RIVX/MedRunAway/actions/workflows/ci.yml/badge.svg)](https://github.com/4RIVX/MedRunAway/actions/workflows/ci.yml)

## Chosen vertical

**Last-mile healthcare medicine supply intelligence.** MedRunway helps a planner spot a possible shortage and review a constrained redistribution recommendation before stock reaches zero.

## Approach and logic

The first slice is a single-origin TypeScript application. It computes a recency-weighted demand estimate, days of cover, a bounded variability range, and a transfer proposal using deterministic rules. Explanation text is a validated template; it does not calculate quantities. All example inventory and consumption are synthetic, and there are no live integrations or physical stock actions.

## How it works

```text
90-day synthetic history + on-hand units
    -> recency-weighted demand and trend
    -> days of cover and donor-buffer check
    -> pending transfer proposal
    -> deterministic, source-labelled explanation
```

## Try it in 30 seconds

1. Install Node.js `20.19+` and run `npm ci`.
2. Run `npm run dev` (builds the client and API, then starts the local server).
3. Use **Try the Medicine X scenario**; Facility A is projected to run out in four days and the app proposes a transfer from Facility B.

No API key or account is required for the synthetic demo.

## Current feature-to-evidence map

| Core feature                     | Screen                                   | Code path                         | Verification                                 |
| -------------------------------- | ---------------------------------------- | --------------------------------- | -------------------------------------------- |
| Predictive stockout intelligence | Watchlist and inventory table            | `server/domain/forecast.ts`       | `tests/domain/forecast.test.ts`              |
| Medicine expiry intelligence     | Not implemented in this slice            | Planned for domain phase          | No evidence yet                              |
| Smart resource redistribution    | Transfer proposal panel                  | `server/domain/redistribution.ts` | `tests/domain/redistribution.test.ts`        |
| Intelligent procurement planning | Not implemented in this slice            | Planned for domain phase          | No evidence yet                              |
| AI decision intelligence         | “Why this action?” panel (template only) | `server/ai/explainer.ts`          | API proposal test; no Gemini integration yet |

## Six scoring dimensions

The supplied challenge description names Code Quality, Security, Efficiency, Testing, Accessibility, and Problem Statement Alignment but publishes no weights. This project treats all six as important; no numeric score or rank is predicted.

| Dimension                   | Evidence in this slice                                                              | Remaining evidence needed                                               |
| --------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Code Quality                | Strict TypeScript, shared schemas, separated domain/API/UI, ESLint                  | Full domain coverage and final self-audit                               |
| Security                    | Helmet CSP, request body validation, no-store API, request-ID logs                  | Rate limits, permissions workflow, dependency audit and hardening tests |
| Efficiency                  | Bounded synthetic history, static asset build, single-origin service                | Measured bundle/chunk size, memoization only if profiling warrants it   |
| Testing                     | Forecast, proposal, API and header tests; Vitest coverage command                   | Full scenario invariants, UI and built-server E2E checks                |
| Accessibility               | Skip link, semantic headings/table, visible focus, live status and keyboard buttons | Axe/Lighthouse and zoom checks on the actual built/deployed UI          |
| Problem Statement Alignment | Medicine X example, stockout forecast and transfer proposal with explanation        | Expiry, procurement, role workflow and complete demo-readiness review   |

## Assumptions and limits

- The challenge weights, evaluator implementation, and exact external judging environment are **unknown**; all six dimensions are prioritized equally.
- Seed data is synthetic, fixed, and intentionally small. Forecast uncertainty is a simple variability band and is not empirically calibrated.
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

Coverage percentages and deployment status will be added only after the relevant commands and hosted service have been verified.

## Deployment

The Render Blueprint uses branch `main`, the free Node web-service plan, `npm ci && npm run build`, `npm start`, and `/api/health`. Review `render.yaml` and connect the repository in Render to provision the service. No live URL is claimed yet.

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/DECISIONS.md](docs/DECISIONS.md).
