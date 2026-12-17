import {
  pgTable,
  serial,
  text,
  integer,
  jsonb,
  doublePrecision,
  timestamp,
  index,
  boolean,
} from "drizzle-orm/pg-core";
import { usersTable } from "./users";

export const auditEventsTable = pgTable(
  "audit_events",
  {
    id: serial("id").primaryKey(),
    actorId: integer("actor_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    actorName: text("actor_name").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: integer("entity_id"),
    summary: text("summary").notNull(),
    amount: integer("amount"),
    details: jsonb("details"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("audit_created_idx").on(t.createdAt)],
);

export type AuditEventRecord = typeof auditEventsTable.$inferSelect;

/** Single-row lending policy, editable by admins. */
export const settingsTable = pgTable("settings", {
  id: integer("id").primaryKey().default(1),
  maxLtvPercent: integer("max_ltv_percent").notNull().default(70),
  defaultInterestRateMonthly: doublePrecision("default_interest_rate_monthly")
    .notNull()
    .default(4),
  minInterestRateMonthly: doublePrecision("min_interest_rate_monthly").notNull().default(2),
  maxInterestRateMonthly: doublePrecision("max_interest_rate_monthly").notNull().default(8),
  minPrincipal: integer("min_principal").notNull().default(50000),
  maxPrincipal: integer("max_principal").notNull().default(10000000),
  minTermMonths: integer("min_term_months").notNull().default(1),
  maxTermMonths: integer("max_term_months").notNull().default(36),
  graceDays: integer("grace_days").notNull().default(0),
  paybillNumber: text("paybill_number").notNull().default("522418"),
  branchName: text("branch_name").notNull().default("Westlands Branch"),
  supportPhone: text("support_phone").notNull().default("0709 418 522"),
  selfSignupEnabled: boolean("self_signup_enabled").notNull().default(true),
  /** Role defaults the owner has customised; null means the built-in defaults. */
  rolePermissions: jsonb("role_permissions").$type<Record<string, string[]> | null>(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type SettingsRecord = typeof settingsTable.$inferSelect;
