import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";

export const customersTable = pgTable("customers", {
  id: serial("id").primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone").notNull(),
  nationalId: text("national_id").notNull().unique(),
  location: text("location").notNull(),
  kycStatus: text("kyc_status").notNull().default("pending"),
  creditScore: integer("credit_score").notNull().default(650),
  /** "staff" when onboarded at the branch, "self_signup" when the borrower registered online. */
  source: text("source").notNull().default("staff"),
  occupation: text("occupation"),
  /** Declared by the borrower, whole KES per month. */
  monthlyIncome: integer("monthly_income"),
  kraPin: text("kra_pin"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type CustomerRecord = typeof customersTable.$inferSelect;
export type InsertCustomer = typeof customersTable.$inferInsert;
