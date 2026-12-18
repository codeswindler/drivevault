# 7. MySQL 8.4 as the database

Status: accepted (2026-12-18)

## Context

The team runs MySQL, so DriveVault moved from PostgreSQL to MySQL 8.4 LTS. The ledger, the transactional outbox and the notification service's jobs all depend on database guarantees, so the move had to keep them, not just make the queries run.

## Decision

- **One server, two databases.** `drivevault` belongs to the loan API (ledger and outbox); `notifications` belongs to the Java service, which Flyway migrates. Neither writes to the other's database.
- **TLS on every connection.** `DATABASE_TLS` is `verify` (default in production), `require` (default in development, self-signed certificate) or `off`. The dev server and RDS both refuse plain-text connections (`require_secure_transport`).
- **UTC everywhere.** Every session sets `time_zone = '+00:00'`, and timestamps are `datetime(3)`.
- **No `RETURNING`.** MySQL has none, so writes go through `db-write.ts`: insert, then read the row back by id inside the same transaction. A conditional update (for example "claim this M-Pesa callback only if it is still pending") reads the matching ids, updates only those ids under the original condition, and returns nothing if no row changed. So it still lets exactly one caller win.
- **Duplicates are rejected by unique keys** (`ER_DUP_ENTRY`): payment reference codes, loan numbers, and the notification job's `event_id`. The Java service uses a plain insert and treats a duplicate key as "already done". It does not use `INSERT IGNORE`, because that would also hide unrelated errors.
- **The outbox relay** still claims rows with `SELECT ... FOR UPDATE SKIP LOCKED` (supported since MySQL 8.0), so several API replicas never publish the same row at once.

## Consequences

- Text columns that are unique or have defaults are `varchar(255)`, because MySQL cannot index or default `TEXT`. Documents are `longblob`.
- Existing PostgreSQL data is not migrated automatically. This is a portfolio system, and its demo data reseeds itself on an empty database.
