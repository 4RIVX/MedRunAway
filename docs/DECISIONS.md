# Decisions

## Deterministic calculations before generated explanations

Forecast and transfer arithmetic is application-owned and schema-checked. Explanations are generated from those computed facts by a deterministic template, so the demo remains useful without a key and narrative text cannot change quantities.

## Synthetic-only first slice

The first deployable path uses a fixed synthetic scenario with the brief's Medicine X/Y/Z facility quantities. Real inventory feeds and physical execution are deliberately absent; this keeps the demo reproducible and avoids representing simulated results as live clinical supply data.

## Single Render web service

The client is compiled to static assets and served from the same Express origin as the API. This avoids separate CORS configuration and keeps the requested free-tier deployment small; Render free services may cold-start after inactivity.
