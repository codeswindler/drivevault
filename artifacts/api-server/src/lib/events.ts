import { z } from "zod";
import { outboxEventsTable } from "@workspace/db";
import type { Tx } from "./loan-service";
import { currentTraceparent, outboxEventsWritten } from "./telemetry";

/**
 * Loan lifecycle events, version 1.
 *
 * Each event is written to the outbox inside the same transaction as the change it
 * describes (see loan-actions.ts) and is published to RabbitMQ after commit by
 * outbox-relay.ts. Payloads hold identifiers and amounts only: no names, phone
 * numbers, payment references or free-text reasons. A consumer that needs more
 * must look it up through a narrowly scoped, authorised call.
 *
 * The same contract is validated by the Java consumer
 * (services/collections-notification-service, EventEnvelope.java).
 */
export const SCHEMA_VERSION = 1;
export const EXCHANGE = "drivevault.events";

const ids = {
  loanId: z.number().int().positive(),
  loanNumber: z.string().regex(/^LN-\d{4}-\d{4}$/),
  customerId: z.number().int().positive(),
};
const money = { amount: z.number().int().positive(), currency: z.literal("KES") };
const paymentPayload = z.object({ paymentId: z.number().int().positive(), ...ids, ...money, channel: z.enum(["mpesa", "bank_transfer", "card", "cash"]) }).strict();

export const PAYLOADS = {
  "payment.recorded": paymentPayload,
  "payment.confirmed": paymentPayload,
  "payment.reversed": paymentPayload,
  "loan.approved": z
    .object({ ...ids, principalAmount: z.number().int().positive(), currency: z.literal("KES"), termMonths: z.number().int().positive(), firstDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })
    .strict(),
} as const;

export type EventType = keyof typeof PAYLOADS;
export type EventPayload<T extends EventType> = z.infer<(typeof PAYLOADS)[T]>;

const AGGREGATE: Record<EventType, "payment" | "loan"> = {
  "payment.recorded": "payment",
  "payment.confirmed": "payment",
  "payment.reversed": "payment",
  "loan.approved": "loan",
};

export const envelopeSchema = z
  .object({
    eventId: z.string().uuid(),
    eventType: z.enum(Object.keys(PAYLOADS) as [EventType, ...EventType[]]),
    schemaVersion: z.literal(SCHEMA_VERSION),
    aggregateType: z.enum(["payment", "loan"]),
    aggregateId: z.string().min(1),
    occurredAt: z.string().datetime({ offset: true }),
    correlationId: z.string().min(1),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict()
  .superRefine((e, ctx) => {
    const r = PAYLOADS[e.eventType].safeParse(e.payload);
    if (!r.success) ctx.addIssue({ code: "custom", message: `payload does not match ${e.eventType} v${SCHEMA_VERSION}` });
    if (AGGREGATE[e.eventType] !== e.aggregateType) ctx.addIssue({ code: "custom", message: "aggregateType does not match eventType" });
  });

export type EventEnvelope = z.infer<typeof envelopeSchema>;

/**
 * Write an event to the outbox using the caller's transaction. Throws (and so rolls
 * the whole change back) if the payload breaks the contract: a malformed event is a
 * programming error and must never be committed.
 */
export async function enqueueEvent<T extends EventType>(tx: Tx, eventType: T, aggregateId: number, payload: EventPayload<T>) {
  const parsed = PAYLOADS[eventType].parse(payload);
  await tx.insert(outboxEventsTable).values({
    eventType,
    schemaVersion: SCHEMA_VERSION,
    aggregateType: AGGREGATE[eventType],
    aggregateId: String(aggregateId),
    payload: parsed as Record<string, unknown>,
    traceparent: currentTraceparent(),
  });
  outboxEventsWritten.inc({ event_type: eventType });
}

/** Turn a stored outbox row into the wire envelope, validating it again on the way out. */
export function toEnvelope(row: typeof outboxEventsTable.$inferSelect): EventEnvelope {
  const loanId = (row.payload as { loanId?: number }).loanId;
  return envelopeSchema.parse({
    eventId: row.id,
    eventType: row.eventType,
    schemaVersion: row.schemaVersion,
    aggregateType: row.aggregateType,
    aggregateId: row.aggregateId,
    occurredAt: row.occurredAt.toISOString(),
    correlationId: loanId ? `loan-${loanId}` : `${row.aggregateType}-${row.aggregateId}`,
    payload: row.payload,
  });
}

