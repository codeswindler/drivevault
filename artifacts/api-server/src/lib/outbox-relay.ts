import { readFileSync } from "node:fs";
import amqp, { type ChannelModel, type ConfirmChannel } from "amqplib";
import { and, asc, eq, lte, sql } from "drizzle-orm";
import { db, outboxEventsTable } from "@workspace/db";
import { EXCHANGE, toEnvelope } from "./events";
import { logger } from "./logger";
import {
  SpanKind,
  SpanStatusCode,
  contextFromTraceparent,
  outboxPublished,
  outboxPublishFailures,
  registerOutboxBacklogGauge,
  traceHeaders,
  tracer,
} from "./telemetry";

/**
 * Outbox relay: publishes committed outbox rows to RabbitMQ.
 *
 * - Runs only when RABBITMQ_URL is set. Without it, events stay "pending" in the
 *   outbox and payments and approvals carry on normally: nothing waits for the broker.
 * - Uses a confirm channel and `mandatory` publishing. A row is marked published only
 *   after the broker acknowledges it AND it was routed to at least one queue. Anything
 *   else (broker down, nack, unroutable, timeout) leaves it pending with a backoff, so
 *   it is retried later. Retrying can deliver an event twice; the consumer deduplicates
 *   on the event ID.
 * - Logs the event ID, type and outcome only, never the payload.
 */

const BATCH = 50;
const CONFIRM_TIMEOUT_MS = 10_000;
const MAX_BACKOFF_MS = 5 * 60_000;

type Outcome = "published" | "unroutable" | "nack" | "broker_unavailable" | "timeout" | "invalid_event";

let connection: ChannelModel | null = null;
let channel: ConfirmChannel | null = null;
let connecting: Promise<void> | null = null;
let running = false;
let timer: NodeJS.Timeout | null = null;
const returned = new Set<string>();

function brokerUrl() {
  return process.env["RABBITMQ_URL"]?.trim() || null;
}

function backoffMs(attempts: number) {
  return Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(attempts, 12));
}

/**
 * TLS for amqps:// URLs. RABBITMQ_CA_FILE adds a private CA (e.g. the local dev CA from
 * scripts/dev-certs.mjs); certificates are always verified, never skipped.
 */
function tlsOptions(url: string) {
  if (!url.startsWith("amqps://")) return {};
  const caFile = process.env["RABBITMQ_CA_FILE"];
  return { ca: caFile ? [readFileSync(caFile)] : undefined, minVersion: "TLSv1.2" as const, servername: new URL(url).hostname };
}

async function connect() {
  const url = brokerUrl();
  if (!url) return;
  const conn = await amqp.connect(url, { clientProperties: { connection_name: "drivevault-api-outbox-relay" }, ...tlsOptions(url) });
  const ch = await conn.createConfirmChannel();
  await ch.assertExchange(EXCHANGE, "topic", { durable: true });
  ch.on("return", (msg) => {
    const id = msg.properties.messageId;
    if (typeof id === "string") returned.add(id);
  });
  const drop = (why: string) => () => {
    if (connection === conn) {
      logger.warn({ category: why }, "Outbox relay lost the broker connection; events stay pending and will be retried");
      connection = null;
      channel = null;
    }
  };
  conn.on("close", drop("connection_closed"));
  conn.on("error", drop("connection_error"));
  ch.on("close", drop("channel_closed"));
  ch.on("error", drop("channel_error"));
  connection = conn;
  channel = ch;
  logger.info({ exchange: EXCHANGE }, "Outbox relay connected to RabbitMQ");
}

async function ensureChannel(): Promise<ConfirmChannel | null> {
  if (channel) return channel;
  if (!connecting) {
    connecting = connect()
      .catch((err: unknown) => {
        logger.warn({ category: "broker_unavailable", code: (err as { code?: string })?.code }, "Outbox relay cannot reach RabbitMQ; will retry");
      })
      .finally(() => {
        connecting = null;
      });
  }
  await connecting;
  return channel;
}

function publishOne(ch: ConfirmChannel, row: typeof outboxEventsTable.$inferSelect): Promise<Outcome> {
  let body: Buffer;
  let envelope;
  try {
    envelope = toEnvelope(row);
    body = Buffer.from(JSON.stringify(envelope));
  } catch {
    return Promise.resolve("invalid_event");
  }
  // The publish span is a child of the HTTP request that wrote the event, so one
  // trace runs from the request, through RabbitMQ, into the Java consumer.
  const parent = contextFromTraceparent(row.traceparent);
  const span = tracer.startSpan(
    `${EXCHANGE} publish`,
    {
      kind: SpanKind.PRODUCER,
      attributes: {
        "messaging.system": "rabbitmq",
        "messaging.operation.type": "publish",
        "messaging.destination.name": EXCHANGE,
        "messaging.rabbitmq.destination.routing_key": envelope.eventType,
        "messaging.message.id": envelope.eventId,
      },
    },
    parent,
  );
  const traceCtx = traceHeaders(parent, span);
  const finish = (outcome: Outcome) => {
    span.setAttribute("drivevault.outbox.outcome", outcome);
    if (outcome !== "published") span.setStatus({ code: SpanStatusCode.ERROR, message: outcome });
    span.end();
    return outcome;
  };
  return new Promise<Outcome>((res) => {
    const resolve = (o: Outcome) => res(finish(o));
    const t = setTimeout(() => resolve("timeout"), CONFIRM_TIMEOUT_MS);
    try {
      ch.publish(
        EXCHANGE,
        envelope.eventType,
        body,
        {
          persistent: true,
          mandatory: true,
          contentType: "application/json",
          messageId: envelope.eventId,
          correlationId: envelope.correlationId,
          type: envelope.eventType,
          timestamp: Math.floor(Date.now() / 1000),
          headers: { "x-schema-version": envelope.schemaVersion, ...traceCtx },
        },
        (err) => {
          clearTimeout(t);
          if (err) return resolve("nack");
          // basic.return arrives before basic.ack, so the set is already filled.
          if (returned.delete(envelope.eventId)) return resolve("unroutable");
          resolve("published");
        },
      );
    } catch {
      clearTimeout(t);
      resolve("broker_unavailable");
    }
  });
}

/** Publish one batch of due events. Exported for tests and manual runs. */
export async function relayOnce(): Promise<{ published: number; failed: number }> {
  if (!brokerUrl()) return { published: 0, failed: 0 };
  let published = 0;
  let failed = 0;
  await db.transaction(async (tx) => {
    // SKIP LOCKED lets several API instances share the outbox without publishing the same row at once.
    const rows = await tx
      .select()
      .from(outboxEventsTable)
      .where(and(eq(outboxEventsTable.status, "pending"), lte(outboxEventsTable.nextAttemptAt, new Date())))
      .orderBy(asc(outboxEventsTable.occurredAt))
      .limit(BATCH)
      .for("update", { skipLocked: true });
    if (!rows.length) return;
    const ch = await ensureChannel();
    for (const row of rows) {
      const outcome: Outcome = ch ? await publishOne(ch, row) : "broker_unavailable";
      if (outcome === "published") {
        published++;
        outboxPublished.inc({ event_type: row.eventType });
        await tx.update(outboxEventsTable).set({ status: "published", publishedAt: new Date(), attempts: row.attempts + 1, lastError: null }).where(eq(outboxEventsTable.id, row.id));
        logger.info({ eventId: row.id, eventType: row.eventType, outcome }, "Event published");
      } else {
        failed++;
        outboxPublishFailures.inc({ reason: outcome });
        await tx
          .update(outboxEventsTable)
          .set({ attempts: row.attempts + 1, lastError: outcome, nextAttemptAt: new Date(Date.now() + backoffMs(row.attempts)) })
          .where(eq(outboxEventsTable.id, row.id));
        logger.warn({ eventId: row.id, eventType: row.eventType, outcome, attempt: row.attempts + 1 }, "Event not published; will retry");
        if (outcome === "broker_unavailable" || outcome === "timeout") {
          // The rest of the batch would fail the same way: leave them for the next round untouched.
          break;
        }
      }
    }
  });
  return { published, failed };
}

/** Start polling the outbox. No-op unless RABBITMQ_URL is set. */
export function startOutboxRelay() {
  if (!brokerUrl()) {
    logger.info("RABBITMQ_URL not set: outbox events are recorded but not published");
    return;
  }
  const every = Math.max(200, Number(process.env["OUTBOX_POLL_MS"] ?? 1000) || 1000);
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      // Drain quickly while there is a backlog, then fall back to polling.
      for (let i = 0; i < 20; i++) {
        const r = await relayOnce();
        if (r.published < BATCH) break;
      }
    } catch (err) {
      logger.error({ category: "relay_error", code: (err as { code?: string })?.code }, "Outbox relay round failed; will retry");
    } finally {
      running = false;
    }
  };
  timer = setInterval(() => void tick(), every);
  timer.unref();
  void tick();
}

export async function stopOutboxRelay() {
  if (timer) clearInterval(timer);
  timer = null;
  await connection?.close().catch(() => undefined);
  connection = null;
  channel = null;
}

/** How many events are waiting, and for how long the oldest has waited. */
export async function outboxBacklog() {
  const [r] = await db
    .select({
      pending: sql<number>`count(*)`,
      oldest: sql<string>`coalesce(timestampdiff(microsecond, min(${outboxEventsTable.occurredAt}), utc_timestamp(3)) / 1000000, 0)`,
    })
    .from(outboxEventsTable)
    .where(eq(outboxEventsTable.status, "pending"));
  return { pending: Number(r?.pending ?? 0), oldestAgeSeconds: Math.round(Number(r?.oldest ?? 0)) };
}

registerOutboxBacklogGauge(outboxBacklog);
