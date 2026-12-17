import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  date,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { customersTable } from "./customers";
import { vehiclesTable } from "./vehicles";
import { usersTable } from "./users";

/**
 * Money columns are whole Kenyan shillings (integers).
 * Balance and arrears columns are derived from the schedule and the
 * completed payments by the loan engine; never edit them by hand.
 */
export const loansTable = pgTable(
  "loans",
  {
    id: serial("id").primaryKey(),
    loanNumber: text("loan_number").notNull().unique(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customersTable.id, { onDelete: "restrict" }),
    vehicleId: integer("vehicle_id")
      .notNull()
      .references(() => vehiclesTable.id, { onDelete: "restrict" }),
    principalAmount: integer("principal_amount").notNull(),
    /** Percent per month, e.g. 3.5 means 3.5% a month on the reducing balance. */
    interestRateMonthly: doublePrecision("interest_rate_monthly").notNull(),
    termMonths: integer("term_months").notNull(),
    monthlyInstallment: integer("monthly_installment").notNull(),
    totalPayable: integer("total_payable").notNull(),
    amountPaid: integer("amount_paid").notNull().default(0),
    remainingBalance: integer("remaining_balance").notNull(),
    principalOutstanding: integer("principal_outstanding").notNull(),
    arrearsAmount: integer("arrears_amount").notNull().default(0),
    daysPastDue: integer("days_past_due").notNull().default(0),
    ltvRatio: doublePrecision("ltv_ratio").notNull(),
    status: text("status").notNull().default("pending_approval"),
    disbursedAt: timestamp("disbursed_at", { withTimezone: true }),
    /** First installment date; later ones fall on the same day each month. */
    firstDueDate: date("first_due_date", { mode: "string" }),
    nextDueDate: date("next_due_date", { mode: "string" }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    purpose: text("purpose"),
    notes: text("notes"),
    decisionReason: text("decision_reason"),
    createdById: integer("created_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    approvedById: integer("approved_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    channel: text("channel").notNull().default("branch"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("loans_customer_idx").on(t.customerId), index("loans_vehicle_idx").on(t.vehicleId)],
);

export type LoanRecord = typeof loansTable.$inferSelect;
export type InsertLoan = typeof loansTable.$inferInsert;
