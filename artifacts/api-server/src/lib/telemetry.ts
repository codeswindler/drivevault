import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import {
  context,
  propagation,
  trace,
  SpanKind,
  SpanStatusCode,
  ROOT_CONTEXT,
  type Context,
  type Span,
} from "@opentelemetry/api";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { BatchSpanProcessor, type SpanProcessor } from "@opentelemetry/sdk-trace-base";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";
import client from "prom-client";

/**
 * Observability for the loan API: W3C trace context, OpenTelemetry spans and
 * Prometheus metrics.
 *
 * Tracing is done by hand rather than by auto-instrumentation because the API is
 * bundled with esbuild, which defeats require-hook patching. Spans cover each HTTP
 * request and each outbox publish. The outbox stores the request's `traceparent`,
 * so the publish and the Java consumer join the same trace as the HTTP request
 * that caused the event, even though publishing happens later.
 *
 * Spans are exported over OTLP/HTTP only when OTEL_EXPORTER_OTLP_ENDPOINT (or
 * OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) is set. Without an exporter, trace IDs still
 * exist for log correlation and propagation.
 */

const SERVICE = process.env["OTEL_SERVICE_NAME"] ?? "drivevault-api";

function exporterUrl(): string | null {
  const traces = process.env["OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"]?.trim();
  if (traces) return traces;
  const base = process.env["OTEL_EXPORTER_OTLP_ENDPOINT"]?.trim();
  return base ? `${base.replace(/\/$/, "")}/v1/traces` : null;
}

const processors: SpanProcessor[] = [];
const url = exporterUrl();
if (url) processors.push(new BatchSpanProcessor(new OTLPTraceExporter({ url })));

const provider = new NodeTracerProvider({
  resource: resourceFromAttributes({ [ATTR_SERVICE_NAME]: SERVICE, "deployment.environment": process.env["NODE_ENV"] ?? "development" }),
  spanProcessors: processors,
});
provider.register({ propagator: new W3CTraceContextPropagator() });

export const tracer = trace.getTracer("drivevault-api");
export const tracingExportEnabled = !!url;

export async function shutdownTelemetry() {
  await provider.shutdown().catch(() => undefined);
}

/** The active span's IDs, for log lines. */
export function traceFields(): Record<string, string> {
  const span = trace.getActiveSpan();
  if (!span) return {};
  const c = span.spanContext();
  return { trace_id: c.traceId, span_id: c.spanId };
}

/** The current trace context as a W3C traceparent string, to store with an outbox row. */
export function currentTraceparent(): string | null {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return carrier["traceparent"] ?? null;
}

/** A context whose parent is the stored traceparent (or a new root if there is none). */
export function contextFromTraceparent(traceparent: string | null | undefined): Context {
  return traceparent ? propagation.extract(ROOT_CONTEXT, { traceparent }) : ROOT_CONTEXT;
}

/** Headers carrying the given span's context, for an outgoing message. */
export function traceHeaders(ctx: Context, span: Span): Record<string, string> {
  const carrier: Record<string, string> = {};
  propagation.inject(trace.setSpan(ctx, span), carrier);
  return carrier;
}

export { SpanKind, SpanStatusCode };

/* ------------------------------------------------------------------ metrics */

export const registry = new client.Registry();
registry.setDefaultLabels({ service: SERVICE });
client.collectDefaultMetrics({ register: registry });

const httpDuration = new client.Histogram({
  name: "http_server_request_duration_seconds",
  help: "HTTP request duration by route template and status class",
  labelNames: ["method", "route", "status"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [registry],
});

export const outboxPublished = new client.Counter({
  name: "outbox_events_published_total",
  help: "Outbox events published to RabbitMQ and confirmed by the broker",
  labelNames: ["event_type"] as const,
  registers: [registry],
});

export const outboxPublishFailures = new client.Counter({
  name: "outbox_publish_failures_total",
  help: "Outbox publish attempts that failed and will be retried, by reason",
  labelNames: ["reason"] as const,
  registers: [registry],
});

export const outboxEventsWritten = new client.Counter({
  name: "outbox_events_written_total",
  help: "Events written to the outbox together with a committed-or-rolled-back change",
  labelNames: ["event_type"] as const,
  registers: [registry],
});

/** Registered by the outbox relay: called on each scrape to report the backlog. */
export function registerOutboxBacklogGauge(read: () => Promise<{ pending: number; oldestAgeSeconds: number }>) {
  const pendingGauge = new client.Gauge({
    name: "outbox_pending_events",
    help: "Events waiting in the outbox to be published",
    registers: [registry],
    async collect() {
      this.set((await read()).pending);
    },
  });
  const ageGauge = new client.Gauge({
    name: "outbox_oldest_pending_age_seconds",
    help: "Age of the oldest unpublished outbox event (0 when none)",
    registers: [registry],
    async collect() {
      this.set((await read()).oldestAgeSeconds);
    },
  });
  return { pendingGauge, ageGauge };
}

/* --------------------------------------------------------------- middleware */

/**
 * One server span per request (continuing an incoming traceparent if present),
 * request metrics labelled by route template (never by raw URL, to keep label
 * cardinality bounded), and an X-Trace-Id response header for support tickets.
 */
export const observeRequests: RequestHandler = (req, res, next) => {
  const parent = propagation.extract(ROOT_CONTEXT, req.headers);
  const span = tracer.startSpan(`${req.method} ${req.baseUrl || ""}`, { kind: SpanKind.SERVER, attributes: { "http.request.method": req.method } }, parent);
  const started = process.hrtime.bigint();
  res.setHeader("X-Trace-Id", span.spanContext().traceId);
  res.on("finish", () => {
    const route = req.route?.path ? `${req.baseUrl}${req.route.path}` : "unmatched";
    const status = res.statusCode;
    span.updateName(`${req.method} ${route}`);
    span.setAttribute("http.route", route);
    span.setAttribute("http.response.status_code", status);
    if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
    span.end();
    httpDuration.observe({ method: req.method, route, status: `${Math.floor(status / 100)}xx` }, Number(process.hrtime.bigint() - started) / 1e9);
  });
  context.with(trace.setSpan(parent, span), () => next());
};

/**
 * GET /api/metrics in Prometheus text format. Disabled unless METRICS_TOKEN is set;
 * the scraper must send `Authorization: Bearer <METRICS_TOKEN>`.
 */
export const metricsEndpoint: RequestHandler = async (req, res) => {
  const token = process.env["METRICS_TOKEN"]?.trim();
  if (!token) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  const given = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  res.setHeader("Content-Type", registry.contentType);
  res.send(await registry.metrics());
};
