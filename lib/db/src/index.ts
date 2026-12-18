import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema";
import { credentialsFromUrl, tlsOptions } from "./connection";

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

/** MySQL 8.4 over TLS. Times are stored and read as UTC; money is whole shillings in INT columns. */
export const pool = mysql.createPool({
  ...credentialsFromUrl(process.env.DATABASE_URL),
  ...tlsOptions(),
  timezone: "Z",
  connectionLimit: Number(process.env.DATABASE_POOL_SIZE ?? 10),
  enableKeepAlive: true,
});
// Every session works in UTC, so CURRENT_TIMESTAMP defaults match the UTC values the app writes.
pool.pool.on("connection", (conn) => {
  conn.query("SET time_zone = '+00:00'");
});
export const db = drizzle(pool, { schema, mode: "default" });

export type Database = typeof db;

export * from "./schema";
export { credentialsFromUrl, tlsOptions } from "./connection";
