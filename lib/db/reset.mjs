// Development only: empties the database so the API re-seeds demo data on next start.
import mysql from "mysql2/promise";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
if (process.env.NODE_ENV === "production") throw new Error("Refusing to reset a production database");
// TLS as in src/connection.ts: "require" (encrypted) unless DATABASE_TLS says otherwise.
const tls = process.env.DATABASE_TLS ?? "require";
const conn = await mysql.createConnection({ uri: url, ...(tls === "off" ? {} : { ssl: { rejectUnauthorized: tls === "verify" } }) });
const [rows] = await conn.query("select table_name as name from information_schema.tables where table_schema = database()");
await conn.query("SET FOREIGN_KEY_CHECKS = 0");
for (const { name } of rows) await conn.query("DROP TABLE IF EXISTS ??", [name]);
await conn.query("SET FOREIGN_KEY_CHECKS = 1");
await conn.end();
console.log(`Database emptied (${rows.length} tables dropped)`);
