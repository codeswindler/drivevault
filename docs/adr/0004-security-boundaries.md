# 4. Security boundaries

Status: accepted

## Decision
- The API keeps its session cookies and permission model; it is the only place money changes.
- Service and operator access to the Java service uses OAuth2 bearer tokens (Keycloak locally) with a realm role; with no issuer configured the internal endpoints are closed.
- Rate limits and sign-in lockouts live in Redis so they hold across instances, and fall back to process memory if Redis fails rather than refusing requests.
- Events, logs and AI tool output carry identifiers and amounts, not contact details; anything that is shown is masked.
- RabbitMQ runs TLS-only in the TLS profile, with certificate and host-name verification on both clients.

## Consequences
A Redis outage weakens rate limits to per-instance but never blocks borrowers. Production still needs managed secrets and real certificates (see `infra/terraform/aws`).
