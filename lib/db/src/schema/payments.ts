import { sql } from "drizzle-orm";
import { mysqlTable, int, varchar, text, datetime, index } from "drizzle-orm/mysql-core";
import { customersTable } from "./customers";
import { loansTable } from "./loans";
import { usersTable } from "./users";

export const paymentsTable = mysqlTable(
  "payments",
  {
    id: int("id").autoincrement().primaryKey(),
    loanId: int("loan_id")
      .notNull()
      .references(() => loansTable.id, { onDelete: "restrict" }),
    customerId: int("customer_id")
      .notNull()
      .references(() => customersTable.id, { onDelete: "restrict" }),
    /** Whole Kenyan shillings. */
    amount: int("amount").notNull(),
    paymentMethod: varchar("payment_method", { length: 255 }).notNull().default("mpesa"),
    /** M-Pesa / bank / receipt reference. Unique so nothing is posted twice. */
    referenceCode: varchar("reference_code", { length: 255 }).notNull().unique(),
    paidAt: datetime("paid_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    /** pending (borrower-reported, not yet confirmed), completed, reversed, rejected */
    status: varchar("status", { length: 255 }).notNull().default("completed"),
    notes: text("notes"),
    recordedById: int("recorded_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    confirmedById: int("confirmed_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    reversedById: int("reversed_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    reversedAt: datetime("reversed_at", { mode: "date", fsp: 3 }),
    reversalReason: text("reversal_reason"),
    createdAt: datetime("created_at", { mode: "date", fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (t) => [index("payments_loan_idx").on(t.loanId)],
);

export type PaymentRecord = typeof paymentsTable.$inferSelect;
export type InsertPayment = typeof paymentsTable.$inferInsert;
