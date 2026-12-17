import {
  pgTable,
  serial,
  text,
  integer,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { customersTable } from "./customers";
import { loansTable } from "./loans";
import { usersTable } from "./users";

export const paymentsTable = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    loanId: integer("loan_id")
      .notNull()
      .references(() => loansTable.id, { onDelete: "restrict" }),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customersTable.id, { onDelete: "restrict" }),
    /** Whole Kenyan shillings. */
    amount: integer("amount").notNull(),
    paymentMethod: text("payment_method").notNull().default("mpesa"),
    /** M-Pesa / bank / receipt reference. Unique so nothing is posted twice. */
    referenceCode: text("reference_code").notNull().unique(),
    paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
    /** pending (borrower-reported, not yet confirmed), completed, reversed, rejected */
    status: text("status").notNull().default("completed"),
    notes: text("notes"),
    recordedById: integer("recorded_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    confirmedById: integer("confirmed_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    reversedById: integer("reversed_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reversalReason: text("reversal_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("payments_loan_idx").on(t.loanId)],
);

export type PaymentRecord = typeof paymentsTable.$inferSelect;
export type InsertPayment = typeof paymentsTable.$inferInsert;
