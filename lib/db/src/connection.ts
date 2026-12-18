import { readFileSync } from "node:fs";

/**
 * TLS for every database connection. DATABASE_TLS:
 *  - "verify" (default in production): encrypted and the server certificate is checked,
 *    against DATABASE_CA_FILE when set (e.g. the RDS CA bundle) or the system CAs.
 *  - "require" (default otherwise): encrypted, certificate not checked; for local containers
 *    whose certificate is self-signed.
 *  - "off": plain TCP, only for a database on a private socket.
 */
export function tlsOptions(): { ssl?: { rejectUnauthorized: boolean; ca?: string } } {
  const mode = process.env["DATABASE_TLS"] ?? (process.env["NODE_ENV"] === "production" ? "verify" : "require");
  if (mode === "off") return {};
  if (mode === "require") return { ssl: { rejectUnauthorized: false } };
  if (mode !== "verify") throw new Error(`DATABASE_TLS must be verify, require or off (got "${mode}")`);
  const caFile = process.env["DATABASE_CA_FILE"];
  return { ssl: { rejectUnauthorized: true, ...(caFile ? { ca: readFileSync(caFile, "utf8") } : {}) } };
}

/** Host, port, user, password and database from DATABASE_URL (mysql://user:pass@host:port/db). */
export function credentialsFromUrl(url: string) {
  const u = new URL(url);
  if (u.protocol !== "mysql:") throw new Error("DATABASE_URL must start with mysql://");
  return {
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ""),
  };
}
