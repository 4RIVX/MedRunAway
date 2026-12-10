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

<table>
  <thead>
    <tr>
      <th scope="col">Core feature</th>
      <th scope="col">Screen</th>
      <th scope="col">Code path</th>
      <th scope="col">Verification</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <th scope="row">Predictive stockout intelligence</th>
      <td>Watchlist and inventory table</td>
      <td><code>server/domain/forecast.ts</code></td>
      <td><code>tests/domain/forecast.test.ts</code></td>
    </tr>
    <tr>
      <th scope="row">Medicine expiry intelligence</th>
      <td>FEFO watchlist</td>
      <td><code>server/domain/expiry.ts</code></td>
      <td><code>tests/domain/expiry.test.ts</code></td>
    </tr>
    <tr>
      <th scope="row">Smart resource redistribution</th>
      <td>Proposal, reasons and rejected alternatives</td>
      <td><code>server/domain/redistributionPlanner.ts</code></td>
      <td><code>tests/domain/redistributionPlanner.test.ts</code></td>
    </tr>
    <tr>
      <th scope="row">Intelligent procurement planning</th>
      <td>Reorder recommendation panel</td>
      <td><code>server/domain/procurement.ts</code></td>
      <td><code>tests/domain/procurement.test.ts</code></td>
    </tr>
    <tr>
      <th scope="row">AI decision intelligence</th>
      <td>“Why this action?” panel (Gemini/template)</td>
      <td><code>server/ai/geminiExplainer.ts</code></td>
      <td><code>tests/ai/geminiExplainer.test.ts</code></td>
    </tr>
  </tbody>
</table>

## Six scoring dimensions

The supplied challenge description names Code Quality, Security, Efficiency, Testing, Accessibility, and Problem Statement Alignment but publishes no weights. This project treats all six as important; no numeric score or rank is predicted.

<table>
  <thead>
    <tr>
      <th scope="col">Dimension</th>
      <th scope="col">Evidence in this slice</th>
      <th scope="col">Remaining evidence needed</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <th scope="row">Code Quality</th>
      <td>Strict TypeScript, shared schemas, separated layers, and lint</td>
      <td>Final hardening and hostile-review audit</td>
    </tr>
    <tr>
      <th scope="row">Security</th>
      <td>Helmet CSP, request validation, no-store API and request-ID logs</td>
      <td>Dependency audit and remaining security tests</td>
    </tr>
    <tr>
      <th scope="row">Efficiency</th>
      <td>105.10 kB JavaScript (30.18 kB gzip), 6.32 kB CSS</td>
      <td>Profiling and memoization only if measurements warrant it</td>
    </tr>
    <tr>
      <th scope="row">Testing</th>
      <td>76 tests; 94.96% statements, 81.36% branches; Playwright E2E passed</td>
      <td>Live deployment and real-key verification</td>
    </tr>
    <tr>
      <th scope="row">Accessibility</th>
      <td>Skip link, semantic tables, visible focus, axe UI states and keyboard review</td>
      <td>Deployed Lighthouse and 200% zoom checks</td>
    </tr>
    <tr>
      <th scope="row">Problem Statement Alignment</th>
      <td>Medicine X forecast, FEFO, redistribution, procurement and decision explanation</td>
      <td>Deployment and complete demo-readiness review</td>
    </tr>
  </tbody>
</table>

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

The most recent completed local verification run passed 76 tests and measured `94.96%` overall statement coverage / `81.36%` branch coverage; Vitest enforces `95%` statements and `87%` branches for `server/domain/`. The built JavaScript asset measured `105.10 kB` (`30.18 kB` gzip) and CSS `6.32 kB`. The Playwright smoke passed on the built server. These are local measurements, not competition scores. Gemini's live response path has not been tested with a real API key.

## Deployment

The Render Blueprint uses branch `main`, the free Node web-service plan, `npm ci && npm run build`, `npm start`, and `/api/health`. Review `render.yaml` and connect the repository in Render to provision the service. No live URL is claimed yet.

To enable Gemini outside demo mode, set `GEMINI_API_KEY` as a server-only environment variable and set `DEMO_MODE=false`; the app verifies that `GEMINI_MODEL` supports content generation before using it. Without a key, in demo mode, or on an AI error, explanations use the deterministic template. A real-key model call has not been verified in this environment.

## Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/DECISIONS.md](docs/DECISIONS.md).
