import { sql } from "drizzle-orm";
import { mysqlTable, int, varchar, text, boolean, double, datetime, json, index } from "drizzle-orm/mysql-core";
import { usersTable } from "./users";

export const auditEventsTable = mysqlTable(
  "audit_events",
  {
    id: int("id").autoincrement().primaryKey(),
    actorId: int("actor_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    actorName: text("actor_name").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: int("entity_id"),
    summary: text("summary").notNull(),
    amount: int("amount"),
    details: json("details"),
    createdAt: datetime("created_at", { mode: "date", fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (t) => [index("audit_created_idx").on(t.createdAt)],
);

export type AuditEventRecord = typeof auditEventsTable.$inferSelect;

/** Single-row lending policy, editable by admins. */
export const settingsTable = mysqlTable("settings", {
  id: int("id").primaryKey().default(1),
  maxLtvPercent: int("max_ltv_percent").notNull().default(70),
  defaultInterestRateMonthly: double("default_interest_rate_monthly")
    .notNull()
    .default(4),
  minInterestRateMonthly: double("min_interest_rate_monthly").notNull().default(2),
  maxInterestRateMonthly: double("max_interest_rate_monthly").notNull().default(8),
  minPrincipal: int("min_principal").notNull().default(50000),
  maxPrincipal: int("max_principal").notNull().default(10000000),
  minTermMonths: int("min_term_months").notNull().default(1),
  maxTermMonths: int("max_term_months").notNull().default(36),
  graceDays: int("grace_days").notNull().default(0),
  paybillNumber: varchar("paybill_number", { length: 255 }).notNull().default("522418"),
  branchName: varchar("branch_name", { length: 255 }).notNull().default("Westlands Branch"),
  supportPhone: varchar("support_phone", { length: 255 }).notNull().default("0709 418 522"),
  selfSignupEnabled: boolean("self_signup_enabled").notNull().default(true),
  /** Role defaults the owner has customised; null means the built-in defaults. */
  rolePermissions: json("role_permissions").$type<Record<string, string[]> | null>(),
  updatedAt: datetime("updated_at", { mode: "date", fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`),
});

export type SettingsRecord = typeof settingsTable.$inferSelect;
