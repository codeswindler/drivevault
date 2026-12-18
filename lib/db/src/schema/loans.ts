import { sql } from "drizzle-orm";
import { mysqlTable, int, varchar, text, double, date, datetime, index } from "drizzle-orm/mysql-core";
import { customersTable } from "./customers";
import { vehiclesTable } from "./vehicles";
import { usersTable } from "./users";

/**
 * Money columns are whole Kenyan shillings (integers).
 * Balance and arrears columns are derived from the schedule and the
 * completed payments by the loan engine; never edit them by hand.
 */
export const loansTable = mysqlTable(
  "loans",
  {
    id: int("id").autoincrement().primaryKey(),
    loanNumber: varchar("loan_number", { length: 255 }).notNull().unique(),
    customerId: int("customer_id")
      .notNull()
      .references(() => customersTable.id, { onDelete: "restrict" }),
    vehicleId: int("vehicle_id")
      .notNull()
      .references(() => vehiclesTable.id, { onDelete: "restrict" }),
    principalAmount: int("principal_amount").notNull(),
    /** Percent per month, e.g. 3.5 means 3.5% a month on the reducing balance. */
    interestRateMonthly: double("interest_rate_monthly").notNull(),
    termMonths: int("term_months").notNull(),
    monthlyInstallment: int("monthly_installment").notNull(),
    totalPayable: int("total_payable").notNull(),
    amountPaid: int("amount_paid").notNull().default(0),
    remainingBalance: int("remaining_balance").notNull(),
    principalOutstanding: int("principal_outstanding").notNull(),
    arrearsAmount: int("arrears_amount").notNull().default(0),
    daysPastDue: int("days_past_due").notNull().default(0),
    ltvRatio: double("ltv_ratio").notNull(),
    status: varchar("status", { length: 255 }).notNull().default("pending_approval"),
    disbursedAt: datetime("disbursed_at", { mode: "date", fsp: 3 }),
    /** First installment date; later ones fall on the same day each month. */
    firstDueDate: date("first_due_date", { mode: "string" }),
    nextDueDate: date("next_due_date", { mode: "string" }),
    closedAt: datetime("closed_at", { mode: "date", fsp: 3 }),
    purpose: text("purpose"),
    notes: text("notes"),
    decisionReason: text("decision_reason"),
    createdById: int("created_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    approvedById: int("approved_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    channel: varchar("channel", { length: 255 }).notNull().default("branch"),
    createdAt: datetime("created_at", { mode: "date", fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (t) => [index("loans_customer_idx").on(t.customerId), index("loans_vehicle_idx").on(t.vehicleId)],
);

export type LoanRecord = typeof loansTable.$inferSelect;
export type InsertLoan = typeof loansTable.$inferInsert;
