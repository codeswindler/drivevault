import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { mysqlTable, int, varchar, text, datetime, json, index } from "drizzle-orm/mysql-core";

/**
 * Transactional outbox. A row is written in the same database transaction as
 * the payment or loan change it describes, so the change and its event are
 * committed (or rolled back) together. A relay publishes pending rows to
 * RabbitMQ after commit and marks them published only once the broker confirms.
 *
 * Payloads carry identifiers and amounts only: no names, phone numbers,
 * references or free-text reasons.
 */
export const outboxEventsTable = mysqlTable(
  "outbox_events",
  {
    id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => randomUUID()), // the event ID consumers deduplicate on
    eventType: varchar("event_type", { length: 64 }).notNull(),
    schemaVersion: int("schema_version").notNull(),
    aggregateType: varchar("aggregate_type", { length: 32 }).notNull(),
    aggregateId: varchar("aggregate_id", { length: 64 }).notNull(),
    payload: json("payload").$type<Record<string, unknown>>().notNull(),
    occurredAt: datetime("occurred_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    status: varchar("status", { length: 16 }).$type<"pending" | "published">().notNull().default("pending"),
    attempts: int("attempts").notNull().default(0),
    nextAttemptAt: datetime("next_attempt_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    lastError: varchar("last_error", { length: 255 }), // an error category, never a message body
    traceparent: varchar("traceparent", { length: 64 }), // W3C trace context of the request that caused the event
    publishedAt: datetime("published_at", { mode: "date", fsp: 3 }),
  },
  (t) => [index("outbox_events_pending_idx").on(t.status, t.nextAttemptAt)],
);

export type OutboxEventRecord = typeof outboxEventsTable.$inferSelect;
