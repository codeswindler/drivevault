import { applicationProgress, repaymentBehaviour } from "./repayment-behaviour";
import { eq, inArray, like, sql } from "drizzle-orm";
import {
  db,
  customersTable,
  loansTable,
  paymentsTable,
  usersTable,
  vehiclesTable,
  type CustomerRecord,
  type LoanRecord,
  type PaymentRecord,
  type VehicleRecord,
} from "@workspace/db";
import {
  addMonths,
  buildSchedule,
  evaluateLoan,
  nairobiDate,
  type LoanPosition,
} from "./loan-engine";
import { getSettings } from "./settings";
import { updateReturning } from "./db-write";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Exec = typeof db | Tx;

/** Statuses whose balances come from the schedule and payments. */
export const DISBURSED_STATUSES = ["active", "overdue", "paid_off", "written_off"] as const;
export const OPEN_STATUSES = ["active", "overdue"] as const;
/** A vehicle with a loan in one of these states cannot back another loan or be released. */
/** Loans that hold their vehicle: no new application on it and no logbook release. A written-off
 *  loan still holds the logbook, because the balance can be recovered by selling the car. */
export const LOCKING_STATUSES = ["pending_approval", "active", "overdue", "written_off"] as const;

export const isOpen = (status: string) => (OPEN_STATUSES as readonly string[]).includes(status);
export const isDisbursed = (status: string) => (DISBURSED_STATUSES as readonly string[]).includes(status);

/* ------------------------------------------------------------ money position */

export function scheduleFor(loan: LoanRecord) {
  if (!loan.firstDueDate) return null;
  return buildSchedule(loan.principalAmount, loan.interestRateMonthly, loan.termMonths, loan.firstDueDate);
}

export function paymentsForEngine(payments: PaymentRecord[], asOf?: string) {
  return payments
    .filter((p) => p.status === "completed")
    .map((p) => ({ amount: p.amount, paidOn: nairobiDate(p.paidAt) }))
    .filter((p) => !asOf || p.paidOn <= asOf);
}

export function positionFor(
  loan: LoanRecord,
  payments: PaymentRecord[],
  asOf: string,
  graceDays: number,
): LoanPosition | null {
  const quote = scheduleFor(loan);
  if (!quote) return null;
  return evaluateLoan(quote, paymentsForEngine(payments, asOf), asOf, graceDays);
}

/**
 * Recompute a disbursed loan's stored balances and status from its schedule
 * and completed payments. Written-off loans keep their status but still track
 * recoveries.
 */
export async function refreshLoan(loanId: number, exec: Exec = db, asOf = nairobiDate()) {
  const [loan] = await exec.select().from(loansTable).where(eq(loansTable.id, loanId));
  if (!loan || !isDisbursed(loan.status)) return loan ?? null;
  const settings = await getSettings();
  const payments = await exec.select().from(paymentsTable).where(eq(paymentsTable.loanId, loanId));
  const pos = positionFor(loan, payments, asOf, settings.graceDays);
  if (!pos) return loan;

  let status: string = loan.status === "written_off" ? "written_off" : pos.status;
  if (loan.status === "written_off" && pos.status === "paid_off") status = "paid_off";
  const closedAt =
    status === "paid_off"
      ? (loan.closedAt ?? new Date())
      : status === "written_off"
        ? (loan.closedAt ?? new Date())
        : null;

  const [updated] = await updateReturning(exec, loansTable, {
      amountPaid: pos.amountPaid,
      remainingBalance: pos.remainingBalance,
      principalOutstanding: pos.principalOutstanding,
      arrearsAmount: pos.arrearsAmount,
      daysPastDue: pos.daysPastDue,
      nextDueDate: status === "paid_off" ? null : pos.nextDueDate,
      status,
      closedAt,
    }, eq(loansTable.id, loanId));
  return updated;
}

let lastFullRefresh = "";

/** Bring every open loan's arrears up to today. Cheap to call; runs at most once per day per process unless forced. */
export async function ensureLoansCurrent(force = false) {
  const today = nairobiDate();
  if (!force && lastFullRefresh === today) return;
  const open = await db
    .select({ id: loansTable.id })
    .from(loansTable)
    .where(inArray(loansTable.status, [...OPEN_STATUSES]));
  for (const l of open) await refreshLoan(l.id);
  lastFullRefresh = today;
}

/* ------------------------------------------------------------ loan numbers */

export async function nextLoanNumber(exec: Exec = db): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `LN-${year}-`;
  const [row] = await exec
    .select({ max: sql<string | null>`max(${loansTable.loanNumber})` })
    .from(loansTable)
    .where(like(loansTable.loanNumber, `${prefix}%`));
  const last = row?.max ? Number(row.max.slice(prefix.length)) : 0;
  return `${prefix}${String(last + 1).padStart(4, "0")}`;
}

/* ------------------------------------------------------------ formatting */

export function formatCustomer(c: CustomerRecord) {
  return {
    id: c.id,
    fullName: c.fullName,
    email: c.email,
    phone: c.phone,
    nationalId: c.nationalId,
    location: c.location,
    kycStatus: c.kycStatus as "verified" | "pending" | "flagged",
    creditScore: c.creditScore,
    source: (c.source === "self_signup" ? "self_signup" : "staff") as "staff" | "self_signup",
    occupation: c.occupation,
    monthlyIncome: c.monthlyIncome,
    kraPin: c.kraPin,
    createdAt: c.createdAt.toISOString(),
  };
}

export function formatVehicle(v: VehicleRecord, openLoan?: { id: number; loanNumber: string } | null) {
  return {
    id: v.id,
    customerId: v.customerId,
    registrationNumber: v.registrationNumber,
    make: v.make,
    model: v.model,
    year: v.year,
    color: v.color,
    chassisNumber: v.chassisNumber,
    logbookNumber: v.logbookNumber,
    valuationAmount: v.valuationAmount,
    logbookCustodyStatus: v.logbookCustodyStatus as "in_vault" | "pending_verification" | "released" | "under_lien",
    trackerStatus: v.trackerStatus as "active" | "offline" | "not_installed",
    openLoanId: openLoan?.id ?? null,
    openLoanNumber: openLoan?.loanNumber ?? null,
    valuationConfirmed: v.valuationConfirmed,
    createdAt: v.createdAt.toISOString(),
  };
}

export type LoanStatus = "active" | "pending_approval" | "overdue" | "paid_off" | "declined" | "written_off";

export function formatLoan(
  loan: LoanRecord,
  customer: CustomerRecord,
  vehicle: VehicleRecord,
  names: Map<number, string> = new Map(),
) {
  return {
    id: loan.id,
    loanNumber: loan.loanNumber,
    customerId: loan.customerId,
    customerName: customer.fullName,
    customerPhone: customer.phone,
    vehicleId: loan.vehicleId,
    vehicleReg: vehicle.registrationNumber,
    vehicleLabel: `${vehicle.year} ${vehicle.make} ${vehicle.model}`,
    vehicleValuation: vehicle.valuationAmount,
    logbookCustodyStatus: vehicle.logbookCustodyStatus as "in_vault" | "pending_verification" | "released" | "under_lien",
    principalAmount: loan.principalAmount,
    interestRateMonthly: loan.interestRateMonthly,
    termMonths: loan.termMonths,
    monthlyInstallment: loan.monthlyInstallment,
    totalPayable: loan.totalPayable,
    amountPaid: loan.amountPaid,
    remainingBalance: loan.remainingBalance,
    principalOutstanding: loan.principalOutstanding,
    arrearsAmount: loan.arrearsAmount,
    daysPastDue: loan.daysPastDue,
    ltvRatio: loan.ltvRatio,
    status: loan.status as LoanStatus,
    disbursedAt: loan.disbursedAt ? loan.disbursedAt.toISOString() : null,
    firstDueDate: loan.firstDueDate ?? null,
    nextDueDate: loan.nextDueDate ?? null,
    nextInstallmentAmount: null as number | null,
    closedAt: loan.closedAt ? loan.closedAt.toISOString() : null,
    purpose: loan.purpose ?? null,
    notes: loan.notes ?? null,
    decisionReason: loan.decisionReason ?? null,
    channel: loan.channel,
    createdByName: loan.createdById ? (names.get(loan.createdById) ?? null) : null,
    approvedByName: loan.approvedById ? (names.get(loan.approvedById) ?? null) : null,
    createdAt: loan.createdAt.toISOString(),
  };
}

export function formatPayment(
  p: PaymentRecord,
  loan: LoanRecord,
  customer: CustomerRecord,
  vehicle: VehicleRecord,
  names: Map<number, string> = new Map(),
) {
  return {
    id: p.id,
    loanId: p.loanId,
    loanNumber: loan.loanNumber,
    customerId: p.customerId,
    customerName: customer.fullName,
    vehicleReg: vehicle.registrationNumber,
    amount: p.amount,
    paymentMethod: p.paymentMethod as "mpesa" | "bank_transfer" | "card" | "cash",
    referenceCode: p.referenceCode,
    paidAt: p.paidAt.toISOString(),
    status: p.status as "completed" | "pending" | "reversed" | "rejected",
    notes: p.notes ?? null,
    recordedByName: p.recordedById ? (names.get(p.recordedById) ?? null) : null,
    reversalReason: p.reversalReason ?? null,
    reversedAt: p.reversedAt ? p.reversedAt.toISOString() : null,
  };
}

/* ------------------------------------------------------------ bulk loading */

export async function userNames(): Promise<Map<number, string>> {
  const rows = await db.select({ id: usersTable.id, name: usersTable.fullName }).from(usersTable);
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Everything needed to format loans and payments, loaded in one go. */
export async function loadBook(filter?: { customerId?: number }) {
  const where = filter?.customerId !== undefined;
  const [customers, vehicles, loans, payments, names] = await Promise.all([
    where
      ? db.select().from(customersTable).where(eq(customersTable.id, filter!.customerId!))
      : db.select().from(customersTable),
    where
      ? db.select().from(vehiclesTable).where(eq(vehiclesTable.customerId, filter!.customerId!))
      : db.select().from(vehiclesTable),
    where
      ? db.select().from(loansTable).where(eq(loansTable.customerId, filter!.customerId!))
      : db.select().from(loansTable),
    where
      ? db.select().from(paymentsTable).where(eq(paymentsTable.customerId, filter!.customerId!))
      : db.select().from(paymentsTable),
    userNames(),
  ]);
  const customerMap = new Map(customers.map((c) => [c.id, c]));
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v]));
  const loanMap = new Map(loans.map((l) => [l.id, l]));
  const paymentsByLoan = new Map<number, PaymentRecord[]>();
  for (const p of payments) {
    const list = paymentsByLoan.get(p.loanId) ?? [];
    list.push(p);
    paymentsByLoan.set(p.loanId, list);
  }
  const openLoanByVehicle = new Map<number, LoanRecord>();
  for (const l of loans) {
    if ((LOCKING_STATUSES as readonly string[]).includes(l.status)) openLoanByVehicle.set(l.vehicleId, l);
  }
  return {
    customers,
    vehicles,
    loans,
    payments,
    names,
    customerMap,
    vehicleMap,
    loanMap,
    paymentsByLoan,
    openLoanByVehicle,
    fmtLoan(l: LoanRecord) {
      return formatLoan(l, customerMap.get(l.customerId)!, vehicleMap.get(l.vehicleId)!, names);
    },
    fmtPayment(p: PaymentRecord) {
      const l = loanMap.get(p.loanId)!;
      return formatPayment(p, l, customerMap.get(p.customerId)!, vehicleMap.get(l.vehicleId)!, names);
    },
    fmtVehicle(v: VehicleRecord) {
      const open = openLoanByVehicle.get(v.id);
      return formatVehicle(v, open ? { id: open.id, loanNumber: open.loanNumber } : null);
    },
  };
}

export type Book = Awaited<ReturnType<typeof loadBook>>;

/** Loan with the live next-installment amount filled in. */
export function fmtLoanLive(book: Book, l: LoanRecord, graceDays: number, asOf = nairobiDate()) {
  const out = book.fmtLoan(l);
  if (isOpen(l.status)) {
    const pos = positionFor(l, book.paymentsByLoan.get(l.id) ?? [], asOf, graceDays);
    out.nextInstallmentAmount = pos?.nextInstallmentAmount ?? null;
  }
  return out;
}

export function scheduleRows(loan: LoanRecord, pos: LoanPosition | null) {
  if (!pos) return [];
  return pos.installments.map((r) => ({
    installmentNumber: r.installmentNumber,
    dueDate: r.dueDate,
    amount: r.amount,
    principalPortion: r.principalPortion,
    interestPortion: r.interestPortion,
    paidAmount: r.paidAmount,
    outstanding: r.outstanding,
    status: r.status,
    partiallyPaid: r.partiallyPaid,
    loanNumber: loan.loanNumber,
  }));
}

/** Indicative schedule for an application that has not been disbursed yet. */
export function indicativeSchedule(loan: LoanRecord, asOf = nairobiDate()) {
  const q = buildSchedule(loan.principalAmount, loan.interestRateMonthly, loan.termMonths, addMonths(asOf, 1));
  return q.schedule.map((r) => ({
    installmentNumber: r.installmentNumber,
    dueDate: r.dueDate,
    amount: r.amount,
    principalPortion: r.principalPortion,
    interestPortion: r.interestPortion,
    paidAmount: 0,
    outstanding: r.amount,
    status: "upcoming" as const,
    partiallyPaid: false,
    loanNumber: loan.loanNumber,
  }));
}

/** Repayment behaviour for one borrower, from the loans and payments in the book. */
export function behaviourFor(book: Book, customerId: number, graceDays: number, asOf = nairobiDate()) {
  const loans = book.loans
    .filter((l) => l.customerId === customerId)
    .map((l) => ({
      id: l.id,
      loanNumber: l.loanNumber,
      status: l.status,
      totalPayable: l.totalPayable,
      position: isDisbursed(l.status) ? positionFor(l, book.paymentsByLoan.get(l.id) ?? [], asOf, graceDays) : null,
    }));
  return repaymentBehaviour(loans, asOf, graceDays);
}

/** Onboarding progress for one borrower, given the document kinds staff have accepted. */
export function progressFor(book: Book, customerId: number, acceptedDocuments: Set<string>) {
  const c = book.customerMap.get(customerId)!;
  return applicationProgress({
    acceptedDocuments,
    vehicles: book.vehicles.filter((v) => v.customerId === customerId),
    kycStatus: c.kycStatus,
    hasLoanRequest: book.loans.some((l) => l.customerId === customerId && l.status !== "declined"),
  });
}
