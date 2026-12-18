# DriveVault: logbook loans portal

Staff console and borrower self-service portal for vehicle logbook loans (Nairobi, KES).
Started from a Replit export and rebuilt so every number comes from a real loan ledger and every action is checked on the server.

## At a glance

| Area | What is here | Where |
| --- | --- | --- |
| Microservices and messaging | TypeScript/Express API (system of record) and a Java 21 / Spring Boot 4 service, joined by RabbitMQ through a transactional outbox, publisher confirms, idempotent consumers, bounded retries and a dead-letter queue | `artifacts/api-server`, `services/collections-notification-service` |
| Domain-driven design | Hexagonal layout (domain, use cases, adapters) in the Java service, enforced by ArchUnit; strict event parser as an anti-corruption layer | `services/.../domain`, `ArchitectureTest` |
| APIs | OpenAPI 3.1 contract with generated clients; Swagger UI for both services | `lib/api-spec`, `/api/docs`, `/swagger-ui` |
| Data | MySQL 8.4 over TLS (Drizzle; Flyway for the service's own database), Redis for shared rate limits | `lib/db`, `db/migration` |
| Security | Sessions and role permissions in the API; OAuth2/JWT (Keycloak) with role checks in the Java service; Redis rate limiting and lockout; TLS-only RabbitMQ; masked PII in events, logs and AI tools | see "Security controls" |
| Observability | OpenTelemetry traces across HTTP and RabbitMQ (Jaeger), Prometheus metrics and alerts, Grafana dashboard, trace IDs in every log line | `ops/` |
| AI integration | MCP server with read-only loan tools for assistants such as Claude | `artifacts/mcp-server` |
| Containers and Kubernetes | Multi-stage, non-root images (distroless API); Helm chart with probes, autoscaling, disruption budgets, network policies and read-only filesystems, tested on k3s | `*/Dockerfile`, `deploy/helm/drivevault` |
| Infrastructure as code | Terraform for AWS (VPC, EKS, RDS, Amazon MQ, ElastiCache, ECR, KMS, Secrets Manager) with offline policy tests; validated and planned only | `infra/terraform/aws` |
| DevSecOps | GitHub Actions: typecheck, unit/integration/e2e tests, coverage gate, CodeQL, gitleaks, Trivy (images, dependencies, IaC), dependency review, SonarCloud; actions pinned by commit; Jenkinsfile equivalent | `.github/workflows`, `Jenkinsfile` |

Design decisions are recorded in [`docs/adr`](docs/adr).

## Architecture

```mermaid
flowchart LR
  subgraph Clients
    B[Borrower / staff browser]
    AI[AI assistant]
  end
  B -->|HTTPS| P[Portal<br/>React + nginx]
  P -->|/api| API[Loan API<br/>Node / Express]
  AI -->|MCP stdio| MCP[MCP server<br/>read-only tools]
  MCP -->|staff session| API
  API -->|ledger + outbox<br/>one transaction| PG[(MySQL 8.4)]
  API -->|rate limits| R[(Redis)]
  API -->|M-Pesa STK / C2B| D[Safaricom Daraja]
  API -. relay: confirmed publish .-> MQ{{RabbitMQ<br/>topic exchange}}
  MQ -->|notifications.loan-events| W[collections-notification-service<br/>Java / Spring Boot]
  MQ -. rejected .-> DLQ[(Dead-letter queue)]
  W -->|idempotent jobs| PG
  W -->|JWT check| KC[Keycloak]
  API & W -->|OTLP traces| J[Jaeger]
  PR[Prometheus] -->|scrape| API & W & MQ
  G[Grafana] --> PR
```

A payment is committed with its event in the same database transaction. The relay publishes it to RabbitMQ only after commit and marks it sent only when the broker confirms it was routed. The Java service turns each event into exactly one notification job, whatever the number of deliveries. The API stays the only owner of money, approvals and payment state.

## Production

Runs on a single VPS behind its existing nginx: see [`deploy/vps/README.md`](deploy/vps/README.md) (one installer, free-port detection, HTTPS, daily backups).

## Run locally

Prerequisites: Node 24, pnpm 10, Docker (or any MySQL 8.4).

```powershell
pnpm install
pnpm run db:up                  # MySQL 8.4 on 127.0.0.1:3308 (TLS required)
pnpm run db:push                # create/update tables
pnpm run dev:api                # API on http://localhost:8080/api
pnpm run dev:web                # portal on http://localhost:5173 (proxies /api)
```

`db:up` starts the `mysql` service in `docker-compose.dev.yml` with development-only credentials. It creates two databases on one server: `drivevault` (the loan API's ledger and outbox) and `notifications` (owned by the Java service). The host port is 3308 so it doesn't clash with another MySQL on 3306; change it with `DRIVEVAULT_MYSQL_PORT`.

Copy `.env.example` to `.env` and set `DATABASE_URL` (a `mysql://` URL). Every database connection uses TLS. `DATABASE_TLS` picks how strict that is: `verify` checks the server certificate and is the default in production (add `DATABASE_CA_FILE` for a private CA such as the RDS bundle); `require` encrypts without checking the certificate and is the default for local development, because the dev server's certificate is self-signed; `off` is for special cases only. Demo data seeds itself when the API starts on an empty database.

`pnpm run db:reset` wipes the database and recreates the tables (refuses to run when `NODE_ENV=production`). Restart the API afterwards to reseed.

## Demo sign-ins (development only)

Seeded only when `SEED_DEMO` is not `false` and `NODE_ENV` is not `production`.

| Role | Email | Password |
| --- | --- | --- |
| Owner / admin | owner@drivevault.test | Owner2026! |
| Credit manager | manager@drivevault.test | Manager2026! |
| Credit manager (second approver) | manager2@drivevault.test | Manager2026! |
| Loan officer | officer@drivevault.test | Officer2026! |
| Borrower | brian.kamau@apexbuilders.co.ke, wanjiku.njoroge@kencraft.co.ke, d.ochieng@riftlogistics.co.ke | Borrower2026! |
| Borrower who signed up online (application pending) | grace.wambui@greenleafsalon.co.ke | Borrower2026! |

In production set `SEED_DEMO=false`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`; the first start creates that admin, who must change the password on first sign-in.

## Who can do what

- **Officer**: onboard borrowers, register vehicles (they start as "pending verification"), check logbooks into the vault, capture loan applications, post payments, confirm or reject borrower-reported payments, flag a borrower.
- **Manager**: everything an officer can, plus sign off KYC and credit scores, approve or decline loans (never one they captured), write off overdue loans, reverse payments, release logbooks, see the audit trail.
- **Owner / admin**: everything, plus staff logins, lending policy, deleting borrowers with no loan history, and an "approve today" override.
- **Borrower**: sees only their own balance, arrears, schedule, vehicles and receipts; reports M-Pesa or bank payments (held as pending until staff confirm); applies for a new loan against a free vehicle.

## Online sign-up

New borrowers apply at `/signup` (linked from the sign-in page) in four steps: about you, the vehicle, the amount and term (with a live quote checked against the LTV cap), and a login. That creates the borrower (KYC pending), the vehicle (logbook "pending verification", value marked as the owner's estimate) and a pending application on the portal channel, then signs them in.

From their portal they upload documents (national ID front and back and a logbook copy are required; KRA PIN, vehicle photo and proof of income optional), follow a five-step tracker and message the branch.

Staff see new sign-ups, documents to check and unread messages as counts in the menu, on the Overview and on Borrowers. On the borrower's page:

- **Documents**: accept, or reject with a reason. A rejection sends the reason to the borrower's portal. Uploads by a manager or admin are accepted at once; anyone else's upload waits for a second person.
- **Contact log**: call, SMS, WhatsApp, email, visit, internal note or portal message, with an outcome. Phone, WhatsApp and email open the right app; sending happens there, not from DriveVault.
- **Before this borrower can be approved**: ID accepted, logbook copy accepted, value confirmed by staff after inspection, KYC signed off, original logbook in the vault. The server enforces each step: KYC cannot be verified without accepted ID, and a loan cannot be approved on an unconfirmed valuation or a logbook not in the vault.

Uploads are images (JPEG, PNG, WebP) or PDF up to 5 MB, checked by their content, not their name, and stored in the database. Sign-up is limited to 5 per address per hour. The owner can switch online sign-up off under Lending policy.

## Chat, guided checks and repayment score

- **Chat:** borrowers have a chat button on every portal page, with an unread badge. Staff chat from the borrower's page. Both sides refresh every few seconds without reloading, and a message counts as read only when the other side opens the chat (sent and read ticks). Staff see an "unread messages" pill in the header, which opens Borrowers filtered to unread chats.
- **Guided checks:** a new borrower's page shows the next step and a button that jumps to it. Every step is clickable, and a floating bar keeps the next step in reach. When all checks are done it links straight to the application. On a loan, each approval blocker has a "Fix this" link to the right place on the borrower's page.
- **Repayment score (0 to 100):** worked out from schedules and payments. Paid on time counts for 50, average days late for 25, nothing overdue today for 15 and progress repaying for 10; a write-off caps it at 10. 75 or more with nothing overdue is eligible; under 50, more than 60 days late or any write-off is a liability; anything else is watch. Borrowers with nothing due yet show "Application X% complete" (8 onboarding steps) instead. See Reports, Repayment behaviour.

## M-Pesa payments (STK push and paybill)

Borrowers press **Pay with M-Pesa** in their portal. They choose the amount due, the next installment, the full balance or their own amount (KES 1 to 250,000 per prompt, never more than the balance). An M-Pesa PIN prompt goes to their phone. Staff with "Record payments" can also send a prompt from a loan page.

Every confirmed payment goes through the same rules as a payment recorded by staff. The allocation rules apply, the loan balance updates, and the payment appears in the audit trail as "M-Pesa".

**Setup (owner only, Settings → M-Pesa connection)**

1. Choose a mode:
   - **Demo** sends nothing and approves the payment after a few seconds.
   - **Safaricom sandbox** uses Safaricom's test system.
   - **Live** uses real money.
2. Enter the paybill or till number, the consumer key, the consumer secret and the passkey from your Daraja app. These are stored encrypted (AES-256-GCM, with the key taken from the `SECRETS_KEY` environment variable) and are never shown again. Leave a box empty to keep the saved value.
3. Enter the public https address of this system and press **Test connection**.
4. Press **Register callback addresses** so that paybill payments made outside the prompt also post automatically. The borrower uses their loan number as the account.

**Callback addresses**

These look like `https://<your address>/api/hooks/pay/<private code>/stk|confirm|validate`.
- The private code is random, so other callers are refused.
- The addresses never contain words Safaricom rejects (mpesa, m-pesa, safaricom, exec, exe, cmd, sql, query). The settings screen refuses an address that does.

**Safety**

- A callback that arrives twice is posted once. Duplicates are caught by the M-Pesa receipt number and by the payment's unique reference.
- A payment whose account doesn't match a loan waits under **Payments → M-Pesa payments to match**, where staff post it to the right loan or set it aside. Phone numbers are masked there.

**Hosting**

Safaricom must reach the callback address over the internet with https. On a local machine, use a tunnel (for example Cloudflare Tunnel or ngrok) pointing at the API port, and enter the tunnel address as the public address. Demo mode needs neither.

## Loan events and notification jobs (Java service)

Payments and approvals are published as events to RabbitMQ. A separate Java Spring Boot service, [`services/collections-notification-service`](services/collections-notification-service/README.md), turns each event into one durable notification job. It sends nothing: no SMS, email or WhatsApp provider is configured, so jobs stay `PENDING`. The loan API remains the only place that changes money, balances or approvals.

**Flow**

1. `recordPayment`, `confirmPayment`, `reversePayment` and `approveLoan` (in `artifacts/api-server/src/lib/loan-actions.ts`) write a row to `outbox_events` inside the same database transaction as the change.
2. After commit, the outbox relay (`src/lib/outbox-relay.ts`) publishes each row to the `drivevault.events` exchange. It marks a row published only when RabbitMQ confirms it was routed.
3. The Java service validates each event, then inserts one job per event ID into `notifications.notification_jobs`. Duplicates are ignored, and invalid messages go to a dead-letter queue.

**What happens when something breaks**

- If RabbitMQ is down, payments still save. Events wait in the outbox and publish when it returns.
- If the worker is down, events wait in the durable queue.
- Malformed events go to `notifications.loan-events.dlq`. You can inspect them and replay them safely: see the service README.

**Run it locally**

```powershell
pnpm run events:up      # RabbitMQ in Docker (localhost only); management UI http://localhost:15672
# add RABBITMQ_URL to .env (see .env.example), then restart the API
pnpm run dev:worker     # Java service on http://127.0.0.1:8090 (health: /actuator/health)
pnpm run events:down    # stop RabbitMQ
```

**Environment variables (names only)**

- API: `RABBITMQ_URL` (unset means events are recorded but not published) and `OUTBOX_POLL_MS`.
- Service: `NOTIFICATIONS_DB_*`, `RABBITMQ_*` and `NOTIFICATIONS_INSPECTION_ENABLED`. `dev:worker` derives these from `DATABASE_URL` and `RABBITMQ_URL`.
- Docker Compose: `RABBITMQ_DEV_USER` and `RABBITMQ_DEV_PASSWORD`. The built-in defaults are development-only.

**Event types (schema version 1)**

- `payment.recorded`
- `payment.confirmed`
- `payment.reversed`
- `loan.approved`

They carry identifiers and amounts only. The service README has the full contract.

## Observability

`pnpm run obs:up` starts Jaeger, Prometheus and Grafana (all on 127.0.0.1).

- Traces: set `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` for the API and `TRACING_EXPORT_ENABLED=true` for the worker. One payment shows as a single trace in Jaeger (http://localhost:16686): the API request, the outbox publish and the worker's consume, joined by the W3C `traceparent` stored with each outbox event. Every response carries `X-Trace-Id`, and both services write the trace ID on every log line (`LOG_FORMAT`, ECS JSON by default in the worker).
- Metrics: the API serves Prometheus metrics at `/api/metrics` only when `METRICS_TOKEN` is set, and only to `Authorization: Bearer <token>` (the local Prometheus config uses the placeholder `dev-metrics-token`). The worker serves `/actuator/prometheus`. Prometheus: http://localhost:9090, with alert rules for a growing outbox backlog, dead letters and API errors (`ops/prometheus/alerts.yml`).
- Dashboard: Grafana at http://localhost:3000, "DriveVault: API, outbox and notifications".

## Security controls

- **Rate limits (Redis).** `REDIS_URL` makes limits shared by every API instance: failed sign-ins per connection (`LOGIN_FAILURE_LIMIT`, 30 per 15 min), the per-account lockout (5 failures, 15 min), M-Pesa prompts per person (`STK_RATE_LIMIT`, 5 sent per 10 min) and Safaricom callbacks per address (`HOOK_RATE_LIMIT`, 600 a minute). Successful sign-ins never count, so a branch behind one internet connection is not blocked. If Redis is unreachable, limits fall back to each process's memory and requests still succeed (`rate_limit_store_fallbacks_total`). `pnpm run redis:up` starts a local Redis.
- **OAuth2 / JWT (Keycloak) for the worker.** `pnpm run auth:up` starts Keycloak on http://localhost:8180 with the `drivevault` realm from `ops/keycloak/drivevault-realm.json`. With `OAUTH2_ISSUER_URI=http://localhost:8180/realms/drivevault`, the worker's `/internal/**` endpoints need a bearer token carrying the realm role `notifications-reader`: no token or a bad token gets 401, the wrong role 403. Without an issuer, `/internal/**` is closed to everyone. Get a development token with the `drivevault-ops` client (client-credentials grant, development-only secret in the realm file).
- **TLS to RabbitMQ.** `pnpm run events:up:tls` creates a throwaway local CA and server certificate (`scripts/dev-certs.mjs`, written to the gitignored `ops/rabbitmq/certs/`) and restarts RabbitMQ with TLS only on 5671 (plain AMQP off). Point the API at `amqps://...@localhost:5671` with `RABBITMQ_CA_FILE=ops/rabbitmq/certs/ca.pem`; `pnpm run dev:worker` switches the worker to its `tls` profile for `amqps://` URLs. Both sides verify the certificate and host name (TLS 1.2+, TLS 1.3 negotiated locally).
- The main API already enforces sessions, staff permissions, audit logging, CSRF-safe JSON writes and security headers; none of that moved.

These are development settings. A production broker, Redis and identity provider need managed secrets, real certificates and network isolation.

## AI assistant access (MCP)

`pnpm run mcp` starts the read-only MCP server (see `artifacts/mcp-server/README.md` for client set-up). It signs in as a staff account you choose (`DRIVEVAULT_MCP_EMAIL`, `DRIVEVAULT_MCP_PASSWORD`) and offers `portfolio_summary`, `find_loans`, `get_loan` and `loans_in_arrears`, with contact details masked and every call audited.

## Containers and Kubernetes

```powershell
docker build -f artifacts/api-server/Dockerfile -t drivevault/api:dev .
docker build -f artifacts/api-server/Dockerfile --target migrate -t drivevault/api-migrate:dev .
docker build -f artifacts/logbook-portal/Dockerfile -t drivevault/portal:dev .
docker build -t drivevault/notification-service:dev services/collections-notification-service
helm upgrade --install drivevault deploy/helm/drivevault -n drivevault --create-namespace --wait
kubectl -n drivevault port-forward svc/drivevault-portal 8088:80
```

All images run as numeric non-root users (the API on distroless). The chart's defaults are for a local cluster and include development-only MySQL, RabbitMQ and Redis; for real environments set `devDependencies.enabled=false`, point `database`/`rabbitmq`/`redis` at managed services and supply secrets through `existingSecret`. `helm test drivevault -n drivevault` runs a smoke test.

## Cloud infrastructure (Terraform, not applied)

`infra/terraform/aws` describes an AWS deployment in af-south-1: private VPC with flow logs, EKS with encrypted secrets and Pod Identity, RDS MySQL 8.4 (private, encrypted, TLS only, backed up, generated password), Amazon MQ for RabbitMQ, ElastiCache Valkey with TLS and auth, immutable scanned ECR repositories, one rotating KMS key and Secrets Manager. `terraform validate` and `terraform test` (policy checks against a mocked AWS provider) run in CI. It has never been applied; doing so creates billable resources.

## CI/CD and security gates

`.github/workflows/ci.yml` runs typecheck, unit, end-to-end (API and MCP, with Redis) and Java tests with a JaCoCo coverage gate, Helm lint plus schema validation, Terraform checks, and builds each image, refusing root images and fixable critical vulnerabilities (Trivy). `.github/workflows/security.yml` runs CodeQL, gitleaks over the full history, Trivy over dependencies and infrastructure files, dependency review on pull requests and a SonarCloud quality gate once a `SONAR_TOKEN` secret is added. Actions are pinned to commit SHAs. `Jenkinsfile` runs the same gates on Jenkins.

## Money rules

- Whole shillings only. Reducing-balance installments; the last installment absorbs rounding.
- Payments clear the oldest installment first, interest before principal. Overpayments are refused.
- Arrears and days late are worked out from the schedule and the payment dates; a loan is overdue after the policy's grace days.
- A logbook goes under lien when its loan is approved and cannot be released while a loan on it is pending, open or written off with a balance.
- Lending policy (LTV cap, amount, rate and term ranges, grace days, Paybill) is edited by the admin and enforced by the server.

## Tests

```powershell
pnpm run test       # loan engine unit tests
pnpm run test:e2e   # API end-to-end tests: needs the API running; they change data, so run pnpm run db:reset afterwards
pnpm run typecheck
pnpm run build
pnpm run test:java   # Java unit + RabbitMQ/MySQL integration tests (Docker needed)
```

Loan events end to end. Run these against a **throwaway** database: the test refuses any database that isn't local or whose name doesn't contain "test".

```powershell
docker run -d --name logbook-loans-mysqltest -e MYSQL_ROOT_PASSWORD=test-only-root -e MYSQL_DATABASE=logbook_test -e MYSQL_USER=test -e MYSQL_PASSWORD=test-only -p 127.0.0.1:3307:3306 mysql:8.4
docker exec logbook-loans-mysqltest mysql -uroot -ptest-only-root -e "CREATE DATABASE IF NOT EXISTS notifications; GRANT ALL ON notifications.* TO 'test'@'%'"
$env:DATABASE_URL="mysql://test:test-only@127.0.0.1:3307/logbook_test"; pnpm run db:push
pnpm run events:up
# API on 8081 against the test DB, with RABBITMQ_URL set; worker against the same DB (NOTIFICATIONS_DB_* or dev:worker)
$env:API_URL="http://localhost:8081/api"; pnpm run test:events
```

`test:events` posts a payment, a reversal and an approval through the API. It checks that each becomes exactly one outbox event and one notification job, and that the loan balance moved only by the API's payment. It also stops and starts the RabbitMQ container to prove events survive a broker outage. Set `SKIP_BROKER_OUTAGE=1` to skip that part.

`.github/workflows/ci.yml` runs typecheck, unit tests, build, API end-to-end tests and the Java tests. It is only active once this folder is in a GitHub repository.

## Layout

- `artifacts/api-server` Express 5 API. `src/lib/loan-engine.ts` (pure schedule, allocation and arrears maths), `loan-actions.ts` (approve, decline, write off, payments), `reports.ts`, `auth.ts` (sessions, roles, lockout), `seed.ts`.
- `artifacts/logbook-portal` React 19 + Vite + Tailwind 4 front end. Staff console and borrower portal; screen chosen by the signed-in role.
- `lib/db` Drizzle schema: customers, vehicles, loans, payments, users, sessions, audit events, settings.
- `lib/api-spec` OpenAPI contract, source of truth for `lib/api-zod` and `lib/api-client-react` (`pnpm --filter @workspace/api-spec run codegen`).

## Changes from the Replit export

- Removed the Replit-only design sandbox and build output; re-enabled Windows binaries; ports, base path and `.env` loading work on Windows.
- Added sign-in, roles, sessions and an audit trail; the skeleton had none.
- Replaced hard-coded dashboard figures and free-form status changes with a ledger-driven engine and server-checked actions.
- Added portfolio aging and PAR30, collections and disbursement reports with CSV export.
