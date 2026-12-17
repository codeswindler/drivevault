import { pgTable, uuid, text, integer, timestamp, jsonb, index } from "drizzle-orm/pg-core";

/**
 * Transactional outbox. A row is written in the same database transaction as
 * the payment or loan change it describes, so the change and its event are
 * committed (or rolled back) together. A relay publishes pending rows to
 * RabbitMQ after commit and marks them published only once the broker confirms.
 *
 * Payloads carry identifiers and amounts only: no names, phone numbers,
 * references or free-text reasons.
 */
export const outboxEventsTable = pgTable(
  "outbox_events",
  {
    id: uuid("id").primaryKey().defaultRandom(), // the event ID consumers deduplicate on
    eventType: text("event_type").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    aggregateType: text("aggregate_type").notNull(),
    aggregateId: text("aggregate_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    status: text("status").$type<"pending" | "published">().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    lastError: text("last_error"), // an error category, never a message body
    traceparent: text("traceparent"), // W3C trace context of the request that caused the event
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [index("outbox_events_pending_idx").on(t.status, t.nextAttemptAt)],
);

export type OutboxEventRecord = typeof outboxEventsTable.$inferSelect;
