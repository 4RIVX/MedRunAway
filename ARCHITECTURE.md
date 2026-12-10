# Architecture

MedRunway is a single-process Node web service with a static TypeScript client and a JSON API. It is currently a synthetic-data planning demo, not a live healthcare integration.

```text
Browser (src/) -> same-origin Express API (server/routes/) -> pure domain calculations (server/domain/)
                                  |                          -> deterministic explanation (server/ai/)
                                  -> validated synthetic repository (server/repositories/)
```

The client parses API responses with shared Zod schemas and builds DOM nodes with `textContent`. The server validates request data, computes forecasts and transfer quantities deterministically, and returns a template explanation. The model layer is not connected yet; no external model can affect numbers or operational actions.

Render runs `npm ci && npm run build`, then `npm start`; `/api/health` is the health check. `render.yaml` pins the service to `main` and the free plan. Free instances can spin down while idle, so the first request can be delayed.

## Trust boundaries

- All fixture inventory and consumption values are synthetic and labelled in the UI.
- Transfers are pending recommendations; no approval, dispatch, order, or physical inventory mutation occurs in this slice.
- The API accepts a fixed scenario enum rather than arbitrary prompt or inventory text.
- Security headers and a 16 KB JSON body limit are applied at the Express boundary.
- Request logs contain request identifiers and route metadata only; payloads are not logged.
