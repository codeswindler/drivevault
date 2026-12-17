/**
 * M-Pesa payments through Daraja: settings, STK push ("enter your PIN"
 * prompts) and the callbacks Safaricom sends back. Every callback is safe to
 * receive more than once: a payment is posted at most once per M-Pesa code.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import {
  db,
  customersTable,
  gatewayConfigTable,
  gatewayReceiptsTable,
  loansTable,
  paymentsTable,
  stkRequestsTable,
  usersTable,
  type GatewayConfigRecord,
  type GatewayReceiptRecord,
  type StkRequestRecord,
} from "@workspace/db";
import type { AuthUser } from "./auth";
import { audit } from "./audit";
import { stkPush, stkQuery, registerC2BUrls, urlProblem, type DarajaCreds } from "./daraja";
import { HttpError, badRequest, conflict, notFound } from "./http";
import { recordPayment } from "./loan-actions";
import { nairobiDate } from "./loan-engine";
import { logger } from "./logger";
import { decryptSecret } from "./secrets";
import { getSettings } from "./settings";
import { normalizePhone, trimTrailingSlashes } from "./validate";

const kes = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;
const PAYABLE = ["active", "overdue", "written_off"];

/* ------------------------------------------------------------ config */

export async function getGatewayConfig(): Promise<GatewayConfigRecord> {
  const [row] = await db.select().from(gatewayConfigTable).where(eq(gatewayConfigTable.id, 1));
  if (row) return row;
  const settings = await getSettings();
  await db
    .insert(gatewayConfigTable)
    .values({ id: 1, callbackToken: randomBytes(18).toString("base64url"), shortcode: settings.paybillNumber })
    .onConflictDoNothing();
  const [again] = await db.select().from(gatewayConfigTable).where(eq(gatewayConfigTable.id, 1));
  return again;
}

export function callbackUrls(cfg: GatewayConfigRecord) {
  const base = trimTrailingSlashes(cfg.publicBaseUrl ?? "");
  // Deliberately no "mpesa" (or other words Safaricom blocks) anywhere in the path.
  const root = `${base}/api/hooks/pay/${cfg.callbackToken}`;
  return { stk: `${root}/stk`, confirmation: `${root}/confirm`, validation: `${root}/validate` };
}

export function credsOf(cfg: GatewayConfigRecord): DarajaCreds | null {
  if (cfg.environment !== "sandbox" && cfg.environment !== "production") return null;
  const consumerKey = decryptSecret(cfg.consumerKeyEnc);
  const consumerSecret = decryptSecret(cfg.consumerSecretEnc);
  const passkey = decryptSecret(cfg.passkeyEnc);
  if (!consumerKey || !consumerSecret || !passkey || !cfg.shortcode) return null;
  return {
    environment: cfg.environment,
    consumerKey,
    consumerSecret,
    passkey,
    shortcode: cfg.shortcode,
    shortcodeType: cfg.shortcodeType === "till" ? "till" : "paybill",
    tillNumber: cfg.tillNumber,
  };
}

/** What still stops M-Pesa prompts from working, in plain words. */
export function gatewayProblems(cfg: GatewayConfigRecord): string[] {
  if (cfg.environment === "demo") return [];
  const out: string[] = [];
  if (!cfg.shortcode) out.push(cfg.shortcodeType === "till" ? "Enter the store number" : "Enter the paybill number");
  if (cfg.shortcodeType === "till" && !cfg.tillNumber) out.push("Enter the till number");
  if (!cfg.consumerKeyEnc || !cfg.consumerSecretEnc) out.push("Enter the consumer key and secret from your Daraja app");
  if (!cfg.passkeyEnc) out.push("Enter the Lipa na M-Pesa passkey");
  if (!cfg.publicBaseUrl) out.push("Enter the public address of this system, so Safaricom can send results back");
  else {
    const p = urlProblem(callbackUrls(cfg).stk, cfg.environment === "production");
    if (p) out.push(p);
  }
  if (cfg.consumerKeyEnc && !credsOf(cfg)) out.push("Saved credentials can't be read. Enter them again (the server's SECRETS_KEY changed)");
  return out;
}

export function stkAvailable(cfg: GatewayConfigRecord) {
  return cfg.stkEnabled && gatewayProblems(cfg).length === 0;
}

export function formatGateway(cfg: GatewayConfigRecord) {
  const problems = gatewayProblems(cfg);
  return {
    environment: cfg.environment as "demo" | "sandbox" | "production",
    shortcodeType: cfg.shortcodeType as "paybill" | "till",
    shortcode: cfg.shortcode,
    tillNumber: cfg.tillNumber,
    publicBaseUrl: cfg.publicBaseUrl,
    stkEnabled: cfg.stkEnabled,
    hasConsumerKey: !!cfg.consumerKeyEnc,
    hasConsumerSecret: !!cfg.consumerSecretEnc,
    hasPasskey: !!cfg.passkeyEnc,
    consumerKeyHint: cfg.consumerKeyHint,
    callbackUrls: cfg.publicBaseUrl ? callbackUrls(cfg) : null,
    ready: problems.length === 0,
    stkAvailable: stkAvailable(cfg),
    problems,
    c2bRegisteredAt: cfg.c2bRegisteredAt ? cfg.c2bRegisteredAt.toISOString() : null,
    c2bRegisteredUrl: cfg.c2bRegisteredUrl,
    c2bRegisterResult: cfg.c2bRegisterResult,
    c2bNeedsRegistering: cfg.environment !== "demo" && (!cfg.c2bRegisteredAt || cfg.c2bRegisteredUrl !== (cfg.publicBaseUrl ? callbackUrls(cfg).confirmation : null)),
    lastTestAt: cfg.lastTestAt ? cfg.lastTestAt.toISOString() : null,
    lastTestResult: cfg.lastTestResult,
  };
}

export function tokenMatches(cfg: GatewayConfigRecord, token: string) {
  const a = Buffer.from(cfg.callbackToken);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/* ------------------------------------------------------------ STK push */

/** 2547XXXXXXXX, the format Safaricom wants. */
export function msisdn(raw: string): string {
  return normalizePhone(raw).replace(/\D/g, "");
}
const maskPhone = (p: string) => `${p.slice(0, 6)}***${p.slice(-3)}`;

export function formatStk(r: StkRequestRecord, loanNumber?: string) {
  return {
    id: r.id,
    loanId: r.loanId,
    loanNumber: loanNumber ?? null,
    amount: r.amount,
    phone: maskPhone(r.phone),
    status: r.status as "pending" | "paid" | "failed" | "cancelled" | "expired",
    message: stkMessage(r),
    receipt: r.receipt,
    demo: r.environment === "demo",
    createdAt: r.createdAt.toISOString(),
    completedAt: r.completedAt ? r.completedAt.toISOString() : null,
  };
}

function stkMessage(r: StkRequestRecord): string {
  switch (r.status) {
    case "pending":
    case "processing":
      return "Check your phone and enter your M-Pesa PIN to approve.";
    case "paid":
      return `Paid. M-Pesa code ${r.receipt}.`;
    case "cancelled":
      return "You cancelled the prompt. Nothing was paid.";
    case "expired":
      return "The prompt timed out before a PIN was entered. Nothing was paid.";
    default:
      return r.resultDesc ? `Not paid: ${r.resultDesc}` : "Not paid.";
  }
}

const DEMO_DELAY = () => Number(process.env.DEMO_STK_DELAY_MS ?? 6000);

export async function startStk(input: { loanId: number; amount: number; phone: string; channel: "borrower" | "staff"; requestedBy: AuthUser }) {
  const cfg = await getGatewayConfig();
  if (!cfg.stkEnabled) throw badRequest("M-Pesa prompts are switched off. Pay through the paybill instead.");
  const problems = gatewayProblems(cfg);
  if (problems.length) throw badRequest(`M-Pesa prompts aren't set up yet: ${problems[0]}`);
  const [loan] = await db.select().from(loansTable).where(eq(loansTable.id, input.loanId));
  if (!loan) throw notFound("Loan");
  if (!PAYABLE.includes(loan.status)) throw badRequest(`${loan.loanNumber} can't take payments right now`);
  if (!Number.isInteger(input.amount) || input.amount < 1) throw badRequest("Enter a whole number of shillings, at least KES 1");
  if (input.amount > 250_000) throw badRequest("M-Pesa allows at most KES 250,000 per transaction. Pay the rest in a second payment.");
  if (input.amount > loan.remainingBalance) throw badRequest(`That is more than the ${kes(loan.remainingBalance)} left on ${loan.loanNumber}`);
  const phone = msisdn(input.phone);

  const recent = await db
    .select()
    .from(stkRequestsTable)
    .where(and(eq(stkRequestsTable.loanId, loan.id), inArray(stkRequestsTable.status, ["pending", "processing"]), gt(stkRequestsTable.createdAt, new Date(Date.now() - 90_000))));
  if (recent.length) throw conflict("A prompt was sent less than a minute and a half ago. Check the phone, or wait a moment and try again.");

  const [row] = await db
    .insert(stkRequestsTable)
    .values({ loanId: loan.id, customerId: loan.customerId, requestedById: input.requestedBy.id, channel: input.channel, phone, amount: input.amount, environment: cfg.environment })
    .returning();
  const who = input.channel === "borrower" ? input.requestedBy.fullName : `${input.requestedBy.fullName} (staff)`;
  await audit(input.requestedBy, {
    action: "stk_requested",
    entityType: "loan",
    entityId: loan.id,
    summary: `${who} sent an M-Pesa prompt for ${kes(input.amount)} on ${loan.loanNumber} to ${maskPhone(phone)}${cfg.environment === "demo" ? " (demo)" : ""}`,
    amount: input.amount,
  });

  if (cfg.environment === "demo") {
    const checkout = `ws_DEMO_${randomBytes(8).toString("hex")}`;
    const [updated] = await db.update(stkRequestsTable).set({ checkoutRequestId: checkout, merchantRequestId: `DEMO-${row.id}` }).where(eq(stkRequestsTable.id, row.id)).returning();
    // Pretend the customer typed their PIN a few seconds later.
    setTimeout(() => {
      handleStkCallback(demoSuccess(checkout, input.amount, phone)).catch((e) => logger.error({ err: e }, "demo STK callback failed"));
    }, DEMO_DELAY()).unref?.();
    return { request: updated, loanNumber: loan.loanNumber };
  }

  try {
    const r = await stkPush(credsOf(cfg)!, {
      phone,
      amount: input.amount,
      accountReference: loan.loanNumber,
      description: "Loan repay",
      callbackUrl: callbackUrls(cfg).stk,
    });
    const [updated] = await db
      .update(stkRequestsTable)
      .set({ checkoutRequestId: r.CheckoutRequestID, merchantRequestId: r.MerchantRequestID })
      .where(eq(stkRequestsTable.id, row.id))
      .returning();
    return { request: updated, loanNumber: loan.loanNumber };
  } catch (e) {
    await db.update(stkRequestsTable).set({ status: "failed", resultDesc: (e as Error).message, completedAt: new Date() }).where(eq(stkRequestsTable.id, row.id));
    throw e;
  }
}

function demoSuccess(checkout: string, amount: number, phone: string) {
  const code = `T${randomBytes(6).toString("hex").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 9)}`.padEnd(10, "X");
  return {
    Body: {
      stkCallback: {
        MerchantRequestID: "DEMO",
        CheckoutRequestID: checkout,
        ResultCode: 0,
        ResultDesc: "The service request is processed successfully.",
        CallbackMetadata: {
          Item: [
            { Name: "Amount", Value: amount },
            { Name: "MpesaReceiptNumber", Value: code },
            { Name: "TransactionDate", Value: Number(new Date().toISOString().replace(/\D/g, "").slice(0, 14)) },
            { Name: "PhoneNumber", Value: Number(phone) },
          ],
        },
      },
    },
  };
}

/** Safaricom's answer to a prompt. Safe to receive twice. */
export async function handleStkCallback(body: any) {
  const cb = body?.Body?.stkCallback;
  if (!cb?.CheckoutRequestID) return { handled: false, reason: "not an STK callback" };
  // Claim the request; a second copy of the callback finds nothing to claim.
  const [row] = await db
    .update(stkRequestsTable)
    .set({ status: "processing" })
    .where(and(eq(stkRequestsTable.checkoutRequestId, String(cb.CheckoutRequestID)), eq(stkRequestsTable.status, "pending")))
    .returning();
  if (!row) return { handled: false, reason: "unknown or already settled" };

  const code = Number(cb.ResultCode);
  if (code !== 0) {
    const status = code === 1032 ? "cancelled" : code === 1037 ? "expired" : "failed";
    await db
      .update(stkRequestsTable)
      .set({ status, resultCode: code, resultDesc: String(cb.ResultDesc ?? "").slice(0, 200), completedAt: new Date() })
      .where(eq(stkRequestsTable.id, row.id));
    return { handled: true, status };
  }

  const items: Array<{ Name: string; Value?: unknown }> = cb.CallbackMetadata?.Item ?? [];
  const get = (n: string) => items.find((i) => i.Name === n)?.Value;
  const receipt = String(get("MpesaReceiptNumber") ?? "").toUpperCase();
  const amount = Math.round(Number(get("Amount") ?? row.amount));
  const [loan] = await db.select().from(loansTable).where(eq(loansTable.id, row.loanId));
  const posted = await postIncoming({
    transId: receipt,
    source: "stk",
    amount,
    loan,
    accountReference: loan?.loanNumber ?? null,
    phone: String(get("PhoneNumber") ?? row.phone),
    payerName: null,
    recordedById: row.requestedById,
    raw: body,
  });
  await db
    .update(stkRequestsTable)
    .set({ status: "paid", resultCode: 0, resultDesc: posted.posted ? "Paid" : `Paid, but needs staff: ${posted.reason}`, receipt, paymentId: posted.paymentId ?? null, completedAt: new Date() })
    .where(eq(stkRequestsTable.id, row.id));
  return { handled: true, status: "paid" };
}

/** When a callback never arrives, ask Safaricom directly. */
export async function refreshStk(row: StkRequestRecord): Promise<StkRequestRecord> {
  if (row.status !== "pending" || row.environment === "demo" || !row.checkoutRequestId) return row;
  const age = Date.now() - row.createdAt.getTime();
  if (age < 40_000) return row;
  const cfg = await getGatewayConfig();
  const creds = credsOf(cfg);
  if (!creds) return row;
  try {
    const q = await stkQuery(creds, row.checkoutRequestId);
    // 1037 (phone unreachable) can still turn into a payment; keep waiting for the callback, as M-Verify does.
    if (q.ResultCode !== undefined && q.ResultCode !== "0" && q.ResultCode !== "1037") {
      await handleStkCallback({ Body: { stkCallback: { CheckoutRequestID: row.checkoutRequestId, ResultCode: Number(q.ResultCode), ResultDesc: q.ResultDesc } } });
    }
  } catch (e) {
    // Still being processed, or Safaricom unreachable: keep waiting for the callback.
    if (age > 5 * 60_000) logger.warn({ err: e, stk: row.id }, "STK query failed");
  }
  // No answer after five minutes: Safaricom has given up on the prompt.
  if (age > 5 * 60_000) {
    await db
      .update(stkRequestsTable)
      .set({ status: "expired", resultDesc: "No answer from the phone", completedAt: new Date() })
      .where(and(eq(stkRequestsTable.id, row.id), eq(stkRequestsTable.status, "pending")));
  }
  const [fresh] = await db.select().from(stkRequestsTable).where(eq(stkRequestsTable.id, row.id));
  return fresh;
}

/* ------------------------------------------------------------ paybill / till callbacks (C2B) */

/** Turn what a payer typed as the account into a loan. Accepts "ln 2026 0129", "LN20260129"... */
export async function findLoanByAccount(raw: string | null | undefined) {
  const ref = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!ref) return null;
  const m = ref.match(/^LN(\d{4})(\d{3,})$/);
  if (!m) return null;
  const number = `LN-${m[1]}-${m[2]}`;
  const [loan] = await db.select().from(loansTable).where(eq(loansTable.loanNumber, number));
  return loan ?? null;
}

export async function handleC2BValidation(body: any) {
  const loan = await findLoanByAccount(body?.BillRefNumber);
  if (!loan || !PAYABLE.includes(loan.status)) return { ResultCode: "C2B00012", ResultDesc: "Rejected" };
  const amount = Math.round(Number(body?.TransAmount ?? 0));
  if (amount < 1 || amount > loan.remainingBalance) return { ResultCode: "C2B00013", ResultDesc: "Rejected" };
  return { ResultCode: 0, ResultDesc: "Accepted" };
}

const parseTransTime = (t: unknown) => {
  const s = String(t ?? "");
  if (!/^\d{14}$/.test(s)) return new Date();
  // Daraja times are Nairobi time.
  const d = new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}+03:00`);
  return Number.isNaN(d.getTime()) || d.getTime() > Date.now() ? new Date() : d;
};

export async function handleC2BConfirmation(body: any) {
  const transId = String(body?.TransID ?? "").toUpperCase();
  if (!transId) return { handled: false };
  const loan = await findLoanByAccount(body?.BillRefNumber);
  const name = [body?.FirstName, body?.MiddleName, body?.LastName].filter(Boolean).join(" ").trim() || null;
  await postIncoming({
    transId,
    source: "c2b",
    amount: Math.round(Number(body?.TransAmount ?? 0)),
    loan,
    accountReference: body?.BillRefNumber ? String(body.BillRefNumber).slice(0, 40) : null,
    phone: body?.MSISDN ? String(body.MSISDN) : null,
    payerName: name,
    paidAt: parseTransTime(body?.TransTime),
    recordedById: null,
    raw: body,
  });
  return { handled: true };
}

/**
 * Post money Safaricom confirmed. If it can't go straight onto a loan (wrong
 * account, more than the balance, loan closed) it waits for staff instead of
 * being lost. Never posts the same M-Pesa code twice.
 */
async function postIncoming(p: {
  transId: string;
  source: "stk" | "c2b";
  amount: number;
  loan: typeof loansTable.$inferSelect | null | undefined;
  accountReference: string | null;
  phone: string | null;
  payerName: string | null;
  paidAt?: Date;
  recordedById: number | null;
  raw: unknown;
}): Promise<{ posted: boolean; paymentId?: number; reason?: string }> {
  const [seen] = await db.select().from(gatewayReceiptsTable).where(eq(gatewayReceiptsTable.transId, p.transId));
  if (seen) return { posted: seen.status === "posted", paymentId: seen.paymentId ?? undefined, reason: seen.reason ?? undefined };
  const [already] = await db.select().from(paymentsTable).where(eq(paymentsTable.referenceCode, p.transId));
  if (already) return { posted: true, paymentId: already.id };

  const label = p.source === "stk" ? "M-Pesa prompt" : "M-Pesa paybill";
  const base = {
    transId: p.transId,
    source: p.source,
    amount: p.amount,
    accountReference: p.accountReference,
    phone: p.phone ? maskPhone(p.phone) : null,
    payerName: p.payerName,
    paidAt: p.paidAt ?? new Date(),
    raw: p.raw as object,
  };

  let reason: string | null = null;
  if (!/^[A-Z0-9]{10}$/.test(p.transId)) reason = `M-Pesa code ${p.transId} doesn't look right`;
  else if (!p.loan) reason = `Account "${p.accountReference ?? ""}" doesn't match any loan number`;
  if (!reason && p.loan) {
    try {
      const { payment } = await recordPayment(
        { loanId: p.loan.id, amount: p.amount, method: "mpesa", referenceCode: p.transId, paidOn: nairobiDate(), notes: p.payerName ? `Paid by ${p.payerName}` : null, status: "completed" },
        null,
        { actorLabel: "M-Pesa", recordedById: p.recordedById, note: `via ${label}` },
      );
      const inserted = await db.insert(gatewayReceiptsTable).values({ ...base, status: "posted", loanId: p.loan.id, paymentId: payment.id }).onConflictDoNothing().returning();
      if (!inserted.length) logger.warn({ transId: p.transId }, "receipt already stored");
      return { posted: true, paymentId: payment.id };
    } catch (e) {
      if (e instanceof HttpError && e.status === 409) return { posted: true };
      reason = e instanceof HttpError ? e.message : "Could not post automatically";
    }
  }
  const [parked] = await db
    .insert(gatewayReceiptsTable)
    .values({ ...base, status: "unmatched", reason, loanId: p.loan?.id ?? null })
    .onConflictDoNothing()
    .returning();
  if (parked) {
    await audit(null, {
      action: "mpesa_unmatched",
      entityType: "payment",
      entityId: null,
      summary: `${label} ${p.transId} for ${kes(p.amount)} needs staff: ${reason}`,
      amount: p.amount,
      actorLabel: "M-Pesa",
      details: { receiptId: parked.id },
    });
  }
  return { posted: false, reason: reason ?? undefined };
}

/* ------------------------------------------------------------ staff: receipts that need a person */

export async function listReceipts(status: "unmatched" | "all") {
  const rows = await db
    .select({ r: gatewayReceiptsTable, loanNumber: loansTable.loanNumber, resolvedBy: usersTable.fullName })
    .from(gatewayReceiptsTable)
    .leftJoin(loansTable, eq(gatewayReceiptsTable.loanId, loansTable.id))
    .leftJoin(usersTable, eq(gatewayReceiptsTable.resolvedById, usersTable.id))
    .where(status === "unmatched" ? eq(gatewayReceiptsTable.status, "unmatched") : undefined)
    .orderBy(desc(gatewayReceiptsTable.createdAt))
    .limit(200);
  return rows.map(({ r, loanNumber, resolvedBy }) => formatReceipt(r, loanNumber, resolvedBy));
}

export function formatReceipt(r: GatewayReceiptRecord, loanNumber?: string | null, resolvedBy?: string | null) {
  return {
    id: r.id,
    transId: r.transId,
    source: r.source as "stk" | "c2b",
    amount: r.amount,
    accountReference: r.accountReference,
    phone: r.phone,
    payerName: r.payerName,
    paidAt: r.paidAt.toISOString(),
    status: r.status as "posted" | "unmatched" | "resolved" | "dismissed",
    reason: r.reason,
    loanId: r.loanId,
    loanNumber: loanNumber ?? null,
    paymentId: r.paymentId,
    resolvedByName: resolvedBy ?? null,
    resolvedNote: r.resolvedNote,
  };
}

export async function assignReceipt(id: number, loanId: number, me: AuthUser) {
  const [r] = await db.select().from(gatewayReceiptsTable).where(eq(gatewayReceiptsTable.id, id));
  if (!r) throw notFound("M-Pesa payment");
  if (r.status !== "unmatched") throw badRequest("This payment has already been dealt with");
  const { payment, loan } = await recordPayment(
    { loanId, amount: r.amount, method: "mpesa", referenceCode: r.transId, paidOn: nairobiDate(r.paidAt), notes: `Matched by hand from account "${r.accountReference ?? ""}"`, status: "completed" },
    me,
  );
  const [updated] = await db
    .update(gatewayReceiptsTable)
    .set({ status: "resolved", loanId, paymentId: payment.id, resolvedById: me.id, resolvedNote: `Posted to ${loan.loanNumber}` })
    .where(and(eq(gatewayReceiptsTable.id, id), eq(gatewayReceiptsTable.status, "unmatched")))
    .returning();
  return updated;
}

export async function dismissReceipt(id: number, note: string, me: AuthUser) {
  const [r] = await db.select().from(gatewayReceiptsTable).where(eq(gatewayReceiptsTable.id, id));
  if (!r) throw notFound("M-Pesa payment");
  if (r.status !== "unmatched") throw badRequest("This payment has already been dealt with");
  const clean = note.trim();
  if (clean.length < 3) throw badRequest("Say what happened to this money, e.g. refunded to the sender");
  const [updated] = await db
    .update(gatewayReceiptsTable)
    .set({ status: "dismissed", resolvedById: me.id, resolvedNote: clean.slice(0, 300) })
    .where(eq(gatewayReceiptsTable.id, id))
    .returning();
  await audit(me, { action: "mpesa_dismissed", entityType: "payment", entityId: null, summary: `Set aside M-Pesa ${r.transId} (${kes(r.amount)}): ${clean}`, amount: r.amount });
  return updated;
}

/* ------------------------------------------------------------ borrower view */

export async function payOptions(customerId: number) {
  const cfg = await getGatewayConfig();
  const [customer] = await db.select().from(customersTable).where(eq(customersTable.id, customerId));
  const loans = await db.select().from(loansTable).where(and(eq(loansTable.customerId, customerId), inArray(loansTable.status, PAYABLE)));
  const { positionFor, scheduleRows } = await import("./loan-service");
  const settings = await getSettings();
  const out = [];
  for (const l of loans) {
    const payments = await db.select().from(paymentsTable).where(eq(paymentsTable.loanId, l.id));
    const pos = positionFor(l, payments, nairobiDate(), settings.graceDays);
    const next = scheduleRows(l, pos).find((r) => r.status !== "paid");
    out.push({
      loanId: l.id,
      loanNumber: l.loanNumber,
      balance: l.remainingBalance,
      dueNow: Math.min(pos?.amountDueNow ?? 0, l.remainingBalance),
      nextAmount: next ? Math.min(next.outstanding, l.remainingBalance) : null,
      nextDate: next ? next.dueDate : null,
      overdue: l.status === "overdue",
    });
  }
  const recent = await db
    .select({ r: stkRequestsTable, loanNumber: loansTable.loanNumber })
    .from(stkRequestsTable)
    .innerJoin(loansTable, eq(stkRequestsTable.loanId, loansTable.id))
    .where(eq(stkRequestsTable.customerId, customerId))
    .orderBy(desc(stkRequestsTable.createdAt))
    .limit(5);
  return {
    available: stkAvailable(cfg),
    demo: cfg.environment === "demo",
    phone: customer?.phone ?? null,
    paybillNumber: cfg.shortcodeType === "till" ? (cfg.tillNumber ?? settings.paybillNumber) : (cfg.shortcode ?? settings.paybillNumber),
    loans: out,
    recent: recent.map(({ r, loanNumber }) => formatStk(r, loanNumber)),
  };
}

export async function stkForView(id: number, customerId?: number) {
  const [row] = await db.select().from(stkRequestsTable).where(eq(stkRequestsTable.id, id));
  if (!row || (customerId !== undefined && row.customerId !== customerId)) throw notFound("Payment prompt");
  const fresh = await refreshStk(row);
  const [loan] = await db.select({ n: loansTable.loanNumber }).from(loansTable).where(eq(loansTable.id, fresh.loanId));
  return { ...formatStk(fresh, loan?.n), checkoutRequestId: customerId === undefined ? fresh.checkoutRequestId : null };
}

export async function unmatchedCount() {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(gatewayReceiptsTable).where(eq(gatewayReceiptsTable.status, "unmatched"));
  return n;
}

export { registerC2BUrls, urlProblem };
