# 2. Idempotency at the database boundary

Status: accepted

## Decision
The notification service stores one job per event ID, enforced by a unique constraint and `INSERT ... ON CONFLICT DO NOTHING`, not by an in-memory cache. Invalid messages are rejected without retry to a dead-letter queue; transient failures retry three times with backoff, then dead-letter.

## Consequences
Duplicate deliveries, redeliveries after a crash and operator replays from the DLQ cannot create a second job. Poison messages never loop.
