import { defineConfig } from "drizzle-kit";
import { credentialsFromUrl, tlsOptions } from "./src/connection";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL, ensure the database is provisioned");
}

export default defineConfig({
  schema: "./src/schema/index.ts",
  dialect: "mysql",
  dbCredentials: { ...credentialsFromUrl(process.env.DATABASE_URL), ...tlsOptions() },
});
