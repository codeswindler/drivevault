import { badRequest } from "./http";
import { addDays, addMonths, arrearsBucket, daysBetween, isIsoDate, nairobiDate } from "./loan-engine";
import { isDisbursed, loadBook, positionFor, scheduleFor, type Book } from "./loan-service";
import { getSettings } from "./settings";

const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (part: number, whole: number) => (whole > 0 ? round1((part / whole) * 100) : 0);

export function checkRange(from: string, to: string) {
  if (!isIsoDate(from) || !isIsoDate(to)) throw badRequest("Dates must be YYYY-MM-DD");
  if (from > to) throw badRequest("Start date must be on or before end date");
  if (daysBetween(from, to) > 366 * 3) throw badRequest("Choose a period of three years or less");
}

/** Loans that existed as disbursed and not closed by write-off at a date, with their position then. */
function positionsAt(book: Book, asOf: string, graceDays: number) {
  const out = [];
  for (const loan of book.loans) {
    if (!isDisbursed(loan.status) || !loan.disbursedAt) continue;
    if (nairobiDate(loan.disbursedAt) > asOf) continue;
    const pos = positionFor(loan, book.paymentsByLoan.get(loan.id) ?? [], asOf, graceDays);
    if (!pos) continue;
    const writtenOff = loan.status === "written_off" && loan.closedAt && nairobiDate(loan.closedAt) <= asOf;
    out.push({ loan, pos, writtenOff: !!writtenOff });
  }
  return out;
}

export async function portfolioReport(asOf = nairobiDate()) {
  if (!isIsoDate(asOf)) throw badRequest("Date must be YYYY-MM-DD");
  if (asOf > nairobiDate()) throw badRequest("Portfolio date cannot be in the future");
  const s = await getSettings();
  const book = await loadBook();
  const open = positionsAt(book, asOf, s.graceDays).filter((x) => !x.writtenOff && x.pos.remainingBalance > 0);

  const rows = open
    .map(({ loan, pos }) => {
      const c = book.customerMap.get(loan.customerId)!;
      const v = book.vehicleMap.get(loan.vehicleId)!;
      return {
        loanId: loan.id,
        loanNumber: loan.loanNumber,
        customerId: c.id,
        customerName: c.fullName,
        customerPhone: c.phone,
        vehicleReg: v.registrationNumber,
        disbursedOn: loan.disbursedAt ? nairobiDate(loan.disbursedAt) : null,
        principalAmount: loan.principalAmount,
        amountPaid: pos.amountPaid,
        principalOutstanding: pos.principalOutstanding,
        balance: pos.remainingBalance,
        arrearsAmount: pos.arrearsAmount,
        daysPastDue: pos.daysPastDue,
        bucket: arrearsBucket(pos.daysPastDue),
        nextDueDate: pos.nextDueDate,
        status: pos.status,
        custodyStatus: v.logbookCustodyStatus,
        trackerStatus: v.trackerStatus,
        valuation: v.valuationAmount,
      };
    })
    .sort((a, b) => b.daysPastDue - a.daysPastDue || b.arrearsAmount - a.arrearsAmount);

  const principalOutstanding = rows.reduce((t, r) => t + r.principalOutstanding, 0);
  const buckets = ["current", "1-30", "31-60", "61-90", "90+"] as const;
  const aging = buckets.map((bucket) => {
    const g = rows.filter((r) => r.bucket === bucket);
    const p = g.reduce((t, r) => t + r.principalOutstanding, 0);
    return {
      bucket,
      loanCount: g.length,
      principalOutstanding: p,
      balance: g.reduce((t, r) => t + r.balance, 0),
      arrearsAmount: g.reduce((t, r) => t + r.arrearsAmount, 0),
      sharePercent: pct(p, principalOutstanding),
    };
  });
  const par30 = rows.filter((r) => r.daysPastDue > 30).reduce((t, r) => t + r.principalOutstanding, 0);

  return {
    asOf,
    openLoans: rows.length,
    principalOutstanding,
    balance: rows.reduce((t, r) => t + r.balance, 0),
    arrearsAmount: rows.reduce((t, r) => t + r.arrearsAmount, 0),
    portfolioAtRisk30: pct(par30, principalOutstanding),
    collateralValue: rows.reduce((t, r) => t + r.valuation, 0),
    aging,
    loans: rows.map(({ valuation: _v, ...r }) => r),
  };
}

export async function collectionsReport(from: string, to: string) {
  checkRange(from, to);
  const book = await loadBook();
  const inRange = (d: string) => d >= from && d <= to;

  const daily = new Map<string, { expected: number; collected: number }>();
  for (let d = from; d <= to; d = addDays(d, 1)) daily.set(d, { expected: 0, collected: 0 });

  let expected = 0;
  for (const loan of book.loans) {
    if (!isDisbursed(loan.status)) continue;
    const q = scheduleFor(loan);
    if (!q) continue;
    for (const row of q.schedule) {
      if (!inRange(row.dueDate)) continue;
      expected += row.amount;
      daily.get(row.dueDate)!.expected += row.amount;
    }
  }

  const periodPayments = book.payments.filter((p) => inRange(nairobiDate(p.paidAt)));
  const completed = periodPayments.filter((p) => p.status === "completed");
  for (const p of completed) daily.get(nairobiDate(p.paidAt))!.collected += p.amount;
  const collected = completed.reduce((t, p) => t + p.amount, 0);

  const methods = ["mpesa", "bank_transfer", "card", "cash"];
  return {
    from,
    to,
    expected,
    collected,
    collectionRate: pct(collected, expected),
    paymentsCount: completed.length,
    reversedAmount: periodPayments.filter((p) => p.status === "reversed").reduce((t, p) => t + p.amount, 0),
    pendingAmount: periodPayments.filter((p) => p.status === "pending").reduce((t, p) => t + p.amount, 0),
    byMethod: methods.map((method) => {
      const g = completed.filter((p) => p.paymentMethod === method);
      return { method, count: g.length, amount: g.reduce((t, p) => t + p.amount, 0) };
    }),
    daily: [...daily.entries()].map(([date, v]) => ({ date, ...v })),
    payments: periodPayments.sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime()).map((p) => book.fmtPayment(p)),
  };
}

export async function disbursementsReport(from: string, to: string) {
  checkRange(from, to);
  const s = await getSettings();
  const book = await loadBook();
  const inRange = (d: string) => d >= from && d <= to;
  const disbursed = book.loans
    .filter((l) => l.disbursedAt && inRange(nairobiDate(l.disbursedAt)))
    .sort((a, b) => b.disbursedAt!.getTime() - a.disbursedAt!.getTime());
  const principal = disbursed.reduce((t, l) => t + l.principalAmount, 0);
  return {
    from,
    to,
    count: disbursed.length,
    principal,
    expectedInterest: disbursed.reduce((t, l) => t + (l.totalPayable - l.principalAmount), 0),
    averageLtv: principal ? round1(disbursed.reduce((t, l) => t + l.ltvRatio * l.principalAmount, 0) / principal) : 0,
    averageRate: principal ? Math.round((disbursed.reduce((t, l) => t + l.interestRateMonthly * l.principalAmount, 0) / principal) * 100) / 100 : 0,
    applicationsReceived: book.loans.filter((l) => inRange(nairobiDate(l.createdAt))).length,
    applicationsDeclined: book.loans.filter((l) => l.status === "declined" && l.closedAt && inRange(nairobiDate(l.closedAt))).length,
    loans: disbursed.map((l) => book.fmtLoan(l)),
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export async function dashboardSummary() {
  const s = await getSettings();
  const today = nairobiDate();
  const book = await loadBook();
  const all = positionsAt(book, today, s.graceDays);
  const open = all.filter((x) => (x.loan.status === "active" || x.loan.status === "overdue") && x.pos.remainingBalance > 0);

  const principalOutstanding = open.reduce((t, x) => t + x.pos.principalOutstanding, 0);
  const par30 = open.filter((x) => x.pos.daysPastDue > 30).reduce((t, x) => t + x.pos.principalOutstanding, 0);

  // On-schedule collection rate: of everything that has fallen due so far, how much was paid.
  let dueToDate = 0;
  let paidAgainstDue = 0;
  for (const { pos } of all) {
    for (const r of pos.installments) {
      if (r.dueDate > today) continue;
      dueToDate += r.amount;
      paidAgainstDue += r.paidAmount;
    }
  }

  const completed = book.payments.filter((p) => p.status === "completed");
  const statuses = ["active", "overdue", "pending_approval", "paid_off", "written_off", "declined"];
  const statusBreakdown = statuses.map((status) => {
    const g = book.loans.filter((l) => l.status === status);
    return {
      status,
      count: g.length,
      amount: g.reduce((t, l) => t + (status === "active" || status === "overdue" || status === "written_off" ? l.remainingBalance : l.principalAmount), 0),
    };
  });

  const firstMonth = addMonths(`${today.slice(0, 7)}-01`, -5);
  const monthlyCollections = Array.from({ length: 6 }, (_, i) => {
    const start = addMonths(firstMonth, i);
    const key = start.slice(0, 7);
    return {
      month: `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(2, 4)}`,
      disbursed: book.loans.filter((l) => l.disbursedAt && nairobiDate(l.disbursedAt).startsWith(key)).reduce((t, l) => t + l.principalAmount, 0),
      collected: completed.filter((p) => nairobiDate(p.paidAt).startsWith(key)).reduce((t, p) => t + p.amount, 0),
    };
  });

  return {
    asOf: today,
    principalOutstanding,
    totalOutstanding: open.reduce((t, x) => t + x.pos.remainingBalance, 0),
    totalCollected: completed.reduce((t, p) => t + p.amount, 0),
    totalDisbursed: book.loans.filter((l) => l.disbursedAt).reduce((t, l) => t + l.principalAmount, 0),
    arrearsAmount: open.reduce((t, x) => t + x.pos.arrearsAmount, 0),
    portfolioAtRisk30: pct(par30, principalOutstanding),
    activeLoansCount: open.filter((x) => x.pos.status === "active").length,
    overdueLoansCount: open.filter((x) => x.pos.status === "overdue").length,
    pendingApplicationsCount: book.loans.filter((l) => l.status === "pending_approval").length,
    pendingPaymentsCount: book.payments.filter((p) => p.status === "pending").length,
    totalCustomersCount: book.customers.length,
    logbooksInVaultCount: book.vehicles.filter((v) => v.logbookCustodyStatus === "in_vault" || v.logbookCustodyStatus === "under_lien").length,
    logbooksAwaitingVerification: book.vehicles.filter((v) => v.logbookCustodyStatus === "pending_verification").length,
    collectionRate: pct(paidAgainstDue, dueToDate),
    averageLtv: principalOutstanding
      ? round1(open.reduce((t, x) => t + x.loan.ltvRatio * x.pos.principalOutstanding, 0) / principalOutstanding)
      : 0,
    statusBreakdown,
    monthlyCollections,
  };
}
