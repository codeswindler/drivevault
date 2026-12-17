import { eq } from "drizzle-orm";
import { db, customersTable } from "@workspace/db";
import { notFound } from "./http";
import { nairobiDate } from "./loan-engine";
import { fmtLoanLive, formatCustomer, isDisbursed, isOpen, loadBook, positionFor, scheduleRows } from "./loan-service";
import { getSettings } from "./settings";
import { loadOnboarding } from "./onboarding";

/** What a borrower sees about their own account. */
export async function buildPortal(customerId: number) {
  const [customer] = await db.select().from(customersTable).where(eq(customersTable.id, customerId));
  if (!customer) throw notFound("Customer");
  const settings = await getSettings();
  const book = await loadBook({ customerId });
  const today = nairobiDate();
  const onboarding = await loadOnboarding(customerId, true);

  const loans = [...book.loans].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const open = loans.filter((l) => isOpen(l.status));
  const positions = open.map((l) => ({ loan: l, pos: positionFor(l, book.paymentsByLoan.get(l.id) ?? [], today, settings.graceDays) }));

  const disbursed = loans.filter((l) => isDisbursed(l.status));
  const totalPaid = disbursed.reduce((s, l) => s + l.amountPaid, 0);
  const totalPayable = disbursed.reduce((s, l) => s + l.totalPayable, 0);

  const upcoming = positions
    .flatMap(({ loan, pos }) => scheduleRows(loan, pos))
    .filter((r) => r.status !== "paid")
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const next = upcoming[0] ?? null;

  return {
    customer: formatCustomer(customer),
    vehicles: [...book.vehicles].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((v) => book.fmtVehicle(v)),
    loans: loans.map((l) => fmtLoanLive(book, l, settings.graceDays, today)),
    payments: [...book.payments].sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime()).map((p) => book.fmtPayment(p)),
    totalOutstanding: open.reduce((s, l) => s + l.remainingBalance, 0),
    totalPaid,
    totalBorrowed: disbursed.reduce((s, l) => s + l.principalAmount, 0),
    arrearsAmount: positions.reduce((s, x) => s + (x.pos?.arrearsAmount ?? 0), 0),
    amountDueNow: positions.reduce((s, x) => s + (x.pos?.amountDueNow ?? 0), 0),
    nextPaymentAmount: next ? next.outstanding : null,
    nextPaymentDate: next ? next.dueDate : null,
    repaymentProgressPercent: totalPayable > 0 ? Math.round((totalPaid / totalPayable) * 1000) / 10 : 0,
    upcomingSchedule: upcoming.slice(0, 12),
    paybillNumber: settings.paybillNumber,
    branchName: settings.branchName,
    supportPhone: settings.supportPhone,
    maxLtvPercent: settings.maxLtvPercent,
    defaultInterestRateMonthly: settings.defaultInterestRateMonthly,
    documents: onboarding.documents,
    // Oldest first reads like a chat.
    messages: [...onboarding.contacts].reverse(),
    missingDocuments: onboarding.missingDocuments,
  };
}
