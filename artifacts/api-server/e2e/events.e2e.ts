/**
 * Vertical-slice test for loan events: API → outbox → RabbitMQ → collections-notification-service.
 *
 *   pnpm run test:events
 *
 * Needs, all pointing at the SAME disposable database:
 *   - the API running with RABBITMQ_URL set (API_URL, default http://localhost:8080/api)
 *   - the collections-notification-service running
 *   - DATABASE_URL in this process (to read the outbox and the notification jobs)
 * Optional: RABBITMQ_CONTAINER (default logbook-loans-rabbitmq) to run the broker-outage test,
 * which stops and starts that Docker container.
 *
 * These tests change data. They refuse to run unless the database host is local and the
 * database name contains "test".
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { pool } from "@workspace/db";

/** Runs a query on the API's MySQL database and returns the rows. */
const q = async (text: string, params: unknown[] = []) => (await pool.query(text, params))[0] as any[];

const API = process.env.API_URL ?? "http://localhost:8080/api";
const RABBIT = process.env.RABBITMQ_CONTAINER ?? "logbook-loans-rabbitmq";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const uniq = String(Date.now()).slice(-6);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");

class Client {
  cookie = "";
  async call(method: string, path: string, body?: unknown) {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text) : null };
  }
  get = (p: string) => this.call("GET", p);
  post = (p: string, b: unknown = {}) => this.call("POST", p, b);
  patch = (p: string, b: unknown) => this.call("PATCH", p, b);
  async login(email: string, password: string) {
    const r = await this.post("/auth/login", { email, password });
    assert.equal(r.status, 200, "login");
  }
}
const owner = new Client();
const manager = new Client();
const officer = new Client();
const ok = (r: { status: number; data: any }, status = 200) => assert.equal(r.status, status, JSON.stringify(r.data));

async function waitFor<T>(what: string, fn: () => Promise<T | null | undefined | false>, ms = 20_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v as T;
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(250);
  }
}

const outboxFor = async (aggregateType: string, aggregateId: number, eventType: string) =>
  (await q("select * from outbox_events where aggregate_type = ? and aggregate_id = ? and event_type = ?", [aggregateType, String(aggregateId), eventType]));
const jobsFor = async (eventId: string) => (await q("select * from notifications.notification_jobs where event_id = ?", [eventId]));

before(async () => {
  const u = new URL(process.env.DATABASE_URL ?? "mysql://missing");
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(u.hostname) && /test/i.test(u.pathname), "refusing to run: DATABASE_URL must be a local database whose name contains 'test'");
  await owner.login("owner@drivevault.test", "Owner2026!");
  await manager.login("manager@drivevault.test", "Manager2026!");
  await officer.login("officer@drivevault.test", "Officer2026!");
});
after(() => pool.end());

let loanId = 0;
let paymentId = 0;

test("a payment posted through the API becomes exactly one notification job, and only the API moves money", async () => {
  const loans = (await officer.get("/loans")).data as any[];
  const loan = loans.find((l) => ["active", "overdue"].includes(l.status) && l.remainingBalance > 5000);
  assert.ok(loan, "a payable loan in the demo data");
  loanId = loan.id;
  const before = (await officer.get(`/loans/${loanId}`)).data;

  const started = Date.now();
  const p = await officer.post("/payments", { loanId, amount: 1500, paymentMethod: "cash" });
  ok(p, 201);
  assert.ok(Date.now() - started < 3000, "the API answers without waiting for the broker");
  paymentId = p.data.id;

  // Committed atomically with the payment...
  const [row] = await outboxFor("payment", paymentId, "payment.recorded");
  assert.ok(row, "outbox row written with the payment");
  assert.deepEqual(Object.keys(row.payload).sort(), ["amount", "channel", "currency", "customerId", "loanId", "loanNumber", "paymentId"], "identifiers and amounts only");
  // ...published after commit, once the broker confirms...
  await waitFor("outbox row published", async () => (await q("select status from outbox_events where id = ?", [row.id]))[0]?.status === "published");
  // ...and consumed into exactly one job.
  const jobs = await waitFor("notification job", async () => {
    const j = await jobsFor(row.id);
    return j.length ? j : null;
  });
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].template, "payment_received");
  assert.equal(jobs[0].status, "PENDING", "queued, not delivered: no sender is configured");
  assert.equal(Number(jobs[0].loan_id), loanId);
  assert.equal(jobs[0].params.amount, 1500);

  // The ledger moved by exactly the API's payment, nothing more.
  const after = (await officer.get(`/loans/${loanId}`)).data;
  assert.equal(before.loan.remainingBalance - after.loan.remainingBalance, 1500);
  assert.equal(after.payments.length, before.payments.length + 1);
});

test("reversals and approvals emit their own events and jobs", async () => {
  ok(await manager.post(`/payments/${paymentId}/reverse`, { reason: "Events test reversal" }));
  const [rev] = await outboxFor("payment", paymentId, "payment.reversed");
  assert.ok(rev);
  const revJobs = await waitFor("reversal job", async () => {
    const j = await jobsFor(rev.id);
    return j.length ? j : null;
  });
  assert.equal(revJobs[0].template, "payment_reversed");

  // A fresh, fully documented application approved by a manager.
  const c = await owner.post("/customers", { fullName: "Events Test Borrower", email: `events${uniq}@mail.co.ke`, phone: `07${uniq}12`.slice(0, 10), nationalId: `8${uniq}`, location: "Nairobi" });
  ok(c, 201);
  for (const kind of ["national_id_front", "national_id_back"]) ok(await owner.post(`/customers/${c.data.id}/documents`, { kind, fileName: `${kind}.png`, mimeType: "image/png", dataBase64: PNG }), 201);
  ok(await owner.patch(`/customers/${c.data.id}`, { kycStatus: "verified" }));
  const v = await owner.post("/vehicles", { customerId: c.data.id, registrationNumber: `KDF${uniq.slice(0, 3)}E`, make: "Toyota", model: "Fielder", year: 2016, color: "Silver", chassisNumber: `NZE${uniq}E`, logbookNumber: `LB-E${uniq}`, valuationAmount: 1_000_000, logbookCustodyStatus: "in_vault" });
  ok(v, 201);
  const l = await officer.post("/loans", { customerId: c.data.id, vehicleId: v.data.id, principalAmount: 400_000, interestRateMonthly: 4, termMonths: 6 });
  ok(l, 201);
  assert.equal((await outboxFor("loan", l.data.id, "loan.approved")).length, 0, "no event while pending");
  ok(await manager.post(`/loans/${l.data.id}/approve`, {}));
  const [appr] = await outboxFor("loan", l.data.id, "loan.approved");
  assert.ok(appr);
  assert.equal(appr.payload.principalAmount, 400_000);
  const apprJobs = await waitFor("approval job", async () => {
    const j = await jobsFor(appr.id);
    return j.length ? j : null;
  });
  assert.equal(apprJobs[0].template, "loan_approved");
});

test("a failed change writes no event (the outbox rolls back with it)", async () => {
  const before = Number((await q("select count(*) as count from outbox_events"))[0].count);
  const r = await officer.post("/payments", { loanId, amount: 999_999_999, paymentMethod: "cash" });
  assert.equal(r.status, 400);
  const afterCount = Number((await q("select count(*) as count from outbox_events"))[0].count);
  assert.equal(afterCount, before);
});

test("broker outage: payments still succeed, events wait in the outbox, then publish once the broker is back", { skip: process.env.SKIP_BROKER_OUTAGE === "1" }, async () => {
  execFileSync("docker", ["stop", RABBIT], { stdio: "ignore" });
  try {
    const p = await officer.post("/payments", { loanId, amount: 700, paymentMethod: "cash" });
    ok(p, 201);
    const [row] = await outboxFor("payment", p.data.id, "payment.recorded");
    assert.ok(row);
    const failed = await waitFor("a failed publish attempt", async () => {
      const r = (await q("select status, attempts, last_error from outbox_events where id = ?", [row.id]))[0];
      return r.attempts > 0 ? r : null;
    });
    assert.equal(failed.status, "pending", "kept for retry");
    assert.ok(["broker_unavailable", "timeout", "nack"].includes(failed.last_error), failed.last_error);

    execFileSync("docker", ["start", RABBIT], { stdio: "ignore" });
    // Backoff after one failed attempt is a few seconds; allow for broker start-up too.
    await waitFor("outbox row published after recovery", async () => (await q("select status from outbox_events where id = ?", [row.id]))[0]?.status === "published", 90_000);
    const jobs = await waitFor("job after recovery", async () => {
      const j = await jobsFor(row.id);
      return j.length ? j : null;
    }, 90_000);
    assert.equal(jobs.length, 1);
  } finally {
    execFileSync("docker", ["start", RABBIT], { stdio: "ignore" });
  }
});

test("every published event has exactly one job (no duplicates anywhere)", async () => {
  await waitFor("outbox drained", async () => Number((await q("select count(*) as count from outbox_events where status = 'pending'"))[0].count) === 0, 60_000);
  await sleep(1500);
  const dupes = (await q("select event_id, count(*) from notifications.notification_jobs group by event_id having count(*) > 1"));
  assert.deepEqual(dupes, []);
  const missing = (await q("select o.id from outbox_events o left join notifications.notification_jobs j on j.event_id = o.id where o.status = 'published' and j.id is null"));
  assert.deepEqual(missing, [], "every published event produced a job");
});
