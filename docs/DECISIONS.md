# Decisions

## Deterministic calculations before generated explanations

Forecast and transfer arithmetic is application-owned and schema-checked. When enabled with a server-side key, Gemini receives only allow-listed computed facts; its response is schema-validated and every numeric claim is checked against those facts. The model list is checked for the configured generation capability, calls are time-bounded with one retry and a per-process daily cap, and all failures use the deterministic template. Narrative text cannot change quantities.

## Synthetic-only first slice

The first deployable path uses a fixed synthetic scenario with the brief's Medicine X/Y/Z facility quantities. Real inventory feeds and physical execution are deliberately absent; this keeps the demo reproducible and avoids representing simulated results as live clinical supply data.

## Single Render web service

The client is compiled to static assets and served from the same Express origin as the API. This avoids separate CORS configuration and keeps the requested free-tier deployment small; Render free services may cold-start after inactivity.
