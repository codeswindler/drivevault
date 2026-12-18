# collections-notification-service

A small Java service. It turns DriveVault loan events from RabbitMQ into durable **notification jobs**, such as "tell the borrower their payment was received".

It **does not send anything**. A job's status is `PENDING`, which means it is queued for a future sender. No SMS, email or WhatsApp provider is configured, and nothing here claims delivery.

It also **never touches money**. Loans, payments, balances and approvals belong to the loan API (`artifacts/api-server`) and its `public` schema. This service owns only the `notifications` schema.

- Java 21, Spring Boot **4.2.0**, Spring AMQP (RabbitMQ), JDBC, Flyway, MySQL 8.4 (its own `notifications` database, TLS required).
- Built with the checked-in Maven Wrapper (`mvnw` / `mvnw.cmd`, Maven 3.10.2). A system Maven is not needed.

## How it fits

```
Loan API transaction ──(same COMMIT)──> outbox_events row
        │
        ▼ outbox relay (in the API): publish after commit, confirm channel + mandatory routing
drivevault.events (topic exchange, durable)
        │  routing keys: payment.recorded, payment.confirmed, payment.reversed, loan.approved
        ▼
notifications.loan-events (durable queue) ──rejected──> drivevault.events.dlx ──> notifications.loan-events.dlq
        │
        ▼ this service: validate → plan → INSERT … ON CONFLICT (event_id) DO NOTHING
notifications.notification_jobs (one row per event)
```

## Code structure (hexagonal / ports and adapters)

```
domain/                 pure Java, no framework: LoanEvent, EventDetails (sealed), Money,
                        LoanReference, NotificationJob (aggregate), NotificationPolicy
application/port/in     use cases: RecordNotificationUseCase, ListNotificationJobsQuery
application/port/out    NotificationJobStore
application/service     NotificationService (framework-free, wired in config/)
adapter/in/amqp         RabbitMQ listener, strict message parser (anti-corruption layer),
                        retry policy, dead-letter recoverer, topology, metrics
adapter/in/web          read-only inspection endpoint + OpenAPI config
adapter/out/persistence JDBC store over the service-owned `notifications` schema
```

`ArchitectureTest` (ArchUnit) fails the build if the domain or application layer imports
Spring, Jackson or JDBC, or if adapters depend on each other.

API docs: Swagger UI at `http://127.0.0.1:8090/swagger-ui/index.html`, OpenAPI JSON at
`/v3/api-docs`. The main DriveVault API serves its own OpenAPI 3.1 contract at
`/api/openapi.yaml` and Swagger UI at `/api/docs` (off in production unless
`API_DOCS_ENABLED=true`).

## Event contract (version 1)

```json
{
  "eventId": "uuid, unique per event; the deduplication key",
  "eventType": "payment.recorded | payment.confirmed | payment.reversed | loan.approved",
  "schemaVersion": 1,
  "aggregateType": "payment | loan",
  "aggregateId": "payment or loan id, as text",
  "occurredAt": "ISO-8601 timestamp",
  "correlationId": "loan-<loanId>",
  "payload": { }
}
```

The payload depends on the event type:

| Event | Payload fields | When it is emitted |
|---|---|---|
| `payment.recorded` | `paymentId, loanId, loanNumber, customerId, amount, currency, channel` | A payment is posted as completed. This covers staff entry, M-Pesa STK push and paybill callbacks, and matching a stray M-Pesa payment by hand. |
| `payment.confirmed` | same as above | Staff confirm a payment that a borrower reported. |
| `payment.reversed` | same as above | A manager reverses a completed payment. |
| `loan.approved` | `loanId, loanNumber, customerId, principalAmount, currency, termMonths, firstDueDate` | A loan is approved and disbursed. |

- Amounts are whole Kenyan shillings. `channel` is one of `mpesa`, `bank_transfer`, `card` or `cash`.
- Payloads never carry names, phone numbers, payment references or free-text reasons.
- Both sides validate the contract strictly. The producer uses Zod in `artifacts/api-server/src/lib/events.ts`; this service uses `EventParser`. Unknown fields, event types or versions are rejected.
- `installment.overdue` is deliberately not emitted. The API has no reliable overdue transition of its own, and building one would duplicate ledger calculations.

## Reliability

- **Atomic outbox.** The outbox row is inserted inside the same database transaction as the payment or loan change. If the change fails, no event exists. If it commits, the event exists.
- **Publish after commit, confirmed.**
  - The relay polls committed rows and publishes them persistent and `mandatory` on a confirm channel.
  - A row is marked `published` only after the broker acks it and routes it to a queue.
  - If the broker is down, nacks or times out, or the message is unroutable, the row stays `pending` and is retried with exponential backoff (capped at 5 minutes).
  - The API never waits for RabbitMQ to save a payment.
- **Idempotent consumer.** `notification_jobs.event_id` is `UNIQUE`, and inserts use `ON CONFLICT DO NOTHING`. Redelivery, relay retries and DLQ replays therefore cannot create a second job.
- **Bounded retries.**
  - A transient failure (for example the database being down) gets 1 attempt plus 3 retries, with backoff from 1 to 10 seconds. The message is then rejected to the DLQ.
  - An invalid event is never retried. It goes straight to the DLQ.
- **Dead-letter queue.** `notifications.loan-events.dlq` is durable. RabbitMQ adds an `x-death` header saying why and when each message was dead-lettered.

### Inspecting and replaying dead-lettered events

1. Open the RabbitMQ management screen at http://localhost:15672. It is local only.
2. Go to **Queues** → `notifications.loan-events.dlq` → **Get messages**. Read `x-death` and the service's log line for that `messageId` to see the reason.
3. Fix the cause, for example by restoring the database or deploying a consumer that understands a new version.
4. Replay with **Move messages** (shovel plugin) to `notifications.loan-events`.

Replaying is safe. A message for an event that already has a job is acked without creating another one. A message that is still invalid returns to the DLQ.

## Run it

Start from the repository root:

```powershell
pnpm run events:up      # RabbitMQ via docker-compose.dev.yml (127.0.0.1:5672, UI 127.0.0.1:15672)
pnpm run dev:worker     # this service on http://127.0.0.1:8090 via the Maven Wrapper
```

- `dev:worker` derives its database and broker settings from `DATABASE_URL` and `RABBITMQ_URL` in `.env`, the same variables the API uses, and prints neither.
- Health: `GET http://127.0.0.1:8090/actuator/health`.
- In development, a read-only job list is at `GET http://127.0.0.1:8090/internal/notification-jobs?limit=50`. It exists only when `NOTIFICATIONS_INSPECTION_ENABLED=true`.

Environment variables (names only):

| Variable | Purpose |
|---|---|
| `NOTIFICATIONS_DB_URL`, `NOTIFICATIONS_DB_USER`, `NOTIFICATIONS_DB_PASSWORD` | JDBC connection. Derived from `DATABASE_URL` by `dev:worker`. |
| `RABBITMQ_HOST`, `RABBITMQ_PORT`, `RABBITMQ_USER`, `RABBITMQ_PASSWORD`, `RABBITMQ_VHOST` | Broker connection. Derived from `RABBITMQ_URL` by `dev:worker`. |
| `NOTIFICATIONS_PORT`, `NOTIFICATIONS_BIND_ADDRESS` | HTTP port (default 8090) and bind address (default `127.0.0.1`). |
| `NOTIFICATIONS_INSPECTION_ENABLED` | Enables the read-only job list. Default `false`; `dev:worker` sets `true`. |

## Tests

```powershell
pnpm run test:java      # or: .\mvnw.cmd test   (needs Docker for Testcontainers)
```

- `EventParserTest`, `NotificationPlannerTest` and `RetryConfigTest` are unit tests. They cover the contract, versions, unknown fields, PII guard, planning and the retry rules.
- `LoanEventFlowIntegrationTest` runs against real RabbitMQ and MySQL containers. It checks that:
  - one event creates one job;
  - five duplicate deliveries still create one job;
  - malformed JSON and version-2 events go to the DLQ, with no job and no body in the logs;
  - replaying an already-handled event from the DLQ creates no duplicate.

The end-to-end slice is a separate test, `pnpm run test:events` from the root. It goes from the API through the outbox and RabbitMQ to this service, and includes a broker outage. The root README describes it.

## Limits

- Jobs are only recorded: nothing is sent, so there is no delivery status beyond `PENDING`.
- Published outbox rows are kept, with no pruning job yet.
- Ordering is best-effort per loan. Each job stands alone, so order does not matter for this use.
- The local broker uses development-only credentials without TLS. A real broker needs TLS, managed secrets and its own access policy.
- This is not a high-availability setup: there is one broker node and one consumer.
