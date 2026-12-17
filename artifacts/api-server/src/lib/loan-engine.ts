/**
 * Loan engine: the single source of truth for loan money maths.
 *
 * Everything here is a pure function over whole Kenyan shillings, so it can be
 * unit-tested without a database. Balances stored on the loan row are always
 * produced by `evaluateLoan`, never edited by hand.
 *
 * Method: reducing-balance (amortizing) loan with equal monthly installments.
 * Each installment's interest is the monthly rate applied to the principal
 * still outstanding under the schedule; the last installment absorbs rounding.
 * Payments are applied oldest installment first, and within an installment
 * interest before principal.
 */

export const NAIROBI_OFFSET_MS = 3 * 60 * 60 * 1000; // EAT is UTC+3, no daylight saving

/** Calendar date (YYYY-MM-DD) in Nairobi for an instant. */
export function nairobiDate(at: Date | string | number = Date.now()): string {
  const t = new Date(at).getTime();
  return new Date(t + NAIROBI_OFFSET_MS).toISOString().slice(0, 10);
}

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Add months to a calendar date, clamping to the end of shorter months
 * (31 Jan + 1 month = 28/29 Feb, not 3 Mar).
 */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const totalMonths = y * 12 + (m - 1) + months;
  const ny = Math.floor(totalMonths / 12);
  const nm = totalMonths - ny * 12; // 0-based
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const nd = Math.min(d, lastDay);
  return `${String(ny).padStart(4, "0")}-${String(nm + 1).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
}

export function addDays(isoDate: string, days: number): string {
  const t = Date.parse(`${isoDate}T00:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round(
    (Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000,
  );
}

export interface ScheduledInstallment {
  installmentNumber: number;
  dueDate: string;
  amount: number;
  principalPortion: number;
  interestPortion: number;
  /** Scheduled principal still owed after this installment is paid. */
  closingPrincipal: number;
}

export interface LoanQuote {
  monthlyInstallment: number;
  totalPayable: number;
  totalInterest: number;
  schedule: ScheduledInstallment[];
}

/** Equal monthly installment, rounded to the nearest shilling. */
export function monthlyInstallment(principal: number, ratePctMonthly: number, termMonths: number): number {
  const r = ratePctMonthly / 100;
  if (r <= 0) return Math.round(principal / termMonths);
  const factor = Math.pow(1 + r, termMonths);
  return Math.round((principal * r * factor) / (factor - 1));
}

/**
 * Full amortization schedule. `firstDueDate` is the date of installment 1;
 * the rest fall on the same day of each following month.
 */
export function buildSchedule(
  principal: number,
  ratePctMonthly: number,
  termMonths: number,
  firstDueDate: string,
): LoanQuote {
  if (!Number.isInteger(principal) || principal <= 0) throw new Error("Principal must be a positive whole number of shillings");
  if (!Number.isInteger(termMonths) || termMonths < 1) throw new Error("Term must be at least one month");
  if (!(ratePctMonthly >= 0)) throw new Error("Interest rate cannot be negative");

  const r = ratePctMonthly / 100;
  const installment = monthlyInstallment(principal, ratePctMonthly, termMonths);
  const schedule: ScheduledInstallment[] = [];
  let balance = principal;

  for (let i = 1; i <= termMonths; i++) {
    const interest = Math.round(balance * r);
    const isLast = i === termMonths;
    let principalPortion = isLast ? balance : Math.min(balance, installment - interest);
    if (principalPortion < 0) principalPortion = 0;
    balance -= principalPortion;
    schedule.push({
      installmentNumber: i,
      dueDate: addMonths(firstDueDate, i - 1),
      amount: principalPortion + interest,
      principalPortion,
      interestPortion: interest,
      closingPrincipal: balance,
    });
  }

  const totalPayable = schedule.reduce((s, x) => s + x.amount, 0);
  return {
    monthlyInstallment: installment,
    totalPayable,
    totalInterest: totalPayable - principal,
    schedule,
  };
}

export function ltvPercent(principal: number, valuation: number): number {
  if (valuation <= 0) return 0;
  return Math.round((principal / valuation) * 1000) / 10;
}

export interface PaymentForAllocation {
  amount: number;
  /** Nairobi calendar date the money was received. */
  paidOn: string;
}

export type InstallmentState = "paid" | "partial" | "overdue" | "due_next" | "upcoming";

export interface InstallmentPosition extends ScheduledInstallment {
  paidAmount: number;
  paidInterest: number;
  paidPrincipal: number;
  outstanding: number;
  /** Date the installment became fully paid, if it has. */
  paidOn: string | null;
  status: "paid" | "overdue" | "due_next" | "upcoming";
  partiallyPaid: boolean;
}

export interface LoanPosition {
  installments: InstallmentPosition[];
  amountPaid: number;
  remainingBalance: number;
  principalOutstanding: number;
  interestOutstanding: number;
  /** Unpaid amount on installments that are past due (after grace). */
  arrearsAmount: number;
  daysPastDue: number;
  nextDueDate: string | null;
  /** What is still owed on the earliest unpaid installment. */
  nextInstallmentAmount: number | null;
  /** Arrears plus the next installment if it is due within the next 30 days. */
  amountDueNow: number;
  status: "active" | "overdue" | "paid_off";
  /** Date the final shilling was received, when paid off. */
  paidOffOn: string | null;
  installmentsPaid: number;
}

/**
 * Apply completed payments to a schedule as at a date.
 * Payments are applied in date order; amounts beyond the schedule are ignored
 * here (callers must reject overpayments before they are recorded).
 */
export function evaluateLoan(
  quote: Pick<LoanQuote, "schedule">,
  payments: PaymentForAllocation[],
  asOf: string,
  graceDays = 0,
): LoanPosition {
  const rows: InstallmentPosition[] = quote.schedule.map((s) => ({
    ...s,
    paidAmount: 0,
    paidInterest: 0,
    paidPrincipal: 0,
    outstanding: s.amount,
    paidOn: null,
    status: "upcoming",
    partiallyPaid: false,
  }));

  const ordered = [...payments]
    .filter((p) => p.amount > 0)
    .sort((a, b) => a.paidOn.localeCompare(b.paidOn));

  let idx = 0;
  for (const p of ordered) {
    let left = p.amount;
    while (left > 0 && idx < rows.length) {
      const row = rows[idx];
      const interestDue = row.interestPortion - row.paidInterest;
      const toInterest = Math.min(left, interestDue);
      row.paidInterest += toInterest;
      left -= toInterest;
      const principalDue = row.principalPortion - row.paidPrincipal;
      const toPrincipal = Math.min(left, principalDue);
      row.paidPrincipal += toPrincipal;
      left -= toPrincipal;
      row.paidAmount = row.paidInterest + row.paidPrincipal;
      row.outstanding = row.amount - row.paidAmount;
      if (row.outstanding === 0) {
        row.paidOn = p.paidOn;
        idx++;
      }
    }
  }

  let dueNextAssigned = false;
  let arrearsAmount = 0;
  let earliestOverdue: string | null = null;
  for (const row of rows) {
    row.partiallyPaid = row.paidAmount > 0 && row.outstanding > 0;
    if (row.outstanding === 0) {
      row.status = "paid";
      continue;
    }
    const lateFrom = addDays(row.dueDate, graceDays);
    if (asOf > lateFrom) {
      row.status = "overdue";
      arrearsAmount += row.outstanding;
      if (!earliestOverdue) earliestOverdue = row.dueDate;
    } else if (!dueNextAssigned) {
      row.status = "due_next";
      dueNextAssigned = true;
    } else {
      row.status = "upcoming";
    }
  }

  const amountPaid = rows.reduce((s, r) => s + r.paidAmount, 0);
  const totalPayable = rows.reduce((s, r) => s + r.amount, 0);
  const principalOutstanding = rows.reduce((s, r) => s + (r.principalPortion - r.paidPrincipal), 0);
  const interestOutstanding = rows.reduce((s, r) => s + (r.interestPortion - r.paidInterest), 0);
  const remainingBalance = totalPayable - amountPaid;
  const firstUnpaid = rows.find((r) => r.outstanding > 0) ?? null;
  const daysPastDue = earliestOverdue ? Math.max(0, daysBetween(earliestOverdue, asOf)) : 0;

  const nextNotOverdue = rows.find((r) => r.status === "due_next") ?? null;
  const dueSoon =
    nextNotOverdue && daysBetween(asOf, nextNotOverdue.dueDate) <= 30 ? nextNotOverdue.outstanding : 0;

  const status: LoanPosition["status"] =
    remainingBalance <= 0 ? "paid_off" : arrearsAmount > 0 ? "overdue" : "active";

  return {
    installments: rows,
    amountPaid,
    remainingBalance,
    principalOutstanding,
    interestOutstanding,
    arrearsAmount,
    daysPastDue,
    nextDueDate: firstUnpaid?.dueDate ?? null,
    nextInstallmentAmount: firstUnpaid?.outstanding ?? null,
    amountDueNow: arrearsAmount + dueSoon,
    status,
    paidOffOn: remainingBalance <= 0 ? (rows[rows.length - 1]?.paidOn ?? null) : null,
    installmentsPaid: rows.filter((r) => r.outstanding === 0).length,
  };
}

/** Portfolio-at-risk bucket for days past due. */
export function arrearsBucket(daysPastDue: number): "current" | "1-30" | "31-60" | "61-90" | "90+" {
  if (daysPastDue <= 0) return "current";
  if (daysPastDue <= 30) return "1-30";
  if (daysPastDue <= 60) return "31-60";
  if (daysPastDue <= 90) return "61-90";
  return "90+";
}

/**
 * Allowed manual loan transitions. active/overdue/paid_off are otherwise
 * derived from payments and never set by hand.
 */
export const MANUAL_TRANSITIONS: Record<string, string[]> = {
  pending_approval: ["active", "declined"],
  active: ["written_off"],
  overdue: ["written_off"],
  declined: [],
  paid_off: [],
  written_off: [],
};

export function canTransition(from: string, to: string): boolean {
  return (MANUAL_TRANSITIONS[from] ?? []).includes(to);
}
