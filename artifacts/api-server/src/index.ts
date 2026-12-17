import app from "./app";
import { logger } from "./lib/logger";
import { purgeExpiredSessions } from "./lib/auth";
import { ensureLoansCurrent } from "./lib/loan-service";
import { seedIfEmpty } from "./lib/seed";
import { startOutboxRelay } from "./lib/outbox-relay";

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

  app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }
    logger.info({ port }, "Server listening");
    // Publishes committed loan/payment events to RabbitMQ when RABBITMQ_URL is set.
    startOutboxRelay();
  });
}

start().catch((err) => {
  logger.error({ err }, "Failed to start");
  process.exit(1);
});
