# Security Policy

## Scope and threat model

MedRunway is a synthetic planning demonstration, not a production inventory or clinical system. Its trust boundaries include HTTP request bodies, query strings, path parameters, simulated role headers, and (when enabled) the Gemini service response. The application does not accept live patient records or connect to facility inventory systems.

The API uses strict, allow-listed schemas for accepted request fields, a 16 KB JSON body limit, and bounded per-process request rate limits. Simulated roles are not authentication and must not be used to protect real inventory or purchasing workflows. Runtime Gemini credentials are server-side only; generated explanations are schema-checked and do not determine quantities.

Structured request logs contain a request ID, method, and status only. They do not record request paths, query strings, bodies, prompts, model output, or credentials. Production responses use a restrictive Content Security Policy and security headers.

The in-memory rate limiter and workflow repository are best-effort demo controls, not distributed controls or durable storage. Do not deploy this demo with real health, patient, or supplier data.

## Reporting a vulnerability

Report security issues privately through [GitHub Security Advisories](https://github.com/4RIVX/MedRunAway/security/advisories/new). Do not publish exploit details, credentials, personal information, or patient data in a public issue. Include the affected commit or deployed URL, impact, and concise reproduction steps that use synthetic data only.

The maintainers will acknowledge reports as soon as practical; no response or remediation SLA is promised. The public contact location is also listed in `public/.well-known/security.txt`.
