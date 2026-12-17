import { pgTable, serial, text, integer, boolean, timestamp, jsonb, index } from "drizzle-orm/pg-core";
import { customersTable } from "./customers";
import { loansTable } from "./loans";
import { usersTable } from "./users";
import { paymentsTable } from "./payments";

/**
 * M-Pesa (Daraja) connection, one row. Secrets are stored encrypted
 * (AES-256-GCM) and are never sent back to the browser.
 */
export const gatewayConfigTable = pgTable("gateway_config", {
  id: integer("id").primaryKey().default(1),
  /** demo (nothing sent to Safaricom), sandbox or production */
  environment: text("environment").notNull().default("demo"),
  /** paybill or till */
  shortcodeType: text("shortcode_type").notNull().default("paybill"),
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
  c2bRegisteredAt: timestamp("c2b_registered_at", { withTimezone: true }),
  c2bRegisteredUrl: text("c2b_registered_url"),
  c2bRegisterResult: text("c2b_register_result"),
  lastTestAt: timestamp("last_test_at", { withTimezone: true }),
  lastTestResult: text("last_test_result"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One "enter your PIN" prompt sent to a phone. */
export const stkRequestsTable = pgTable(
  "stk_requests",
  {
    id: serial("id").primaryKey(),
    loanId: integer("loan_id").notNull().references(() => loansTable.id, { onDelete: "restrict" }),
    customerId: integer("customer_id").notNull().references(() => customersTable.id, { onDelete: "restrict" }),
    requestedById: integer("requested_by_id").references(() => usersTable.id, { onDelete: "set null" }),
    /** borrower or staff */
    channel: text("channel").notNull(),
    phone: text("phone").notNull(),
    amount: integer("amount").notNull(),
    environment: text("environment").notNull(),
    merchantRequestId: text("merchant_request_id"),
    checkoutRequestId: text("checkout_request_id").unique(),
    /** pending, paid, failed, cancelled, expired */
    status: text("status").notNull().default("pending"),
    resultCode: integer("result_code"),
    resultDesc: text("result_desc"),
    receipt: text("receipt"),
    paymentId: integer("payment_id").references(() => paymentsTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [index("stk_loan_idx").on(t.loanId)],
);

/** Money Safaricom told us about (paybill/till confirmations and STK results that could not be posted). */
export const gatewayReceiptsTable = pgTable("gateway_receipts", {
  id: serial("id").primaryKey(),
  /** M-Pesa transaction code; unique so a repeated callback is ignored. */
  transId: text("trans_id").notNull().unique(),
  source: text("source").notNull(),
  amount: integer("amount").notNull(),
  accountReference: text("account_reference"),
  phone: text("phone"),
  payerName: text("payer_name"),
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
  /** posted, unmatched, resolved, dismissed */
  status: text("status").notNull(),
  reason: text("reason"),
  loanId: integer("loan_id").references(() => loansTable.id, { onDelete: "set null" }),
  paymentId: integer("payment_id").references(() => paymentsTable.id, { onDelete: "set null" }),
  resolvedById: integer("resolved_by_id").references(() => usersTable.id, { onDelete: "set null" }),
  resolvedNote: text("resolved_note"),
  raw: jsonb("raw"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type GatewayConfigRecord = typeof gatewayConfigTable.$inferSelect;
export type StkRequestRecord = typeof stkRequestsTable.$inferSelect;
export type GatewayReceiptRecord = typeof gatewayReceiptsTable.$inferSelect;
