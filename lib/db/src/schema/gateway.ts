import { sql } from "drizzle-orm";
import { mysqlTable, int, varchar, text, boolean, datetime, json, index } from "drizzle-orm/mysql-core";
import { customersTable } from "./customers";
import { loansTable } from "./loans";
import { usersTable } from "./users";
import { paymentsTable } from "./payments";

/**
 * M-Pesa (Daraja) connection, one row. Secrets are stored encrypted
 * (AES-256-GCM) and are never sent back to the browser.
 */
export const gatewayConfigTable = mysqlTable("gateway_config", {
  id: int("id").primaryKey().default(1),
  /** demo (nothing sent to Safaricom), sandbox or production */
  environment: varchar("environment", { length: 255 }).notNull().default("demo"),
  /** paybill or till */
  shortcodeType: varchar("shortcode_type", { length: 255 }).notNull().default("paybill"),
  /** Paybill number, or the store number for a till. */
  shortcode: text("shortcode"),
  /** Till number customers pay to (tills only). */
  tillNumber: text("till_number"),
  consumerKeyEnc: text("consumer_key_enc"),
  consumerSecretEnc: text("consumer_secret_enc"),
  passkeyEnc: text("passkey_enc"),
  /** Last 4 characters of the consumer key, to recognise which app is saved. */
  consumerKeyHint: text("consumer_key_hint"),
  /** Public https address of this system that Safaricom can reach. */
  publicBaseUrl: text("public_base_url"),
  /** Secret part of every callback path, so only Safaricom (who knows the URL) can post. */
  callbackToken: text("callback_token").notNull(),
  stkEnabled: boolean("stk_enabled").notNull().default(true),
  c2bRegisteredAt: datetime("c2b_registered_at", { mode: "date", fsp: 3 }),
  c2bRegisteredUrl: text("c2b_registered_url"),
  c2bRegisterResult: text("c2b_register_result"),
  lastTestAt: datetime("last_test_at", { mode: "date", fsp: 3 }),
  lastTestResult: text("last_test_result"),
  updatedAt: datetime("updated_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
});

/** One "enter your PIN" prompt sent to a phone. */
export const stkRequestsTable = mysqlTable(
  "stk_requests",
  {
    id: int("id").autoincrement().primaryKey(),
    loanId: int("loan_id").notNull().references(() => loansTable.id, { onDelete: "restrict" }),
    customerId: int("customer_id").notNull().references(() => customersTable.id, { onDelete: "restrict" }),
    requestedById: int("requested_by_id").references(() => usersTable.id, { onDelete: "set null" }),
    /** borrower or staff */
    channel: text("channel").notNull(),
    phone: text("phone").notNull(),
    amount: int("amount").notNull(),
    environment: text("environment").notNull(),
    merchantRequestId: text("merchant_request_id"),
    checkoutRequestId: varchar("checkout_request_id", { length: 255 }).unique(),
    /** pending, paid, failed, cancelled, expired */
    status: varchar("status", { length: 255 }).notNull().default("pending"),
    resultCode: int("result_code"),
    resultDesc: text("result_desc"),
    receipt: text("receipt"),
    paymentId: int("payment_id").references(() => paymentsTable.id, { onDelete: "set null" }),
    createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
    completedAt: datetime("completed_at", { mode: "date", fsp: 3 }),
  },
  (t) => [index("stk_loan_idx").on(t.loanId)],
);

/** Money Safaricom told us about (paybill/till confirmations and STK results that could not be posted). */
export const gatewayReceiptsTable = mysqlTable("gateway_receipts", {
  id: int("id").autoincrement().primaryKey(),
  /** M-Pesa transaction code; unique so a repeated callback is ignored. */
  transId: varchar("trans_id", { length: 255 }).notNull().unique(),
  source: text("source").notNull(),
  amount: int("amount").notNull(),
  accountReference: text("account_reference"),
  phone: text("phone"),
  payerName: text("payer_name"),
  paidAt: datetime("paid_at", { mode: "date", fsp: 3 }).notNull(),
  /** posted, unmatched, resolved, dismissed */
  status: text("status").notNull(),
  reason: text("reason"),
  loanId: int("loan_id").references(() => loansTable.id, { onDelete: "set null" }),
  paymentId: int("payment_id").references(() => paymentsTable.id, { onDelete: "set null" }),
  resolvedById: int("resolved_by_id").references(() => usersTable.id, { onDelete: "set null" }),
  resolvedNote: text("resolved_note"),
  raw: json("raw"),
  createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
});

export type GatewayConfigRecord = typeof gatewayConfigTable.$inferSelect;
export type StkRequestRecord = typeof stkRequestsTable.$inferSelect;
export type GatewayReceiptRecord = typeof gatewayReceiptsTable.$inferSelect;
