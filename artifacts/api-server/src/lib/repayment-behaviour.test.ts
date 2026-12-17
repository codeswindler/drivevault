import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSchedule, evaluateLoan } from "./loan-engine";
import { applicationProgress, repaymentBehaviour } from "./repayment-behaviour";

const GRACE = 5;
const quote = buildSchedule(300_000, 4, 6, "2026-01-10");
const inst = quote.schedule.map((r) => r.amount);
const loan = (payments: { amount: number; paidOn: string }[], asOf: string, status = "active") => ({
  id: 1,
  loanNumber: "LN-1",
  status,
  totalPayable: quote.totalPayable,
  position: evaluateLoan(quote, payments, asOf, GRACE),
});

test("every installment paid on time is eligible with a high score", () => {
  const pays = inst.slice(0, 3).map((a, i) => ({ amount: a, paidOn: quote.schedule[i].dueDate }));
  const b = repaymentBehaviour([loan(pays, "2026-04-01")], "2026-04-01", GRACE);
  assert.equal(b.installmentsDue, 3);
  assert.equal(b.onTime, 3);
  assert.equal(b.onTimeRate, 100);
  assert.equal(b.verdict, "eligible");
  assert.ok(b.score! >= 90, `score ${b.score}`);
  assert.equal(b.loans[0].percentRepaid, Math.round((inst[0] + inst[1] + inst[2]) / quote.totalPayable * 1000) / 10);
});

test("paying within the grace days still counts as on time; after it counts as late", () => {
  const pays = [
    { amount: inst[0], paidOn: "2026-01-14" }, // 4 days, inside grace
    { amount: inst[1], paidOn: "2026-02-25" }, // 15 days late
  ];
  const b = repaymentBehaviour([loan(pays, "2026-03-01")], "2026-03-01", GRACE);
  assert.equal(b.onTime, 1);
  assert.equal(b.late, 1);
  assert.equal(b.worstDaysLate, 15);
  assert.equal(b.verdict, "watch");
});

test("installments unpaid long after the due date make a liability", () => {
  const b = repaymentBehaviour([loan([{ amount: inst[0], paidOn: "2026-01-10" }], "2026-05-01", "overdue")], "2026-05-01", GRACE);
  assert.ok(b.missed >= 3);
  assert.ok(b.currentDaysPastDue > 60);
  assert.equal(b.verdict, "liability");
});

test("a written-off loan caps the score and is always a liability", () => {
  const pays = inst.slice(0, 2).map((a, i) => ({ amount: a, paidOn: quote.schedule[i].dueDate }));
  const b = repaymentBehaviour([loan(pays, "2026-03-01", "written_off")], "2026-03-01", GRACE);
  assert.ok(b.score! <= 10);
  assert.equal(b.verdict, "liability");
});

test("nothing due yet gives no score, and pending applications are ignored", () => {
  const b = repaymentBehaviour(
    [loan([], "2026-01-05"), { id: 2, loanNumber: "LN-2", status: "pending_approval", totalPayable: 1, position: null }],
    "2026-01-05",
    GRACE,
  );
  assert.equal(b.score, null);
  assert.equal(b.verdict, "no_history");
  assert.equal(b.loans.length, 1);
});

test("application progress counts each onboarding step", () => {
  const empty = applicationProgress({ acceptedDocuments: new Set(), vehicles: [], kycStatus: "pending", hasLoanRequest: false });
  assert.equal(empty.percent, 0);
  const half = applicationProgress({
    acceptedDocuments: new Set(["national_id_front", "national_id_back"]),
    vehicles: [{ valuationConfirmed: false, logbookCustodyStatus: "pending_verification" }],
    kycStatus: "pending",
    hasLoanRequest: true,
  });
  assert.equal(half.stepsDone, 4);
  assert.equal(half.percent, 50);
  const done = applicationProgress({
    acceptedDocuments: new Set(["national_id_front", "national_id_back", "logbook"]),
    vehicles: [{ valuationConfirmed: true, logbookCustodyStatus: "in_vault" }],
    kycStatus: "verified",
    hasLoanRequest: true,
  });
  assert.equal(done.percent, 100);
});
