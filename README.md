# MedRunway

[![CI](https://github.com/4RIVX/MedRunAway/actions/workflows/ci.yml/badge.svg)](https://github.com/4RIVX/MedRunAway/actions/workflows/ci.yml)

## Chosen vertical

**Last-mile healthcare medicine supply intelligence.** MedRunway helps a planner spot a possible shortage and review a constrained redistribution recommendation before stock reaches zero.

## Approach and logic

The current slice is a single-origin TypeScript application. It computes a recency-weighted demand estimate, days of cover, a bounded variability range, FEFO expiry loss, and a constrained transfer plan using deterministic rules. The plan includes batch allocations and explicit rejected alternatives. Explanation text is a validated template; it does not calculate quantities. All example inventory and consumption are synthetic, and there are no live integrations or physical stock actions.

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

| Core feature                     | Screen                                         | Code path                                | Verification                                 |
| -------------------------------- | ---------------------------------------------- | ---------------------------------------- | -------------------------------------------- |
| Predictive stockout intelligence | Watchlist and inventory table                  | `server/domain/forecast.ts`              | `tests/domain/forecast.test.ts`              |
| Medicine expiry intelligence     | Domain simulation; UI integration pending      | `server/domain/expiry.ts`                | `tests/domain/expiry.test.ts`                |
| Smart resource redistribution    | Proposal, reasons and rejected alternatives    | `server/domain/redistributionPlanner.ts` | `tests/domain/redistributionPlanner.test.ts` |
| Intelligent procurement planning | Domain calculation; UI/API integration pending | `server/domain/procurement.ts`           | `tests/domain/procurement.test.ts`           |
| AI decision intelligence         | “Why this action?” panel (template only)       | `server/ai/explainer.ts`                 | API proposal test; no Gemini integration yet |

## Six scoring dimensions

The supplied challenge description names Code Quality, Security, Efficiency, Testing, Accessibility, and Problem Statement Alignment but publishes no weights. This project treats all six as important; no numeric score or rank is predicted.

| Dimension                   | Evidence in this slice                                                              | Remaining evidence needed                                               |
| --------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Code Quality                | Strict TypeScript, shared schemas, separated domain/API/UI, ESLint                  | Full domain coverage and final self-audit                               |
| Security                    | Helmet CSP, request body validation, no-store API, request-ID logs                  | Rate limits, permissions workflow, dependency audit and hardening tests |
| Efficiency                  | Bounded synthetic history, static asset build, single-origin service                | Measured bundle/chunk size, memoization only if profiling warrants it   |
| Testing                     | 45 tests; `98.69%` statement / `89.88%` branch coverage                             | UI and built-server E2E checks                                          |
| Accessibility               | Skip link, semantic headings/table, visible focus, live status and keyboard buttons | Axe/Lighthouse and zoom checks on the actual built/deployed UI          |
| Problem Statement Alignment | Medicine X example, stockout, FEFO and redistribution; procurement domain plan      | Procurement UI, role workflow and complete demo-readiness review        |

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

The most recent completed local verification run passed 45 tests and measured `98.69%` overall statement coverage / `89.88%` branch coverage; `server/domain/` measured `98.57%` statement / `90.34%` branch coverage. The built JavaScript asset measured `96.86 kB` (`27.89 kB` gzip). These are local measurements, not competition scores.

## Deployment

The Render Blueprint uses branch `main`, the free Node web-service plan, `npm ci && npm run build`, `npm start`, and `/api/health`. Review `render.yaml` and connect the repository in Render to provision the service. No live URL is claimed yet.

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/DECISIONS.md](docs/DECISIONS.md).
