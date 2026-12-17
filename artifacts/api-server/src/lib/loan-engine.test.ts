import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addMonths,
  arrearsBucket,
  buildSchedule,
  canTransition,
  daysBetween,
  evaluateLoan,
  ltvPercent,
  monthlyInstallment,
  nairobiDate,
} from "./loan-engine";

test("addMonths clamps to the end of shorter months", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2028-01-31", 1), "2028-02-29");
  assert.equal(addMonths("2026-03-31", 1), "2026-04-30");
  assert.equal(addMonths("2026-12-15", 1), "2027-01-15");
  assert.equal(addMonths("2026-11-30", 3), "2027-02-28");
});

test("nairobiDate uses UTC+3", () => {
  assert.equal(nairobiDate("2026-12-16T20:59:00Z"), "2026-12-16");
  assert.equal(nairobiDate("2026-12-16T21:01:00Z"), "2026-12-17");
});

test("installment matches the standard annuity formula", () => {
  // 100,000 at 3%/month over 12 months = 10,046.21 -> 10,046
  assert.equal(monthlyInstallment(100_000, 3, 12), 10_046);
  assert.equal(monthlyInstallment(120_000, 0, 12), 10_000);
});

test("schedule principal sums to the loan and balance ends at zero", () => {
  for (const [p, r, n] of [
    [100_000, 3, 12],
    [2_800_000, 3.2, 18],
    [1_350_000, 3.8, 12],
    [55_555, 7.9, 7],
    [120_000, 0, 12],
    [1_000_001, 4.5, 36],
  ] as const) {
    const q = buildSchedule(p, r, n, "2026-01-31");
    const principalSum = q.schedule.reduce((s, x) => s + x.principalPortion, 0);
    assert.equal(principalSum, p, `principal sums for ${p}/${r}/${n}`);
    assert.equal(q.schedule.at(-1)!.closingPrincipal, 0);
    assert.equal(q.totalPayable, q.schedule.reduce((s, x) => s + x.amount, 0));
    assert.equal(q.totalInterest, q.totalPayable - p);
    for (const row of q.schedule) {
      assert.ok(Number.isInteger(row.amount) && row.amount > 0);
      assert.ok(row.interestPortion >= 0 && row.principalPortion >= 0);
    }
    // all but the last installment equal the quoted installment
    for (const row of q.schedule.slice(0, -1)) assert.equal(row.amount, q.monthlyInstallment);
    // last installment within a few shillings of the others
    assert.ok(Math.abs(q.schedule.at(-1)!.amount - q.monthlyInstallment) <= n + 1);
  }
});

test("interest is charged on the reducing balance", () => {
  const q = buildSchedule(100_000, 3, 12, "2026-02-15");
  assert.equal(q.schedule[0].interestPortion, 3_000);
  assert.equal(q.schedule[0].principalPortion, 7_046);
  assert.equal(q.schedule[1].interestPortion, Math.round((100_000 - 7_046) * 0.03));
  assert.ok(q.schedule[11].interestPortion < q.schedule[0].interestPortion);
  assert.equal(q.schedule[0].dueDate, "2026-02-15");
  assert.equal(q.schedule[11].dueDate, "2027-01-15");
});

test("payments clear the oldest installment first, interest before principal", () => {
  const q = buildSchedule(100_000, 3, 12, "2026-02-15");
  const pos = evaluateLoan(q, [{ amount: 5_000, paidOn: "2026-02-10" }], "2026-02-10");
  const first = pos.installments[0];
  assert.equal(first.paidInterest, 3_000);
  assert.equal(first.paidPrincipal, 2_000);
  assert.equal(first.outstanding, q.schedule[0].amount - 5_000);
  assert.equal(first.status, "due_next");
  assert.ok(first.partiallyPaid);
  assert.equal(pos.status, "active");
  assert.equal(pos.daysPastDue, 0);
});

test("missed installment puts the loan in arrears with correct days past due", () => {
  const q = buildSchedule(100_000, 3, 12, "2026-02-15");
  const pos = evaluateLoan(q, [], "2026-03-20");
  assert.equal(pos.status, "overdue");
  assert.equal(pos.installments[0].status, "overdue");
  assert.equal(pos.installments[1].status, "overdue");
  assert.equal(pos.arrearsAmount, q.schedule[0].amount + q.schedule[1].amount);
  assert.equal(pos.daysPastDue, daysBetween("2026-02-15", "2026-03-20"));
  assert.equal(pos.daysPastDue, 33);
  assert.equal(arrearsBucket(pos.daysPastDue), "31-60");
});

test("grace days delay arrears", () => {
  const q = buildSchedule(100_000, 3, 12, "2026-02-15");
  assert.equal(evaluateLoan(q, [], "2026-02-18", 5).status, "active");
  assert.equal(evaluateLoan(q, [], "2026-02-21", 5).status, "overdue");
});

test("due date itself is not late", () => {
  const q = buildSchedule(100_000, 3, 12, "2026-02-15");
  const pos = evaluateLoan(q, [], "2026-02-15");
  assert.equal(pos.status, "active");
  assert.equal(pos.installments[0].status, "due_next");
  assert.equal(pos.amountDueNow, q.schedule[0].amount);
});

test("catching up clears arrears", () => {
  const q = buildSchedule(100_000, 3, 12, "2026-02-15");
  const pos = evaluateLoan(
    q,
    [{ amount: q.schedule[0].amount + q.schedule[1].amount, paidOn: "2026-03-20" }],
    "2026-03-20",
  );
  assert.equal(pos.status, "active");
  assert.equal(pos.arrearsAmount, 0);
  assert.equal(pos.installmentsPaid, 2);
  assert.equal(pos.nextDueDate, "2026-04-15");
});

test("paying the full balance pays off the loan", () => {
  const q = buildSchedule(100_000, 3, 12, "2026-02-15");
  const pos = evaluateLoan(q, [{ amount: q.totalPayable, paidOn: "2026-06-01" }], "2026-06-01");
  assert.equal(pos.status, "paid_off");
  assert.equal(pos.remainingBalance, 0);
  assert.equal(pos.principalOutstanding, 0);
  assert.equal(pos.paidOffOn, "2026-06-01");
  assert.equal(pos.nextDueDate, null);
});

test("balances always reconcile", () => {
  const q = buildSchedule(1_350_000, 3.8, 12, "2026-09-15");
  const pays = [
    { amount: 100_000, paidOn: "2026-09-10" },
    { amount: 50_000, paidOn: "2026-10-01" },
    { amount: 333_333, paidOn: "2026-11-20" },
  ];
  const pos = evaluateLoan(q, pays, "2026-12-16");
  assert.equal(pos.amountPaid, 483_333);
  assert.equal(pos.remainingBalance, q.totalPayable - 483_333);
  assert.equal(pos.principalOutstanding + pos.interestOutstanding, pos.remainingBalance);
});

test("payment order is by date, not by entry order", () => {
  const q = buildSchedule(100_000, 3, 12, "2026-02-15");
  const a = evaluateLoan(q, [{ amount: 20_000, paidOn: "2026-03-01" }, { amount: 1_000, paidOn: "2026-02-01" }], "2026-03-01");
  const b = evaluateLoan(q, [{ amount: 1_000, paidOn: "2026-02-01" }, { amount: 20_000, paidOn: "2026-03-01" }], "2026-03-01");
  assert.deepEqual(a, b);
});

test("ltv and transitions", () => {
  assert.equal(ltvPercent(700_000, 1_000_000), 70);
  assert.equal(ltvPercent(1, 3), 33.3);
  assert.ok(canTransition("pending_approval", "active"));
  assert.ok(canTransition("pending_approval", "declined"));
  assert.ok(canTransition("overdue", "written_off"));
  assert.ok(!canTransition("declined", "active"));
  assert.ok(!canTransition("active", "paid_off"));
  assert.ok(!canTransition("paid_off", "active"));
});

test("invalid inputs are rejected", () => {
  assert.throws(() => buildSchedule(0, 3, 12, "2026-01-01"));
  assert.throws(() => buildSchedule(1000.5, 3, 12, "2026-01-01"));
  assert.throws(() => buildSchedule(1000, 3, 0, "2026-01-01"));
  assert.throws(() => buildSchedule(1000, -1, 12, "2026-01-01"));
});
