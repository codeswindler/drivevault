import { and, eq, inArray, ne, sql } from "drizzle-orm";
import {
  db,
  customersTable,
  loansTable,
  paymentsTable,
  vehiclesTable,
  type CustomerRecord,
  type LoanRecord,
  type SettingsRecord,
  type VehicleRecord,
} from "@workspace/db";
import { can, demand, type AuthUser } from "./auth";
import { audit } from "./audit";
import { enqueueEvent } from "./events";
import { HttpError, badRequest, conflict, forbidden, notFound } from "./http";
import { addMonths, buildSchedule, daysBetween, isIsoDate, ltvPercent, nairobiDate } from "./loan-engine";
import { LOCKING_STATUSES, isOpen, nextLoanNumber, refreshLoan, type Exec, type Tx } from "./loan-service";
import { getSettings } from "./settings";
import { cleanText } from "./validate";

const kes = (n: number) => `KES ${Math.round(n).toLocaleString("en-KE")}`;
export const isApprover = (u: AuthUser) => can(u, "loans.approve");

/* ------------------------------------------------------------ applications */

export interface ApplicationInput {
  customerId: number;
  vehicleId: number;
  principalAmount: number;
  interestRateMonthly: number;
  termMonths: number;
  purpose?: string | null;
  notes?: string | null;
}

export function checkTerms(input: ApplicationInput, s: SettingsRecord, valuation: number) {
  if (!Number.isInteger(input.principalAmount)) throw badRequest("Loan amount must be whole shillings");
  if (input.principalAmount < s.minPrincipal) throw badRequest(`Minimum loan is ${kes(s.minPrincipal)}`);
  if (input.principalAmount > s.maxPrincipal) throw badRequest(`Maximum loan is ${kes(s.maxPrincipal)}`);
  if (input.termMonths < s.minTermMonths || input.termMonths > s.maxTermMonths) {
    throw badRequest(`Term must be between ${s.minTermMonths} and ${s.maxTermMonths} months`);
  }
  if (input.interestRateMonthly < s.minInterestRateMonthly || input.interestRateMonthly > s.maxInterestRateMonthly) {
    throw badRequest(`Interest rate must be between ${s.minInterestRateMonthly}% and ${s.maxInterestRateMonthly}% a month`);
  }
  const ltv = ltvPercent(input.principalAmount, valuation);
  if (ltv > s.maxLtvPercent) {
    const max = Math.floor((valuation * s.maxLtvPercent) / 100 / 1000) * 1000;
    throw badRequest(`Loan is ${ltv}% of the vehicle's value; policy allows ${s.maxLtvPercent}%. Maximum for this vehicle is ${kes(max)}.`);
  }
  return ltv;
}

export async function createApplication(input: ApplicationInput, me: AuthUser, channel: "branch" | "portal") {
  const s = await getSettings();
  const [customer] = await db.select().from(customersTable).where(eq(customersTable.id, input.customerId));
  if (!customer) throw notFound("Borrower");
  const [vehicle] = await db.select().from(vehiclesTable).where(eq(vehiclesTable.id, input.vehicleId));
  if (!vehicle) throw notFound("Vehicle");
  if (vehicle.customerId !== customer.id) throw badRequest("That vehicle is registered to a different borrower");
  if (customer.kycStatus === "flagged") throw badRequest(`${customer.fullName} is flagged by compliance; new loans are blocked until KYC is cleared`);

  const ltv = checkTerms(input, s, vehicle.valuationAmount);

  return db.transaction(async (tx) => {
    // Lock the vehicle row so two applications cannot pledge the same logbook at once.
    await tx.execute(sql`select id from vehicles where id = ${vehicle.id} for update`);
    const [busy] = await tx
      .select()
      .from(loansTable)
      .where(and(eq(loansTable.vehicleId, vehicle.id), inArray(loansTable.status, [...LOCKING_STATUSES])));
    if (busy) {
      throw conflict(`${vehicle.registrationNumber} already secures ${busy.loanNumber} (${busy.status === "pending_approval" ? "awaiting a decision" : "open"})`);
    }
    const quote = buildSchedule(input.principalAmount, input.interestRateMonthly, input.termMonths, addMonths(nairobiDate(), 1));
    let created: LoanRecord | undefined;
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      const loanNumber = await nextLoanNumber(tx);
      try {
        [created] = await tx
          .insert(loansTable)
          .values({
            loanNumber,
            customerId: customer.id,
            vehicleId: vehicle.id,
            principalAmount: input.principalAmount,
            interestRateMonthly: input.interestRateMonthly,
            termMonths: input.termMonths,
            monthlyInstallment: quote.monthlyInstallment,
            totalPayable: quote.totalPayable,
            amountPaid: 0,
            remainingBalance: quote.totalPayable,
            principalOutstanding: input.principalAmount,
            ltvRatio: ltv,
            status: "pending_approval",
            purpose: cleanText(input.purpose, 300),
            notes: cleanText(input.notes, 1000),
            createdById: me.id,
            channel,
          })
          .returning();
      } catch (err) {
        if ((err as { code?: string })?.code !== "23505") throw err;
      }
    }
    if (!created) throw new HttpError(503, "Could not allocate a loan number, please retry");
    await audit(
      me,
      {
        action: "loan_applied",
        entityType: "loan",
        entityId: created.id,
        summary: `${channel === "portal" ? "Online application" : "Application"} ${created.loanNumber} for ${customer.fullName}: ${kes(created.principalAmount)} over ${created.termMonths} months at ${created.interestRateMonthly}%/mo`,
        amount: created.principalAmount,
      },
      tx,
    );
    return created;
  });
}

/* ------------------------------------------------------------ approval */

export function approvalBlockers(
  loan: LoanRecord,
  customer: CustomerRecord,
  vehicle: VehicleRecord,
  s: SettingsRecord,
  otherOpenOnVehicle: LoanRecord | undefined,
): string[] {
  if (loan.status !== "pending_approval") return [];
  const out: string[] = [];
  if (customer.kycStatus !== "verified") out.push(`Borrower KYC is ${customer.kycStatus}; it must be verified`);
  if (vehicle.logbookCustodyStatus !== "in_vault" && vehicle.logbookCustodyStatus !== "under_lien") {
    out.push("Original logbook is not yet verified and in the vault");
  }
  if (!vehicle.valuationConfirmed) out.push("Vehicle value is only the borrower's estimate; staff must inspect and confirm the valuation");
  const ltv = ltvPercent(loan.principalAmount, vehicle.valuationAmount);
  if (ltv > s.maxLtvPercent) out.push(`Loan-to-value is ${ltv}%, above the ${s.maxLtvPercent}% policy limit at today's valuation`);
  if (otherOpenOnVehicle) out.push(`${vehicle.registrationNumber} already secures ${otherOpenOnVehicle.loanNumber}`);
  return out;
}

async function loadParts(loanId: number, exec: Exec) {
  const [loan] = await exec.select().from(loansTable).where(eq(loansTable.id, loanId));
  if (!loan) throw notFound("Loan");
  const [customer] = await exec.select().from(customersTable).where(eq(customersTable.id, loan.customerId));
  const [vehicle] = await exec.select().from(vehiclesTable).where(eq(vehiclesTable.id, loan.vehicleId));
  const [other] = await exec
    .select()
    .from(loansTable)
    .where(and(eq(loansTable.vehicleId, loan.vehicleId), ne(loansTable.id, loan.id), inArray(loansTable.status, ["active", "overdue"])));
  return { loan, customer, vehicle, other };
}

export async function getApprovalBlockers(loanId: number) {
  const { loan, customer, vehicle, other } = await loadParts(loanId, db);
  return approvalBlockers(loan, customer, vehicle, await getSettings(), other);
}

export async function approveLoan(loanId: number, me: AuthUser, opts: { disbursedOn?: string; notes?: string }) {
  demand(me, "loans.approve", "You can't approve loans");
  const s = await getSettings();
  const today = nairobiDate();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from loans where id = ${loanId} for update`);
    const { loan, customer, vehicle, other } = await loadParts(loanId, tx);
    if (loan.status !== "pending_approval") throw badRequest(`${loan.loanNumber} is ${loan.status.replace("_", " ")} and cannot be approved`);
    if (loan.createdById === me.id && me.role !== "admin") {
      throw forbidden("Four-eyes rule: a different manager must approve a loan you captured");
    }
    const blockers = approvalBlockers(loan, customer, vehicle, s, other);
    if (blockers.length) throw badRequest(`Cannot approve yet: ${blockers.join("; ")}`);

    const disbursedOn = opts.disbursedOn ?? today;
    if (!isIsoDate(disbursedOn)) throw badRequest("Disbursement date must be YYYY-MM-DD");
    if (disbursedOn > today) throw badRequest("Disbursement date cannot be in the future");
    if (daysBetween(disbursedOn, today) > 31) throw badRequest("Disbursement date cannot be more than a month back");

    const firstDueDate = addMonths(disbursedOn, 1);
    const quote = buildSchedule(loan.principalAmount, loan.interestRateMonthly, loan.termMonths, firstDueDate);
    const note = cleanText(opts.notes, 1000);
    await tx
      .update(loansTable)
      .set({
        status: "active",
        // 09:00 Nairobi on the disbursement date
        disbursedAt: disbursedOn === today ? new Date() : new Date(`${disbursedOn}T06:00:00Z`),
        firstDueDate,
        monthlyInstallment: quote.monthlyInstallment,
        totalPayable: quote.totalPayable,
        remainingBalance: quote.totalPayable,
        principalOutstanding: loan.principalAmount,
        ltvRatio: ltvPercent(loan.principalAmount, vehicle.valuationAmount),
        approvedById: me.id,
        notes: note ? [loan.notes, note].filter(Boolean).join("\n") : loan.notes,
      })
      .where(eq(loansTable.id, loan.id));
    if (vehicle.logbookCustodyStatus === "in_vault") {
      await tx.update(vehiclesTable).set({ logbookCustodyStatus: "under_lien" }).where(eq(vehiclesTable.id, vehicle.id));
    }
    const updated = await refreshLoan(loan.id, tx);
    await enqueueEvent(tx, "loan.approved", loan.id, {
      loanId: loan.id,
      loanNumber: loan.loanNumber,
      customerId: loan.customerId,
      principalAmount: loan.principalAmount,
      currency: "KES",
      termMonths: loan.termMonths,
      firstDueDate,
    });
    await audit(
      me,
      {
        action: "loan_approved",
        entityType: "loan",
        entityId: loan.id,
        summary: `Approved and disbursed ${loan.loanNumber} to ${customer.fullName}: ${kes(loan.principalAmount)}, ${loan.termMonths} × ${kes(quote.monthlyInstallment)} from ${firstDueDate}`,
        amount: loan.principalAmount,
      },
      tx,
    );
    return updated!;
  });
}

export async function declineLoan(loanId: number, me: AuthUser, reason: string) {
  demand(me, "loans.approve", "You can't decline loans");
  return db.transaction(async (tx) => {
    const { loan, customer } = await loadParts(loanId, tx);
    if (loan.status !== "pending_approval") throw badRequest(`${loan.loanNumber} is not awaiting a decision`);
    const [updated] = await tx
      .update(loansTable)
      .set({ status: "declined", decisionReason: reason.trim(), approvedById: me.id, closedAt: new Date(), nextDueDate: null })
      .where(eq(loansTable.id, loan.id))
      .returning();
    await audit(me, { action: "loan_declined", entityType: "loan", entityId: loan.id, summary: `Declined ${loan.loanNumber} for ${customer.fullName}: ${reason.trim()}`, amount: loan.principalAmount }, tx);
    return updated;
  });
}

export async function writeOffLoan(loanId: number, me: AuthUser, reason: string) {
  demand(me, "loans.write_off", "You can't write off loans");
  return db.transaction(async (tx) => {
    const { loan, customer } = await loadParts(loanId, tx);
    if (!isOpen(loan.status)) throw badRequest(`Only open loans can be written off; ${loan.loanNumber} is ${loan.status.replace("_", " ")}`);
    const [updated] = await tx
      .update(loansTable)
      .set({ status: "written_off", decisionReason: reason.trim(), closedAt: new Date() })
      .where(eq(loansTable.id, loan.id))
      .returning();
    await audit(me, { action: "loan_written_off", entityType: "loan", entityId: loan.id, summary: `Wrote off ${loan.loanNumber} (${customer.fullName}), balance ${kes(loan.remainingBalance)}: ${reason.trim()}`, amount: loan.remainingBalance }, tx);
    return updated;
  });
}

/* ------------------------------------------------------------ payments */

export interface PaymentRequest {
  loanId: number;
  amount: number;
  method: "mpesa" | "bank_transfer" | "card" | "cash";
  referenceCode?: string | null;
  paidOn?: string | null;
  notes?: string | null;
  status: "completed" | "pending";
}

function normalizeReference(method: PaymentRequest["method"], raw: string | null | undefined): string | null {
  const ref = (raw ?? "").replace(/\s/g, "").toUpperCase();
  if (!ref) {
    if (method === "cash") return null;
    throw badRequest(method === "mpesa" ? "Enter the M-Pesa confirmation code, e.g. SGH7K2LQ4P" : "Enter the bank or card transaction reference");
  }
  if (method === "mpesa" && !/^[A-Z0-9]{10}$/.test(ref)) throw badRequest("M-Pesa codes are 10 letters and digits, e.g. SGH7K2LQ4P");
  if (!/^[A-Z0-9\-/]{4,40}$/.test(ref)) throw badRequest("Reference should be 4 to 40 letters, digits or dashes");
  return ref;
}

async function lockLoan(tx: Tx, loanId: number) {
  await tx.execute(sql`select id from loans where id = ${loanId} for update`);
  const [loan] = await tx.select().from(loansTable).where(eq(loansTable.id, loanId));
  if (!loan) throw notFound("Loan");
  return loan;
}

function assertPayable(loan: LoanRecord, amount: number) {
  if (!["active", "overdue", "written_off"].includes(loan.status)) {
    const why: Record<string, string> = {
      pending_approval: "has not been disbursed yet",
      declined: "was declined",
      paid_off: "is already fully paid",
    };
    throw badRequest(`${loan.loanNumber} ${why[loan.status] ?? "cannot take payments"}`);
  }
  if (!Number.isInteger(amount) || amount <= 0) throw badRequest("Amount must be a positive whole number of shillings");
  if (amount > loan.remainingBalance) {
    throw badRequest(`That is more than the ${kes(loan.remainingBalance)} left on ${loan.loanNumber}. Post at most the balance.`);
  }
}

/** Outbox event for a payment change; written in the caller's transaction so it commits with the change. */
function enqueuePaymentEvent(tx: Tx, type: "payment.recorded" | "payment.confirmed" | "payment.reversed", p: typeof paymentsTable.$inferSelect, loanNumber: string) {
  return enqueueEvent(tx, type, p.id, {
    paymentId: p.id,
    loanId: p.loanId,
    loanNumber,
    customerId: p.customerId,
    amount: p.amount,
    currency: "KES",
    channel: p.paymentMethod as "mpesa" | "bank_transfer" | "card" | "cash",
  });
}

export async function recordPayment(req: PaymentRequest, me: AuthUser | null, via?: { actorLabel: string; recordedById?: number | null; note?: string }) {
  const today = nairobiDate();
  const paidOn = req.paidOn || today;
  if (!isIsoDate(paidOn)) throw badRequest("Payment date must be YYYY-MM-DD");
  if (paidOn > today) throw badRequest("Payment date cannot be in the future");

  return db.transaction(async (tx) => {
    const loan = await lockLoan(tx, req.loanId);
    assertPayable(loan, req.amount);
    if (loan.disbursedAt && paidOn < nairobiDate(loan.disbursedAt)) throw badRequest("Payment date is before the loan was disbursed");
    if (req.status === "pending") {
      const [{ pending }] = await tx
        .select({ pending: sql<number>`coalesce(sum(${paymentsTable.amount}), 0)::int` })
        .from(paymentsTable)
        .where(and(eq(paymentsTable.loanId, loan.id), eq(paymentsTable.status, "pending")));
      if (pending + req.amount > loan.remainingBalance) {
        throw badRequest(`You already have ${kes(pending)} awaiting confirmation; together that exceeds your ${kes(loan.remainingBalance)} balance`);
      }
    }

    let reference = normalizeReference(req.method, req.referenceCode);
    if (reference) {
      const [dup] = await tx.select().from(paymentsTable).where(eq(paymentsTable.referenceCode, reference));
      if (dup) throw conflict(`Reference ${reference} was already used for a ${kes(dup.amount)} payment. It cannot be posted twice.`);
    } else {
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(paymentsTable).where(eq(paymentsTable.paymentMethod, "cash"));
      reference = `CSH-${paidOn.replace(/-/g, "")}-${String(n + 1).padStart(4, "0")}`;
    }

    const paidAt = paidOn === today ? new Date() : new Date(`${paidOn}T09:00:00Z`);
    const [payment] = await tx
      .insert(paymentsTable)
      .values({
        loanId: loan.id,
        customerId: loan.customerId,
        amount: req.amount,
        paymentMethod: req.method,
        referenceCode: reference,
        paidAt,
        status: req.status,
        notes: cleanText(req.notes, 500),
        recordedById: me?.id ?? via?.recordedById ?? null,
        confirmedById: req.status === "completed" ? (me?.id ?? null) : null,
      })
      .returning();
    const updated = await refreshLoan(loan.id, tx);
    if (payment.status === "completed") await enqueuePaymentEvent(tx, "payment.recorded", payment, loan.loanNumber);
    await audit(
      me,
      {
        action: req.status === "pending" ? "payment_reported" : "payment_posted",
        entityType: "payment",
        entityId: payment.id,
        summary:
          req.status === "pending"
            ? `Borrower reported ${kes(req.amount)} on ${loan.loanNumber} (${reference}); awaiting confirmation`
            : `Posted ${kes(req.amount)} to ${loan.loanNumber} (${reference})${via?.note ? ` ${via.note}` : ""}${updated?.status === "paid_off" ? "; loan fully repaid" : ""}`,
        amount: req.amount,
        details: { loanId: loan.id },
        actorLabel: via?.actorLabel,
      },
      tx,
    );
    return { payment, loan: updated! };
  });
}

export async function confirmPayment(paymentId: number, me: AuthUser) {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(paymentsTable).where(eq(paymentsTable.id, paymentId));
    if (!p) throw notFound("Payment");
    if (p.status !== "pending") throw badRequest(`This payment is already ${p.status}`);
    const loan = await lockLoan(tx, p.loanId);
    assertPayable(loan, p.amount);
    const [updatedP] = await tx
      .update(paymentsTable)
      .set({ status: "completed", confirmedById: me.id })
      .where(eq(paymentsTable.id, p.id))
      .returning();
    const updated = await refreshLoan(loan.id, tx);
    await enqueuePaymentEvent(tx, "payment.confirmed", updatedP, loan.loanNumber);
    await audit(me, { action: "payment_confirmed", entityType: "payment", entityId: p.id, summary: `Confirmed ${kes(p.amount)} on ${loan.loanNumber} (${p.referenceCode})${updated?.status === "paid_off" ? "; loan fully repaid" : ""}`, amount: p.amount, details: { loanId: loan.id } }, tx);
    return updatedP;
  });
}

export async function rejectPayment(paymentId: number, me: AuthUser, reason: string) {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(paymentsTable).where(eq(paymentsTable.id, paymentId));
    if (!p) throw notFound("Payment");
    if (p.status !== "pending") throw badRequest(`Only payments awaiting confirmation can be rejected; this one is ${p.status}`);
    const [updatedP] = await tx
      .update(paymentsTable)
      .set({ status: "rejected", reversalReason: reason.trim(), reversedById: me.id, reversedAt: new Date() })
      .where(eq(paymentsTable.id, p.id))
      .returning();
    await audit(me, { action: "payment_rejected", entityType: "payment", entityId: p.id, summary: `Rejected reported payment ${p.referenceCode} (${kes(p.amount)}): ${reason.trim()}`, amount: p.amount, details: { loanId: p.loanId } }, tx);
    return updatedP;
  });
}

export async function reversePayment(paymentId: number, me: AuthUser, reason: string) {
  demand(me, "payments.reverse", "You can't reverse payments");
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(paymentsTable).where(eq(paymentsTable.id, paymentId));
    if (!p) throw notFound("Payment");
    if (p.status !== "completed") throw badRequest(`Only completed payments can be reversed; this one is ${p.status}`);
    const loan = await lockLoan(tx, p.loanId);
    const [updatedP] = await tx
      .update(paymentsTable)
      .set({ status: "reversed", reversalReason: reason.trim(), reversedById: me.id, reversedAt: new Date() })
      .where(eq(paymentsTable.id, p.id))
      .returning();
    if (loan.status === "paid_off") {
      // Re-open the loan so the engine can derive active/overdue again.
      await tx.update(loansTable).set({ status: "active", closedAt: null }).where(eq(loansTable.id, loan.id));
    }
    const updated = await refreshLoan(loan.id, tx);
    await enqueuePaymentEvent(tx, "payment.reversed", updatedP, loan.loanNumber);
    const [vehicle] = await tx.select().from(vehiclesTable).where(eq(vehiclesTable.id, loan.vehicleId));
    const warn = loan.status === "paid_off" && vehicle?.logbookCustodyStatus === "released" ? " WARNING: the logbook was already released to the owner." : "";
    await audit(me, { action: "payment_reversed", entityType: "payment", entityId: p.id, summary: `Reversed ${kes(p.amount)} on ${loan.loanNumber} (${p.referenceCode}): ${reason.trim()}. Balance now ${kes(updated?.remainingBalance ?? 0)}.${warn}`, amount: p.amount, details: { loanId: loan.id } }, tx);
    return updatedP;
  });
}
