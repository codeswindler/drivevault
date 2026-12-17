/**
 * Repayment behaviour: how a borrower has actually paid, worked out from the
 * loan schedules and the payments received. Separate from the credit score a
 * manager sets by hand.
 *
 * Only installments that have fallen due count. For each one:
 *   - on time: fully paid on or before its due date plus the grace days
 *   - late:    fully paid, but after the grace days
 *   - missed:  still not fully paid after the grace days (in arrears now)
 *
 * Score out of 100:
 *   50 points  share of due installments paid on time
 *   25 points  timeliness: full marks at 0 average days late, none at 30+
 *   15 points  nothing in arrears today (scaled down to zero at 60 days past due)
 *   10 points  progress: a loan paid off in full, or the share repaid so far
 * A written-off loan caps the score at 10.
 *
 * Verdict:
 *   liability: a written-off loan, more than 60 days past due, or a score under 50
 *   watch:     a score under 75, or any installment in arrears today
 *   eligible:  a score of 75 or more and nothing in arrears
 *   no_history: no installment has fallen due yet
 */
import { addDays, daysBetween, type LoanPosition } from "./loan-engine";

export type RepaymentVerdict = "eligible" | "watch" | "liability" | "no_history";

export interface LoanForBehaviour {
  id: number;
  loanNumber: string;
  status: string;
  totalPayable: number;
  position: LoanPosition | null;
}

export interface LoanBehaviour {
  loanId: number;
  loanNumber: string;
  status: string;
  percentRepaid: number;
  amountPaid: number;
  totalPayable: number;
  installmentsDue: number;
  installmentsTotal: number;
  onTime: number;
  late: number;
  missed: number;
  daysPastDue: number;
  arrearsAmount: number;
}

export interface RepaymentBehaviour {
  score: number | null;
  verdict: RepaymentVerdict;
  reasons: string[];
  installmentsDue: number;
  onTime: number;
  late: number;
  missed: number;
  onTimeRate: number | null;
  averageDaysLate: number;
  worstDaysLate: number;
  currentDaysPastDue: number;
  arrearsAmount: number;
  percentRepaid: number | null;
  loansPaidOff: number;
  loansWrittenOff: number;
  loans: LoanBehaviour[];
}

const DISBURSED = new Set(["active", "overdue", "paid_off", "written_off"]);
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

export function repaymentBehaviour(loans: LoanForBehaviour[], asOf: string, graceDays: number): RepaymentBehaviour {
  const perLoan: LoanBehaviour[] = [];
  let onTime = 0, late = 0, missed = 0, lateDaysSum = 0, worst = 0;
  let paidTotal = 0, payableTotal = 0, currentDpd = 0, arrears = 0, paidOff = 0, writtenOff = 0;

  for (const l of loans) {
    if (!DISBURSED.has(l.status) || !l.position) continue;
    const pos = l.position;
    let lo = 0, ll = 0, lm = 0, due = 0;
    for (const r of pos.installments) {
      const lateFrom = addDays(r.dueDate, graceDays);
      if (r.dueDate > asOf) {
        // Not yet due. Paying ahead is fine and does not count either way.
        continue;
      }
      due++;
      if (r.outstanding === 0 && r.paidOn) {
        if (r.paidOn <= lateFrom) lo++;
        else {
          ll++;
          const d = daysBetween(r.dueDate, r.paidOn);
          lateDaysSum += d;
          worst = Math.max(worst, d);
        }
      } else if (asOf > lateFrom) {
        lm++;
        const d = daysBetween(r.dueDate, asOf);
        lateDaysSum += d;
        worst = Math.max(worst, d);
      } else {
        // Due, still inside the grace days: neither late nor on time yet.
        due--;
      }
    }
    onTime += lo; late += ll; missed += lm;
    paidTotal += pos.amountPaid;
    payableTotal += l.totalPayable;
    if (l.status === "paid_off") paidOff++;
    if (l.status === "written_off") writtenOff++;
    if (l.status !== "paid_off") {
      currentDpd = Math.max(currentDpd, pos.daysPastDue);
      arrears += pos.arrearsAmount;
    }
    perLoan.push({
      loanId: l.id,
      loanNumber: l.loanNumber,
      status: l.status,
      percentRepaid: pct(pos.amountPaid, l.totalPayable),
      amountPaid: pos.amountPaid,
      totalPayable: l.totalPayable,
      installmentsDue: due,
      installmentsTotal: pos.installments.length,
      onTime: lo,
      late: ll,
      missed: lm,
      daysPastDue: l.status === "paid_off" ? 0 : pos.daysPastDue,
      arrearsAmount: l.status === "paid_off" ? 0 : pos.arrearsAmount,
    });
  }

  const due = onTime + late + missed;
  const base = {
    installmentsDue: due,
    onTime,
    late,
    missed,
    onTimeRate: due ? pct(onTime, due) : null,
    averageDaysLate: due ? Math.round((lateDaysSum / due) * 10) / 10 : 0,
    worstDaysLate: worst,
    currentDaysPastDue: currentDpd,
    arrearsAmount: arrears,
    percentRepaid: payableTotal ? pct(paidTotal, payableTotal) : null,
    loansPaidOff: paidOff,
    loansWrittenOff: writtenOff,
    loans: perLoan,
  };

  if (due === 0 && writtenOff === 0) {
    return {
      ...base,
      score: null,
      verdict: "no_history",
      reasons: [perLoan.length ? "No installment has fallen due yet" : "No disbursed loans yet"],
    };
  }

  const avgLate = due ? lateDaysSum / due : 0;
  let score =
    50 * (due ? onTime / due : 0) +
    25 * Math.max(0, 1 - avgLate / 30) +
    15 * (currentDpd === 0 ? 1 : Math.max(0, 1 - currentDpd / 60)) +
    10 * (paidOff > 0 ? 1 : payableTotal ? paidTotal / payableTotal : 0);
  if (writtenOff > 0) score = Math.min(score, 10);
  score = Math.round(Math.max(0, Math.min(100, score)));

  const reasons: string[] = [];
  if (writtenOff) reasons.push(`${writtenOff} loan${writtenOff === 1 ? "" : "s"} written off`);
  if (currentDpd > 0) reasons.push(`${currentDpd} days past due today`);
  if (missed) reasons.push(`${missed} installment${missed === 1 ? "" : "s"} unpaid after the grace days`);
  if (late) reasons.push(`${late} of ${due} installments paid late (worst ${worst} days)`);
  if (due && onTime === due) reasons.push(`All ${due} installments paid on time`);
  else if (due) reasons.push(`${pct(onTime, due)}% of installments paid on time`);
  if (paidOff) reasons.push(`${paidOff} loan${paidOff === 1 ? "" : "s"} repaid in full`);

  const verdict: RepaymentVerdict =
    writtenOff > 0 || currentDpd > 60 || score < 50 ? "liability" : score < 75 || currentDpd > 0 || missed > 0 ? "watch" : "eligible";

  return { ...base, score, verdict, reasons };
}

export interface ApplicationStep {
  key: string;
  label: string;
  done: boolean;
}

export interface ApplicationProgress {
  percent: number;
  stepsDone: number;
  stepsTotal: number;
  steps: ApplicationStep[];
}

/**
 * How far a new borrower is through onboarding, for people with no repayment
 * history yet. Every step is something the server also checks before a loan
 * can be approved.
 */
export function applicationProgress(input: {
  acceptedDocuments: Set<string>;
  vehicles: { valuationConfirmed: boolean; logbookCustodyStatus: string }[];
  kycStatus: string;
  hasLoanRequest: boolean;
}): ApplicationProgress {
  const v = input.vehicles;
  const steps: ApplicationStep[] = [
    { key: "vehicle", label: "Vehicle details given", done: v.length > 0 },
    { key: "loan_request", label: "Loan request submitted", done: input.hasLoanRequest },
    { key: "id_front", label: "National ID (front) accepted", done: input.acceptedDocuments.has("national_id_front") },
    { key: "id_back", label: "National ID (back) accepted", done: input.acceptedDocuments.has("national_id_back") },
    { key: "logbook_copy", label: "Logbook copy accepted", done: input.acceptedDocuments.has("logbook") },
    { key: "valuation", label: "Vehicle inspected and valued by staff", done: v.length > 0 && v.every((x) => x.valuationConfirmed) },
    { key: "kyc", label: "KYC signed off by a manager", done: input.kycStatus === "verified" },
    { key: "vault", label: "Original logbook in the vault", done: v.length > 0 && v.some((x) => x.logbookCustodyStatus === "in_vault" || x.logbookCustodyStatus === "under_lien") },
  ];
  const stepsDone = steps.filter((s) => s.done).length;
  return { percent: Math.round((stepsDone / steps.length) * 100), stepsDone, stepsTotal: steps.length, steps };
}
