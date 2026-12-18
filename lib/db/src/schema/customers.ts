import { sql } from "drizzle-orm";
import { mysqlTable, int, varchar, text, datetime } from "drizzle-orm/mysql-core";

export const customersTable = mysqlTable("customers", {
  id: int("id").autoincrement().primaryKey(),
  fullName: text("full_name").notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  phone: text("phone").notNull(),
  nationalId: varchar("national_id", { length: 255 }).notNull().unique(),
  location: text("location").notNull(),
  kycStatus: varchar("kyc_status", { length: 255 }).notNull().default("pending"),
  creditScore: int("credit_score").notNull().default(650),
  /** "staff" when onboarded at the branch, "self_signup" when the borrower registered online. */
  source: varchar("source", { length: 255 }).notNull().default("staff"),
  occupation: text("occupation"),
  /** Declared by the borrower, whole KES per month. */
  monthlyIncome: int("monthly_income"),
  kraPin: text("kra_pin"),
  createdAt: datetime("created_at", { mode: "date", fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`),
});

export type CustomerRecord = typeof customersTable.$inferSelect;
export type InsertCustomer = typeof customersTable.$inferInsert;
