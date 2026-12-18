import app from "./app";
import { logger } from "./lib/logger";
import { purgeExpiredSessions } from "./lib/auth";
import { ensureLoansCurrent } from "./lib/loan-service";
import { seedIfEmpty } from "./lib/seed";
import { startOutboxRelay, stopOutboxRelay } from "./lib/outbox-relay";
import { shutdownTelemetry } from "./lib/telemetry";
import { startRateLimitStore } from "./lib/rate-limit";

const rawPort = process.env["API_PORT"] ?? process.env["PORT"] ?? "8080";
const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

async function start() {
  await seedIfEmpty();
  await ensureLoansCurrent(true);
  await purgeExpiredSessions();

  // Keep arrears current: re-evaluate open loans hourly (cheap; only changes when the date rolls over or payments land).
  setInterval(() => {
    ensureLoansCurrent(true).catch((err) => logger.error({ err }, "Arrears refresh failed"));
    purgeExpiredSessions().catch((err) => logger.error({ err }, "Session purge failed"));
  }, 60 * 60 * 1000).unref();

  // Shared counters for rate limits and sign-in lockouts (Redis when REDIS_URL is set).
  await startRateLimitStore();

  const server = app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }
    logger.info({ port }, "Server listening");
    // Publishes committed loan/payment events to RabbitMQ when RABBITMQ_URL is set.
    startOutboxRelay();
  });
  // Keep idle connections open longer than a load balancer's own idle timeout
  // (60s on AWS ALB) so the server never closes a socket the client is about to reuse.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  // Graceful shutdown (Kubernetes sends SIGTERM): stop taking requests, let in-flight ones
  // finish, stop the relay, flush traces, then exit. Force-exit if that takes too long.
  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, "Shutting down");
    setTimeout(() => process.exit(1), 20_000).unref();
    server.close(() => {
      void Promise.allSettled([stopOutboxRelay(), shutdownTelemetry()]).finally(() => process.exit(0));
    });
    server.closeIdleConnections();
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}

start().catch((err) => {
  logger.error({ err }, "Failed to start");
  process.exit(1);
});
