#!/usr/bin/env node
// Runs the collections-notification-service with the Maven Wrapper (no system Maven needed).
//
//   node scripts/run-worker.mjs            start the worker (development)
//   node scripts/run-worker.mjs --test     run the Java unit + RabbitMQ/MySQL integration tests (needs Docker)
//   node scripts/run-worker.mjs --package  build the runnable jar
//
// Connection settings are derived from the same variables the API uses, so there is one
// place to configure them: DATABASE_URL and RABBITMQ_URL. Explicit NOTIFICATIONS_DB_* and
// RABBITMQ_HOST/PORT/USER/PASSWORD/VHOST variables win if set. Values are passed to the
// child process environment and never printed.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "services", "collections-notification-service");
const isWindows = process.platform === "win32";
const mode = process.argv[2] ?? "--run";

const env = { ...process.env };

function fromDatabaseUrl() {
  if (env.NOTIFICATIONS_DB_URL || !env.DATABASE_URL) return;
  const u = new URL(env.DATABASE_URL);
  // Same MySQL server as the API, but the service's own "notifications" database. TLS required;
  // the session runs in UTC.
  const sslMode = env.DATABASE_TLS === "verify" ? "VERIFY_IDENTITY" : env.DATABASE_TLS === "off" ? "DISABLED" : "REQUIRED";
  env.NOTIFICATIONS_DB_URL = `jdbc:mysql://${u.hostname}:${u.port || 3306}/notifications?sslMode=${sslMode}&connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true`;
  env.NOTIFICATIONS_DB_USER ??= decodeURIComponent(u.username);
  env.NOTIFICATIONS_DB_PASSWORD ??= decodeURIComponent(u.password);
}

function fromRabbitUrl() {
  if (!env.RABBITMQ_URL || env.RABBITMQ_HOST) return;
  const u = new URL(env.RABBITMQ_URL);
  env.RABBITMQ_HOST = u.hostname;
  const tls = u.protocol === "amqps:";
  env.RABBITMQ_PORT = u.port || (tls ? "5671" : "5672");
  // amqps:// switches the worker to its "tls" profile (verifies the broker certificate
  // against RABBITMQ_CA_FILE).
  if (tls && !/\btls\b/.test(env.SPRING_PROFILES_ACTIVE ?? "")) env.SPRING_PROFILES_ACTIVE = [env.SPRING_PROFILES_ACTIVE, "tls"].filter(Boolean).join(",");
  if (u.username) env.RABBITMQ_USER = decodeURIComponent(u.username);
  if (u.password) env.RABBITMQ_PASSWORD = decodeURIComponent(u.password);
  const vhost = decodeURIComponent(u.pathname.replace(/^\//, ""));
  env.RABBITMQ_VHOST = vhost || "/";
}

let args;
if (mode === "--test") {
  args = ["-B", "test"];
} else if (mode === "--package") {
  args = ["-B", "-DskipTests", "package"];
} else {
  fromDatabaseUrl();
  fromRabbitUrl();
  env.NOTIFICATIONS_INSPECTION_ENABLED ??= "true"; // dev only; read-only, bound to 127.0.0.1
  args = ["-B", "spring-boot:run"];
}

// On Windows the wrapper is a .cmd file, which must run through the shell; the path has spaces, so quote it.
const child = isWindows
  ? spawn(`"${path.join(dir, "mvnw.cmd")}" ${args.join(" ")}`, { cwd: dir, env, stdio: "inherit", shell: true })
  : spawn("./mvnw", args, { cwd: dir, env, stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
