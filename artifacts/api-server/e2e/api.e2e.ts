/**
 * End-to-end API tests against a running server with freshly seeded demo data.
 *   pnpm --filter @workspace/api-server run test:e2e
 * Uses API_URL (default http://localhost:8080/api). These tests change data:
 * reset the database afterwards (see README).
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";

const API = process.env.API_URL ?? "http://localhost:8080/api";

class Client {
  cookie = "";
  constructor(readonly label: string) {}
  async call(method: string, path: string, body?: unknown) {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, data };
  }
  get = (p: string) => this.call("GET", p);
  post = (p: string, b: unknown = {}) => this.call("POST", p, b);
  patch = (p: string, b: unknown) => this.call("PATCH", p, b);
  put = (p: string, b: unknown) => this.call("PUT", p, b);
  del = (p: string) => this.call("DELETE", p);
  async login(email: string, password: string) {
    const r = await this.post("/auth/login", { email, password });
    assert.equal(r.status, 200, `${this.label} login: ${JSON.stringify(r.data)}`);
    return r.data;
  }
}

const anon = new Client("anon");
const owner = new Client("owner");
const manager = new Client("manager");
const manager2 = new Client("manager2");
const officer = new Client("officer");
const brian = new Client("brian");
const david = new Client("david");

const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
const tomorrow = new Date(Date.now() + 27 * 3600_000).toISOString().slice(0, 10);
const uniq = String(Date.now()).slice(-6);
const ok = (r: { status: number; data: any }, status = 200) => assert.equal(r.status, status, JSON.stringify(r.data));

before(async () => {
  await owner.login("owner@drivevault.test", "Owner2026!");
  await manager.login("manager@drivevault.test", "Manager2026!");
  await manager2.login("manager2@drivevault.test", "Manager2026!");
  await officer.login("officer@drivevault.test", "Officer2026!");
  await brian.login("brian.kamau@apexbuilders.co.ke", "Borrower2026!");
  await david.login("d.ochieng@riftlogistics.co.ke", "Borrower2026!");
});

/** Smallest valid PNG header: enough for the server's file-type check. */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");

async function loanByNumber(n: string) {
  const r = await manager.get(`/loans?search=${n}`);
  return r.data.find((l: any) => l.loanNumber === n);
}

test("unauthenticated requests are refused", async () => {
  for (const p of ["/loans", "/customers", "/payments", "/me/portal", "/dashboard/summary", "/reports/portfolio", "/users", "/settings"]) {
    assert.equal((await anon.get(p)).status, 401, p);
  }
  assert.equal((await anon.post("/payments", { loanId: 1, amount: 1, paymentMethod: "cash" })).status, 401);
});

test("sign-in: repeated wrong passwords lock that email for this connection, with rate-limit headers", async () => {
  const email = `lockout-${uniq}@example.test`;
  for (let i = 0; i < 5; i++) assert.equal((await anon.post("/auth/login", { email, password: "wrong-password-1" })).status, 401);
  const res = await fetch(`${API}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "wrong-password-1" }) });
  assert.equal(res.status, 429);
  assert.match(((await res.json()) as { error: string }).error, /Too many failed attempts/);
  assert.ok(res.headers.get("ratelimit-limit"), "per-address limit header present");
  // A different account from the same connection is not locked out.
  assert.equal((await anon.post("/auth/login", { email: `other-${email}`, password: "wrong-password-1" })).status, 401);
});

test("repayment behaviour is worked out from real payments; new applicants get a completion %", async () => {
  const list = (await officer.get("/customers")).data as Array<{ fullName: string; repayment: { score: number | null; verdict: string; onTimeRate: number | null; loans: { percentRepaid: number }[] }; application: { percent: number; stepsTotal: number } }>;
  const by = (n: string) => list.find((c) => c.fullName === n)!;
  const brianRow = by("Brian Kamau");
  assert.notEqual(brianRow.repayment.verdict, "no_history");
  assert.notEqual(brianRow.repayment.verdict, "eligible", "an overdue borrower is never eligible");
  assert.ok(brianRow.repayment.score !== null && brianRow.repayment.score >= 0 && brianRow.repayment.score <= 100);
  const amina = by("Amina Hassan");
  assert.ok(amina.repayment.loans.every((l) => l.percentRepaid >= 0 && l.percentRepaid <= 100));
  const grace = by("Grace Wambui");
  assert.equal(grace.repayment.verdict, "no_history");
  assert.equal(grace.repayment.score, null);
  assert.equal(grace.application.stepsTotal, 8);
  assert.ok(grace.application.percent > 0 && grace.application.percent < 100);
  const id = (list.find((c) => c.fullName === "Brian Kamau") as unknown as { id: number }).id;
  const detail = await officer.get(`/customers/${id}`);
  assert.equal(detail.data.repayment.verdict, brianRow.repayment.verdict);
  const loanId = detail.data.loans[0].id;
  assert.equal((await officer.get(`/loans/${loanId}`)).data.repayment.score, brianRow.repayment.score);
});

test("chat: messages stay unread until the other side opens the chat", async () => {
  const sent = await brian.post("/me/messages", { body: "Can I pay on Friday instead?" });
  assert.equal(sent.status, 201);
  const cid = sent.data.customerId;
  const staffView = await officer.get(`/customers/${cid}/messages`);
  assert.equal(staffView.status, 200);
  assert.ok(staffView.data.unread >= 1);
  assert.equal(staffView.data.messages.at(-1).body, "Can I pay on Friday instead?", "newest last");
  await officer.get(`/customers/${cid}`);
  assert.ok((await officer.get(`/customers/${cid}/messages`)).data.unread >= 1, "opening the page alone does not mark read");
  assert.equal((await officer.post(`/customers/${cid}/messages/read`, {})).status, 200);
  assert.equal((await officer.get(`/customers/${cid}/messages`)).data.unread, 0);
  const reply = await officer.post(`/customers/${cid}/contacts`, { kind: "message", body: "Friday is fine." });
  assert.equal(reply.status, 201);
  await brian.get("/me/portal");
  const mine = await brian.get("/me/messages");
  assert.equal(mine.data.unread, 1, "loading the portal does not mark the reply read");
  assert.equal(mine.data.messages.at(-1).createdByName, "DriveVault");
  await brian.post("/me/messages/read", {});
  const after = await officer.get(`/customers/${cid}/messages`);
  assert.ok(after.data.messages.at(-1).readAt, "staff see the read tick");
  assert.equal((await david.get(`/customers/${cid}/messages`)).status, 403, "borrowers cannot read other chats");
});

test("permissions: owner sees and changes what each person can do; the server enforces it", async () => {
  const me = (c: Client) => c.get("/auth/me").then((r) => r.data);
  const ownerMe = await me(owner);
  const officerMe = await me(officer);
  assert.equal(ownerMe.permissions.length, 18, "owner has every permission");
  assert.ok(officerMe.permissions.includes("loans.capture") && !officerMe.permissions.includes("loans.approve"));

  const overview = await owner.get("/permissions");
  ok(overview);
  assert.equal(overview.data.catalog.length, 18);
  assert.ok(overview.data.users.find((u: any) => u.userId === officerMe.id));
  assert.equal((await manager.get("/permissions")).status, 403, "only the owner manages permissions");

  // Give the officer the audit trail.
  assert.equal((await officer.get("/audit")).status, 403);
  const withAudit = [...officerMe.permissions, "audit.view"];
  ok(await owner.put(`/users/${officerMe.id}/permissions`, { permissions: withAudit }));
  ok(await officer.get("/audit"));
  assert.ok((await me(officer)).permissions.includes("audit.view"), "takes effect without signing in again");
  const row = (await owner.get("/permissions")).data.users.find((u: any) => u.userId === officerMe.id);
  assert.deepEqual(row.added, ["audit.view"]);

  // Take away recording payments from this officer only.
  ok(await owner.put(`/users/${officerMe.id}/permissions`, { permissions: withAudit.filter((k: string) => k !== "payments.record") }));
  const denied = await officer.post("/payments", { loanId: 1, amount: 1000, paymentMethod: "cash", referenceCode: `PERM${uniq}` });
  assert.equal(denied.status, 403);
  assert.match(denied.data.error, /Record payments/);

  // Back to the role's defaults.
  ok(await owner.put(`/users/${officerMe.id}/permissions`, { permissions: null }));
  assert.deepEqual((await me(officer)).permissions, officerMe.permissions);
  assert.equal((await officer.get("/audit")).status, 403);

  // Change a role default: officers lose reports, then get them back.
  const officerRole = overview.data.roles.officer;
  ok(await owner.put("/permissions/roles/officer", { permissions: officerRole.filter((k: string) => k !== "reports.view") }));
  assert.equal((await officer.get("/reports/portfolio")).status, 403);
  ok(await owner.put("/permissions/roles/officer", { permissions: officerRole }));
  ok(await officer.get("/reports/portfolio"));

  // Owner can't be locked out, and owner-only powers can't be handed out.
  assert.equal((await owner.put(`/users/${ownerMe.id}/permissions`, { permissions: [] })).status, 400);
  assert.equal((await owner.put("/permissions/roles/admin", { permissions: [] })).status, 400);
  assert.equal((await owner.put(`/users/${officerMe.id}/permissions`, { permissions: ["staff.manage"] })).status, 400);
  assert.equal((await owner.put("/permissions/roles/manager", { permissions: ["nonsense"] })).status, 400);

  const trail = (await owner.get("/audit?limit=200")).data;
  const events = (Array.isArray(trail) ? trail : trail.events ?? trail.items ?? []).filter((e: any) => /permissions_changed/.test(e.action));
  assert.ok(events.length >= 5, "every change is in the audit trail");
});

test("M-Pesa: owner connection settings keep secrets hidden and refuse bad callback addresses", async () => {
  const g = await owner.get("/gateway");
  ok(g);
  assert.equal(g.data.environment, "demo");
  assert.equal((await officer.get("/gateway")).status, 403, "only the owner sees the connection");
  assert.equal((await manager.put("/gateway", { environment: "sandbox" })).status, 403);

  const bad = await owner.put("/gateway", { publicBaseUrl: "https://mpesa.example.co.ke" });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /mpesa/);
  assert.equal((await owner.put("/gateway", { environment: "production", publicBaseUrl: "http://localhost:8080" })).status, 400);

  const secret = `TestSecret${uniq}xyz`;
  const saved = await owner.put("/gateway", { environment: "sandbox", shortcode: "174379", publicBaseUrl: "https://loans.example.co.ke", consumerKey: `TestKey${uniq}abcd`, consumerSecret: secret, passkey: `TestPass${uniq}0000` });
  ok(saved);
  assert.ok(saved.data.hasConsumerKey && saved.data.hasConsumerSecret && saved.data.hasPasskey);
  assert.equal(saved.data.consumerKeyHint, "abcd");
  assert.ok(!JSON.stringify(saved.data).includes(secret), "secrets are never sent back");
  for (const u of Object.values(saved.data.callbackUrls) as string[]) assert.ok(!/mpesa/i.test(u), u);
  assert.equal(saved.data.c2bNeedsRegistering, true);
  const trail = (await owner.get("/audit?limit=20")).data;
  assert.ok(!JSON.stringify(trail).includes(secret), "secrets never reach the audit trail");

  // Back to demo for the payment tests below; a blank secret keeps the saved one.
  const demo = await owner.put("/gateway", { environment: "demo", consumerSecret: "" });
  ok(demo);
  assert.ok(demo.data.hasConsumerSecret);
  const reg = await owner.post("/gateway/register-callbacks", {});
  ok(reg);
  assert.equal(reg.data.ok, true);
});

test("M-Pesa: borrower pays by prompt; callbacks are safe to repeat and post through the normal rules", async () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const urls = (await owner.get("/gateway")).data.callbackUrls;
  const hook = (url: string, body: unknown) => anon.call("POST", new URL(url).pathname.replace(/^\/api/, ""), body);

  const opts = await brian.get("/me/pay-options");
  ok(opts);
  assert.equal(opts.data.available, true);
  const loan = opts.data.loans[0];
  assert.ok(loan && loan.balance > 2000);
  assert.equal((await brian.post("/me/stk", { loanId: loan.loanId, amount: loan.balance + 1 })).status, 400, "more than the balance");
  assert.equal((await david.post("/me/stk", { loanId: loan.loanId, amount: 100 })).status, 400, "not someone else's loan");

  // First prompt: the borrower cancels it on their phone.
  const first = await brian.post("/me/stk", { loanId: loan.loanId, amount: 1000 });
  ok(first, 201);
  assert.equal(first.data.status, "pending");
  assert.equal((await brian.post("/me/stk", { loanId: loan.loanId, amount: 1000 })).status, 409, "one prompt at a time");
  const checkout = (await officer.get(`/stk/${first.data.id}`)).data.checkoutRequestId;
  assert.ok(checkout);
  ok(await hook(urls.stk, { Body: { stkCallback: { MerchantRequestID: "x", CheckoutRequestID: checkout, ResultCode: 1032, ResultDesc: "Request cancelled by user" } } }));
  assert.equal((await brian.get(`/me/stk/${first.data.id}`)).data.status, "cancelled");
  await sleep(2500); // the demo "PIN entered" arrives late and must be ignored
  assert.equal((await brian.get(`/me/stk/${first.data.id}`)).data.status, "cancelled");

  // Second prompt: paid.
  const before = (await officer.get(`/loans/${loan.loanId}`)).data.loan.remainingBalance;
  const second = await brian.post("/me/stk", { loanId: loan.loanId, amount: 1000 });
  ok(second, 201);
  let status = second.data;
  for (let i = 0; i < 20 && ["pending", "processing"].includes(status.status); i++) {
    await sleep(500);
    status = (await brian.get(`/me/stk/${second.data.id}`)).data;
  }
  assert.equal(status.status, "paid");
  assert.match(status.receipt, /^[A-Z0-9]{10}$/);
  const after = (await officer.get(`/loans/${loan.loanId}`)).data.loan.remainingBalance;
  assert.equal(before - after, 1000, "balance went down by exactly the amount");

  // Safaricom repeats the same success: nothing is posted twice.
  const checkout2 = (await officer.get(`/stk/${second.data.id}`)).data.checkoutRequestId;
  const repeat = { Body: { stkCallback: { CheckoutRequestID: checkout2, ResultCode: 0, CallbackMetadata: { Item: [{ Name: "Amount", Value: 1000 }, { Name: "MpesaReceiptNumber", Value: status.receipt }] } } } };
  ok(await hook(urls.stk, repeat));
  const posted = (await officer.get(`/payments?loanId=${loan.loanId}`)).data.filter((p: any) => p.referenceCode === status.receipt);
  assert.equal(posted.length, 1);
  assert.equal((await officer.get(`/loans/${loan.loanId}`)).data.loan.remainingBalance, after);

  // Wrong secret in the address: refused.
  assert.equal((await anon.call("POST", "/hooks/pay/not-the-token/stk", repeat)).status, 403);
});

test("M-Pesa: paybill payments post by loan number, repeats are ignored, unknown accounts wait for staff", async () => {
  const urls = (await owner.get("/gateway")).data.callbackUrls;
  const hook = (url: string, body: unknown) => anon.call("POST", new URL(url).pathname.replace(/^\/api/, ""), body);
  const loan = (await brian.get("/me/pay-options")).data.loans[0];

  assert.equal((await hook(urls.validation, { BillRefNumber: "NOPE", TransAmount: "100" })).data.ResultCode, "C2B00012");
  assert.equal((await hook(urls.validation, { BillRefNumber: loan.loanNumber, TransAmount: "100" })).data.ResultCode, 0);
  assert.equal((await hook(urls.validation, { BillRefNumber: loan.loanNumber, TransAmount: String(loan.balance + 5) })).data.ResultCode, "C2B00013");

  const before = (await officer.get(`/loans/${loan.loanId}`)).data.loan.remainingBalance;
  const transId = `TC${uniq}AB`.slice(0, 10).toUpperCase();
  const c2b = { TransactionType: "Pay Bill", TransID: transId, TransTime: "20261216101500", TransAmount: "500.00", BusinessShortCode: "522418", BillRefNumber: loan.loanNumber.toLowerCase().replace(/-/g, " "), MSISDN: "254712345678", FirstName: "Brian" };
  const r1 = await hook(urls.confirmation, c2b);
  ok(r1);
  assert.equal(r1.data.ResultCode, 0);
  ok(await hook(urls.confirmation, c2b));
  assert.equal(before - (await officer.get(`/loans/${loan.loanId}`)).data.loan.remainingBalance, 500, "posted once");

  const stray = { ...c2b, TransID: `TU${uniq}CD`.slice(0, 10).toUpperCase(), BillRefNumber: "wrong account", TransAmount: "300" };
  ok(await hook(urls.confirmation, stray));
  const inbox = await officer.get("/gateway/receipts");
  ok(inbox);
  const row = inbox.data.receipts.find((x: any) => x.transId === stray.TransID);
  assert.equal(row.status, "unmatched");
  assert.ok(!JSON.stringify(row).includes("254712345678"), "phone is masked");
  const assigned = await officer.post(`/gateway/receipts/${row.id}/assign`, { loanId: loan.loanId });
  ok(assigned);
  assert.equal(assigned.data.status, "resolved");
  assert.equal((await officer.post(`/gateway/receipts/${row.id}/assign`, { loanId: loan.loanId })).status, 400, "can't be posted twice");
  assert.equal(before - (await officer.get(`/loans/${loan.loanId}`)).data.loan.remainingBalance, 800);
});

test("wrong password is refused and repeated failures lock the account", async () => {
  const c = new Client("bad");
  assert.equal((await c.post("/auth/login", { email: "officer@drivevault.test", password: "nope" })).status, 401);
  const email = `ghost${uniq}@example.com`;
  for (let i = 0; i < 5; i++) assert.equal((await c.post("/auth/login", { email, password: "x" })).status, 401);
  const r = await c.post("/auth/login", { email, password: "x" });
  assert.equal(r.status, 429);
  assert.match(r.data.error, /Try again/);
});

test("borrowers only see their own account", async () => {
  assert.equal((await brian.get("/loans")).status, 403);
  assert.equal((await brian.get("/customers")).status, 403);
  assert.equal((await brian.get("/customers/1/portal")).status, 403);
  assert.equal((await brian.get("/payments")).status, 403);
  const p = await brian.get("/me/portal");
  ok(p);
  assert.equal(p.data.customer.fullName, "Brian Kamau");
  assert.ok(p.data.loans.every((l: any) => l.customerId === p.data.customer.id));
  assert.ok(p.data.arrearsAmount > 0, "Brian is in arrears");
  assert.equal(p.data.loans[0].status, "overdue");
  assert.ok(p.data.amountDueNow >= p.data.arrearsAmount);
  // staff-only actions
  assert.equal((await brian.post("/payments", { loanId: p.data.loans[0].id, amount: 1000, paymentMethod: "cash" })).status, 403);
  // someone else's loan
  const davidLoan = await loanByNumber("LN-2026-0118");
  assert.equal((await brian.post("/me/payments", { loanId: davidLoan.id, amount: 1000, paymentMethod: "mpesa", referenceCode: "QWERTY1234" })).status, 404);
});

test("borrower-reported payment is pending until staff confirm it", async () => {
  const before = await brian.get("/me/portal");
  const loan = before.data.loans[0];
  const ref = `QA${uniq}XY`.slice(0, 10).padEnd(10, "Z");
  const r = await brian.post("/me/payments", { loanId: loan.id, amount: 10_000, paymentMethod: "mpesa", referenceCode: ref });
  ok(r, 201);
  assert.equal(r.data.status, "pending");
  const mid = await brian.get("/me/portal");
  assert.equal(mid.data.totalOutstanding, before.data.totalOutstanding, "pending does not change balance");
  // the same code cannot be used twice
  assert.equal((await brian.post("/me/payments", { loanId: loan.id, amount: 10_000, paymentMethod: "mpesa", referenceCode: ref })).status, 409);
  const c = await officer.post(`/payments/${r.data.id}/confirm`);
  ok(c);
  assert.equal(c.data.status, "completed");
  const after = await brian.get("/me/portal");
  assert.equal(after.data.totalOutstanding, before.data.totalOutstanding - 10_000);
  assert.equal((await officer.post(`/payments/${r.data.id}/confirm`)).status, 400);
});

test("staff can reject a reported payment that never arrived", async () => {
  const pend = await officer.get("/payments?status=pending");
  ok(pend);
  const seeded = pend.data.find((p: any) => p.referenceCode === "SLK4P9QW2E");
  assert.ok(seeded);
  assert.equal((await officer.post(`/payments/${seeded.id}/reject`, { reason: "x" })).status, 400, "reason too short");
  const r = await officer.post(`/payments/${seeded.id}/reject`, { reason: "Not on M-Pesa statement" });
  ok(r);
  assert.equal(r.data.status, "rejected");
});

let newCustomerId = 0;
let newVehicleId = 0;
let newLoanId = 0;

test("onboarding validates and normalises borrower and vehicle details", async () => {
  const bad = await officer.post("/customers", { fullName: "Test Borrower", email: "not-an-email", phone: "0712345678", nationalId: "12345678", location: "Nairobi" });
  assert.equal(bad.status, 400);
  const badPhone = await officer.post("/customers", { fullName: "Test Borrower", email: `t${uniq}@mail.co.ke`, phone: "12345", nationalId: `9${uniq}`, location: "Nairobi" });
  assert.equal(badPhone.status, 400);
  const c = await officer.post("/customers", { fullName: "Test Borrower", email: `T${uniq}@Mail.co.ke`, phone: "0712 345 678", nationalId: `9${uniq}`, location: "Nairobi" });
  ok(c, 201);
  assert.equal(c.data.phone, "+254 712 345 678");
  assert.equal(c.data.email, `t${uniq}@mail.co.ke`);
  assert.equal(c.data.kycStatus, "pending");
  newCustomerId = c.data.id;
  const dupId = await officer.post("/customers", { fullName: "Copy", email: `copy${uniq}@mail.co.ke`, phone: "0712345679", nationalId: `9${uniq}`, location: "Nairobi" });
  assert.equal(dupId.status, 409);
  assert.match(dupId.data.error, /Test Borrower/);

  const v = await officer.post("/vehicles", { customerId: newCustomerId, registrationNumber: `kde${uniq.slice(0, 3)}q`, make: "Toyota", model: "Axio", year: 2015, color: "White", chassisNumber: `NZE${uniq}A`, logbookNumber: `LB-${uniq}`, valuationAmount: 1_000_000, logbookCustodyStatus: "in_vault" });
  ok(v, 201);
  assert.equal(v.data.registrationNumber, `KDE ${uniq.slice(0, 3)}Q`);
  assert.equal(v.data.logbookCustodyStatus, "pending_verification", "officers cannot self-certify the vault");
  newVehicleId = v.data.id;
  const dup = await officer.post("/vehicles", { customerId: newCustomerId, registrationNumber: `KDE ${uniq.slice(0, 3)}Q`, make: "Toyota", model: "Axio", year: 2015, color: "White", chassisNumber: "OTHER12345", logbookNumber: "LB-OTHER", valuationAmount: 1_000_000 });
  assert.equal(dup.status, 409);
  assert.equal((await officer.post("/vehicles", { customerId: newCustomerId, registrationNumber: "KDE 001Z", make: "Toyota", model: "Axio", year: 2099, color: "White", chassisNumber: "FUTURE1234", logbookNumber: "LB-FUT", valuationAmount: 1_000_000 })).status, 400);
});

test("applications respect lending policy and one loan per logbook", async () => {
  const tooHigh = await officer.post("/loans", { customerId: newCustomerId, vehicleId: newVehicleId, principalAmount: 800_000, interestRateMonthly: 4, termMonths: 12 });
  assert.equal(tooHigh.status, 400);
  assert.match(tooHigh.data.error, /70%/);
  assert.equal((await officer.post("/loans", { customerId: newCustomerId, vehicleId: newVehicleId, principalAmount: 500_000, interestRateMonthly: 25, termMonths: 12 })).status, 400);
  assert.equal((await officer.post("/loans", { customerId: newCustomerId, vehicleId: newVehicleId, principalAmount: 500_000, interestRateMonthly: 4, termMonths: 99 })).status, 400);
  const otherVehicle = (await officer.get("/vehicles")).data.find((v: any) => v.customerId !== newCustomerId);
  assert.equal((await officer.post("/loans", { customerId: newCustomerId, vehicleId: otherVehicle.id, principalAmount: 100_000, interestRateMonthly: 4, termMonths: 12 })).status, 400);

  const l = await officer.post("/loans", { customerId: newCustomerId, vehicleId: newVehicleId, principalAmount: 500_000, interestRateMonthly: 4, termMonths: 12, purpose: "Stock" });
  ok(l, 201);
  assert.equal(l.data.status, "pending_approval");
  assert.match(l.data.loanNumber, /^LN-\d{4}-\d{4}$/);
  assert.equal(l.data.createdByName, "Peter Mwangi");
  newLoanId = l.data.id;
  const again = await officer.post("/loans", { customerId: newCustomerId, vehicleId: newVehicleId, principalAmount: 300_000, interestRateMonthly: 4, termMonths: 12 });
  assert.equal(again.status, 409);
});

test("approval needs a manager, verified KYC and the logbook in the vault", async () => {
  assert.equal((await officer.post(`/loans/${newLoanId}/approve`, {})).status, 403);
  const d = await manager.get(`/loans/${newLoanId}`);
  ok(d);
  assert.ok(d.data.blockers.some((b: string) => /KYC/.test(b)));
  assert.ok(d.data.blockers.some((b: string) => /logbook/i.test(b)));
  assert.ok(!d.data.allowedActions.includes("approve"));
  assert.equal(d.data.schedule.length, 12, "indicative schedule shown before approval");
  const blocked = await manager.post(`/loans/${newLoanId}/approve`, {});
  assert.equal(blocked.status, 400);

  assert.equal((await officer.patch(`/customers/${newCustomerId}`, { kycStatus: "verified" })).status, 403, "officers cannot sign off their own KYC");
  assert.equal((await officer.patch(`/customers/${newCustomerId}`, { creditScore: 800 })).status, 403, "officers cannot set credit scores");
  ok(await officer.patch(`/customers/${newCustomerId}`, { location: "Thika" }));
  const early = await manager.patch(`/customers/${newCustomerId}`, { kycStatus: "verified" });
  assert.equal(early.status, 400, "KYC needs the ID on file first");
  assert.match(early.data.error, /National ID/);
  for (const kind of ["national_id_front", "national_id_back"]) {
    const d = await officer.post(`/customers/${newCustomerId}/documents`, { kind, fileName: `${kind}.png`, mimeType: "image/png", dataBase64: PNG });
    ok(d, 201);
    assert.equal(d.data.status, "pending", "an officer's upload waits for a second check");
    assert.equal((await officer.patch(`/documents/${d.data.id}`, { status: "accepted" })).status, 403, "cannot check your own upload");
    ok(await manager.patch(`/documents/${d.data.id}`, { status: "accepted" }));
  }
  ok(await manager.patch(`/customers/${newCustomerId}`, { kycStatus: "verified" }));
  ok(await officer.patch(`/vehicles/${newVehicleId}`, { logbookCustodyStatus: "in_vault" }));
  assert.equal((await manager.post(`/loans/${newLoanId}/approve`, { disbursedOn: tomorrow })).status, 400, "future disbursement");
  const a = await manager.post(`/loans/${newLoanId}/approve`, { notes: "Docs verified" });
  ok(a);
  assert.equal(a.data.status, "active");
  assert.equal(a.data.approvedByName, "Achieng Otieno");
  assert.equal(a.data.logbookCustodyStatus, "under_lien");
  const det = await manager.get(`/loans/${newLoanId}`);
  const sched = det.data.schedule;
  assert.equal(sched.length, 12);
  assert.equal(sched.reduce((s: number, r: any) => s + r.principalPortion, 0), 500_000);
  assert.equal(sched.reduce((s: number, r: any) => s + r.amount, 0), det.data.loan.totalPayable);
  assert.equal(sched[0].interestPortion, 20_000, "4% of 500,000 in month one");
  assert.equal((await manager.post(`/loans/${newLoanId}/approve`, {})).status, 400, "cannot approve twice");
});

test("logbook cannot be released while a loan is open", async () => {
  assert.equal((await manager.patch(`/vehicles/${newVehicleId}`, { logbookCustodyStatus: "released" })).status, 400);
  assert.equal((await officer.patch(`/vehicles/${newVehicleId}`, { logbookCustodyStatus: "pending_verification" })).status, 400);
});

test("payments are validated, never exceed the balance and pay the loan off", async () => {
  const loan = (await manager.get(`/loans/${newLoanId}`)).data.loan;
  const base = { loanId: newLoanId, paymentMethod: "mpesa" };
  assert.equal((await officer.post("/payments", { ...base, amount: loan.remainingBalance + 1, referenceCode: `OV${uniq}AA` })).status, 400);
  assert.equal((await officer.post("/payments", { ...base, amount: 1000, referenceCode: "SHORT" })).status, 400);
  assert.equal((await officer.post("/payments", { ...base, amount: 1000 })).status, 400, "M-Pesa code required");
  assert.equal((await officer.post("/payments", { ...base, amount: 1000, referenceCode: `FU${uniq}AA`, paidOn: tomorrow })).status, 400);
  assert.equal((await officer.post("/payments", { ...base, amount: 100.5, referenceCode: `FR${uniq}AA` })).status, 400);

  const cash = await officer.post("/payments", { loanId: newLoanId, amount: loan.monthlyInstallment, paymentMethod: "cash" });
  ok(cash, 201);
  assert.match(cash.data.referenceCode, /^CSH-\d{8}-\d{4}$/);
  assert.equal(cash.data.recordedByName, "Peter Mwangi");
  const mid = (await manager.get(`/loans/${newLoanId}`)).data;
  assert.equal(mid.loan.amountPaid, loan.monthlyInstallment);
  assert.equal(mid.schedule[0].status, "paid");
  assert.equal(mid.loan.remainingBalance, loan.totalPayable - loan.monthlyInstallment);

  // Two simultaneous payments that together exceed the balance: only one may land.
  const rest = mid.loan.remainingBalance;
  const [x, y] = await Promise.all([
    officer.post("/payments", { loanId: newLoanId, amount: rest, paymentMethod: "bank_transfer", referenceCode: `RACE-A-${uniq}` }),
    officer.post("/payments", { loanId: newLoanId, amount: rest, paymentMethod: "bank_transfer", referenceCode: `RACE-B-${uniq}` }),
  ]);
  assert.deepEqual([x.status, y.status].sort(), [201, 400]);
  const paid = (await manager.get(`/loans/${newLoanId}`)).data.loan;
  assert.equal(paid.status, "paid_off");
  assert.equal(paid.remainingBalance, 0);
  assert.equal(paid.principalOutstanding, 0);
  assert.ok(paid.closedAt);
  assert.equal((await officer.post("/payments", { loanId: newLoanId, amount: 1, paymentMethod: "cash" })).status, 400);
});

test("only managers reverse payments and reversal reopens the loan", async () => {
  const pays = (await manager.get(`/payments?loanId=${newLoanId}`)).data.filter((p: any) => p.status === "completed");
  const last = pays.find((p: any) => p.paymentMethod === "bank_transfer");
  assert.equal((await officer.post(`/payments/${last.id}/reverse`, { reason: "Bounced cheque" })).status, 403);
  const r = await manager.post(`/payments/${last.id}/reverse`, { reason: "Bank recalled the transfer" });
  ok(r);
  assert.equal(r.data.status, "reversed");
  assert.equal(r.data.reversalReason, "Bank recalled the transfer");
  const loan = (await manager.get(`/loans/${newLoanId}`)).data.loan;
  assert.equal(loan.status, "active");
  assert.equal(loan.remainingBalance, last.amount);
  assert.equal(loan.closedAt, null);
  assert.equal((await manager.post(`/payments/${last.id}/reverse`, { reason: "again" })).status, 400);
});

test("paid-off logbook can be released by a manager only", async () => {
  const loan = (await manager.get(`/loans/${newLoanId}`)).data.loan;
  ok(await officer.post("/payments", { loanId: newLoanId, amount: loan.remainingBalance, paymentMethod: "bank_transfer", referenceCode: `FINAL-${uniq}` }), 201);
  assert.equal((await officer.patch(`/vehicles/${newVehicleId}`, { logbookCustodyStatus: "released" })).status, 403);
  const rel = await manager.patch(`/vehicles/${newVehicleId}`, { logbookCustodyStatus: "released" });
  ok(rel);
  assert.equal(rel.data.logbookCustodyStatus, "released");
});

test("four-eyes rule: a manager cannot approve their own capture", async () => {
  assert.equal((await manager.post("/customers", { fullName: "Four Eyes", email: `fe${uniq}@mail.co.ke`, phone: "0722000111", nationalId: `8${uniq}`, location: "Thika", kycStatus: "verified" })).status, 400, "cannot be born verified");
  const c = await manager.post("/customers", { fullName: "Four Eyes", email: `fe${uniq}@mail.co.ke`, phone: "0722000111", nationalId: `8${uniq}`, location: "Thika" });
  ok(c, 201);
  for (const kind of ["national_id_front", "national_id_back"]) {
    const d = await manager.post(`/customers/${c.data.id}/documents`, { kind, fileName: "id.png", mimeType: "image/png", dataBase64: PNG });
    ok(d, 201);
    assert.equal(d.data.status, "accepted", "a manager's own upload counts as checked");
  }
  ok(await manager.patch(`/customers/${c.data.id}`, { kycStatus: "verified" }));
  const v = await manager.post("/vehicles", { customerId: c.data.id, registrationNumber: `KDB ${uniq.slice(0, 3)}F`, make: "Nissan", model: "Note", year: 2017, color: "Blue", chassisNumber: `E12${uniq}X`, logbookNumber: `LB-FE-${uniq}`, valuationAmount: 900_000, logbookCustodyStatus: "in_vault" });
  ok(v, 201);
  assert.equal(v.data.logbookCustodyStatus, "in_vault", "managers may lodge directly");
  const l = await manager.post("/loans", { customerId: c.data.id, vehicleId: v.data.id, principalAmount: 400_000, interestRateMonthly: 4, termMonths: 6, approveNow: true });
  ok(l, 201);
  assert.equal(l.data.status, "pending_approval", "manager's own approveNow stays pending");
  const self = await manager.post(`/loans/${l.data.id}/approve`, {});
  assert.equal(self.status, 403);
  ok(await manager2.post(`/loans/${l.data.id}/approve`, {}));
});

test("declines need a reason and are final", async () => {
  const faith = await loanByNumber("LN-2026-0164");
  assert.equal((await officer.post(`/loans/${faith.id}/decline`, { reason: "No docs" })).status, 403);
  assert.equal((await manager.post(`/loans/${faith.id}/decline`, { reason: "" })).status, 400);
  const d = await manager.post(`/loans/${faith.id}/decline`, { reason: "Logbook search shows a prior lien" });
  ok(d);
  assert.equal(d.data.status, "declined");
  assert.equal(d.data.decisionReason, "Logbook search shows a prior lien");
  assert.equal((await manager.post(`/loans/${faith.id}/approve`, {})).status, 400);
  // vehicle freed for a new application
  const again = await officer.post("/loans", { customerId: faith.customerId, vehicleId: faith.vehicleId, principalAmount: 500_000, interestRateMonthly: 4, termMonths: 6 });
  ok(again, 201);
});

test("write-off by a manager; recoveries still post", async () => {
  const b = await loanByNumber("LN-2026-0129");
  assert.equal((await officer.post(`/loans/${b.id}/write-off`, { reason: "Unreachable" })).status, 403);
  const w = await manager.post(`/loans/${b.id}/write-off`, { reason: "Borrower absconded; vehicle not traced" });
  ok(w);
  assert.equal(w.data.status, "written_off");
  const rec = await officer.post("/payments", { loanId: b.id, amount: 50_000, paymentMethod: "cash", notes: "Recovery" });
  ok(rec, 201);
  const after = await loanByNumber("LN-2026-0129");
  assert.equal(after.status, "written_off");
  assert.equal(after.remainingBalance, w.data.remainingBalance - 50_000);
  const rel = await manager.patch(`/vehicles/${after.vehicleId}`, { logbookCustodyStatus: "released" });
  assert.equal(rel.status, 400, "a written-off loan still holds its logbook");
  assert.match(rel.data.error, /written off/);
});

test("user administration is admin-only and safe", async () => {
  assert.equal((await officer.get("/users")).status, 403);
  assert.equal((await manager.get("/users")).status, 403);
  ok(await owner.get("/users"));
  assert.equal((await owner.post("/users", { email: `new${uniq}@drivevault.test`, fullName: "New Officer", role: "officer", password: "short" })).status, 400);
  assert.equal((await owner.post("/users", { email: `new${uniq}@drivevault.test`, fullName: "New Officer", role: "officer", password: "longpassword" })).status, 400, "needs digits");
  const u = await owner.post("/users", { email: `new${uniq}@drivevault.test`, fullName: "New Officer", role: "officer", password: "Temp12345" });
  ok(u, 201);
  assert.equal(u.data.mustChangePassword, true);
  assert.equal((await owner.post("/users", { email: `NEW${uniq}@drivevault.test`, fullName: "Dup", role: "officer", password: "Temp12345" })).status, 409);

  const nu = new Client("new");
  await nu.login(`new${uniq}@drivevault.test`, "Temp12345");
  assert.equal((await nu.get("/loans")).status, 403, "must change password first");
  assert.equal((await nu.post("/auth/change-password", { currentPassword: "wrong", newPassword: "Better12345" })).status, 400);
  ok(await nu.post("/auth/change-password", { currentPassword: "Temp12345", newPassword: "Better12345" }));
  ok(await nu.get("/loans"));

  ok(await owner.patch(`/users/${u.data.id}`, { active: false }));
  assert.equal((await nu.get("/loans")).status, 401, "disabled user's session ends");
  assert.equal((await new Client("x").post("/auth/login", { email: `new${uniq}@drivevault.test`, password: "Better12345" })).status, 403);

  const me = (await owner.get("/auth/me")).data;
  assert.equal((await owner.patch(`/users/${me.id}`, { active: false })).status, 400);
});

test("borrower portal access with forced password change", async () => {
  const joseph = (await officer.get("/customers?search=Joseph")).data[0];
  assert.equal(joseph.hasPortalLogin, false);
  const g = await officer.post(`/customers/${joseph.id}/portal-access`, { password: "Welcome2026" });
  ok(g);
  assert.equal(g.data.role, "borrower");
  const j = new Client("joseph");
  await j.login(joseph.email, "Welcome2026");
  assert.equal((await j.get("/me/portal")).status, 403);
  ok(await j.post("/auth/change-password", { currentPassword: "Welcome2026", newPassword: "MyOwnPass9" }));
  const p = await j.get("/me/portal");
  ok(p);
  assert.equal(p.data.customer.id, joseph.id);
  assert.equal(p.data.paybillNumber, "522418");
  // borrower applies online at the default policy rate
  const veh = p.data.vehicles[0];
  const app = await j.post("/me/applications", { vehicleId: veh.id, principalAmount: 300_000, termMonths: 6, purpose: "Stock" });
  assert.equal(app.status, 409, "Fielder already has a pending application");
});

test("settings are admin-only and validated", async () => {
  assert.equal((await officer.patch("/settings", { maxLtvPercent: 90 })).status, 403);
  assert.equal((await owner.patch("/settings", { minPrincipal: 5_000_000, maxPrincipal: 1_000_000 })).status, 400);
  const s = await owner.patch("/settings", { graceDays: 3 });
  ok(s);
  assert.equal(s.data.graceDays, 3);
  ok(await owner.patch("/settings", { graceDays: 0 }));
  ok(await brian.get("/settings"));
});

test("customers with loan history cannot be deleted", async () => {
  const wanjiku = (await officer.get("/customers?search=Wanjiku")).data[0];
  assert.equal((await officer.del(`/customers/${wanjiku.id}`)).status, 403);
  assert.equal((await owner.del(`/customers/${wanjiku.id}`)).status, 400);
  const temp = await officer.post("/customers", { fullName: "Delete Me", email: `del${uniq}@mail.co.ke`, phone: "0733000222", nationalId: `7${uniq}`, location: "Nakuru" });
  ok(await owner.del(`/customers/${temp.data.id}`));
});

test("reports reconcile and are role-gated", async () => {
  const p = await officer.get("/reports/portfolio");
  ok(p);
  const sum = (k: string) => p.data.aging.reduce((s: number, b: any) => s + b[k], 0);
  assert.equal(sum("principalOutstanding"), p.data.principalOutstanding);
  assert.equal(sum("loanCount"), p.data.openLoans);
  assert.equal(p.data.loans.length, p.data.openLoans);
  assert.equal(p.data.loans.reduce((s: number, l: any) => s + l.balance, 0), p.data.balance);
  assert.ok(Math.abs(p.data.aging.reduce((s: number, b: any) => s + b.sharePercent, 0) - 100) < 0.6);

  const past = await officer.get("/reports/portfolio?asOf=2026-09-30");
  ok(past);
  assert.equal(past.data.asOf, "2026-09-30");
  assert.equal((await officer.get(`/reports/portfolio?asOf=${tomorrow}`)).status, 400);

  const from = `${today.slice(0, 4)}-01-01`;
  const c = await officer.get(`/reports/collections?from=${from}&to=${today}`);
  ok(c);
  assert.equal(c.data.byMethod.reduce((s: number, m: any) => s + m.amount, 0), c.data.collected);
  assert.equal(c.data.daily.reduce((s: number, d: any) => s + d.collected, 0), c.data.collected);
  assert.equal(c.data.daily.reduce((s: number, d: any) => s + d.expected, 0), c.data.expected);
  assert.equal((await officer.get(`/reports/collections?from=${today}&to=${from}`)).status, 400);

  const d = await officer.get(`/reports/disbursements?from=${from}&to=${today}`);
  ok(d);
  assert.equal(d.data.loans.reduce((s: number, l: any) => s + l.principalAmount, 0), d.data.principal);

  assert.equal((await officer.get("/audit")).status, 403);
  const a = await manager.get("/audit?limit=1000");
  ok(a);
  assert.ok(a.data.some((e: any) => e.action === "payment_reversed"));
  assert.ok(a.data.some((e: any) => e.action === "loan_written_off"));
  assert.ok(a.data.some((e: any) => e.action === "login_failed"), "failed sign-ins on real accounts are audited");
  const dash = await officer.get("/dashboard/summary");
  assert.ok(!dash.data.recentActivity.some((e: any) => /login|password|user_/.test(e.action)), "overview feed has no account events");
});

test("every loan's stored balance reconciles with its payments", async () => {
  const loans = (await manager.get("/loans")).data;
  const pays = (await manager.get("/payments")).data;
  for (const l of loans) {
    const completed = pays.filter((p: any) => p.loanId === l.id && p.status === "completed").reduce((s: number, p: any) => s + p.amount, 0);
    if (l.status === "pending_approval" || l.status === "declined") {
      assert.equal(completed, 0, l.loanNumber);
      continue;
    }
    assert.equal(l.amountPaid, completed, `${l.loanNumber} paid`);
    assert.equal(l.remainingBalance, l.totalPayable - completed, `${l.loanNumber} balance`);
    assert.ok(l.principalOutstanding <= l.remainingBalance);
  }
  const dash = await manager.get("/dashboard/summary");
  ok(dash);
  const open = loans.filter((l: any) => l.status === "active" || l.status === "overdue");
  assert.equal(dash.data.totalOutstanding, open.reduce((s: number, l: any) => s + l.remainingBalance, 0));
  assert.equal(dash.data.totalCollected, pays.filter((p: any) => p.status === "completed").reduce((s: number, p: any) => s + p.amount, 0));
});

test("logout ends the session", async () => {
  const c = new Client("tmp");
  await c.login("officer@drivevault.test", "Officer2026!");
  ok(await c.post("/auth/logout"));
  assert.equal((await c.get("/auth/me")).status, 401);
});

test("self sign-up: borrower registers, uploads, staff review and contact, then approval", async () => {
  const info = await anon.get("/auth/signup-info");
  ok(info);
  assert.equal(info.data.enabled, true);
  const g = new Client("signup");
  const base = {
    fullName: "Online Applicant", email: `online${uniq}@example.co.ke`, phone: "0713000555", nationalId: `5${uniq}`, location: "Ruiru",
    occupation: "Caterer", monthlyIncome: 120000, password: "Signup2026x", acceptTerms: true,
    vehicle: { registrationNumber: `KDN ${uniq.slice(0, 3)}S`, make: "Toyota", model: "Axio", year: 2017, color: "White", chassisNumber: `NZE${uniq}S`, logbookNumber: `LB-SU-${uniq}`, estimatedValue: 1_500_000 },
    need: { principalAmount: 600_000, termMonths: 12, purpose: "Catering equipment" },
  };
  assert.equal((await g.post("/auth/register", { ...base, acceptTerms: false })).status, 400);
  assert.equal((await g.post("/auth/register", { ...base, password: "short" })).status, 400);
  assert.equal((await g.post("/auth/register", { ...base, email: "brian.kamau@apexbuilders.co.ke" })).status, 409, "existing borrower");
  const r = await g.post("/auth/register", base);
  ok(r, 201);
  assert.equal(r.data.role, "borrower");
  const me = await g.get("/me/portal");
  ok(me);
  assert.equal(me.data.customer.source, "self_signup");
  assert.equal(me.data.customer.kycStatus, "pending");
  assert.equal(me.data.vehicles[0].valuationConfirmed, false);
  assert.equal(me.data.vehicles[0].logbookCustodyStatus, "pending_verification");
  assert.equal(me.data.loans[0].status, "pending_approval");
  assert.deepEqual(me.data.missingDocuments, ["national_id_front", "national_id_back", "logbook"]);
  const customerId = me.data.customer.id;
  const vehicleId = me.data.vehicles[0].id;
  const loanId = me.data.loans[0].id;

  assert.equal((await g.post("/me/documents", { kind: "logbook", fileName: "x.png", mimeType: "image/png", dataBase64: Buffer.from("<script>").toString("base64") })).status, 400, "content is checked, not the name");
  const ids: number[] = [];
  for (const kind of ["national_id_front", "national_id_back", "logbook"]) {
    const d = await g.post("/me/documents", { kind, fileName: `${kind}.png`, mimeType: "image/png", dataBase64: PNG });
    ok(d, 201);
    ids.push(d.data.id);
  }
  assert.equal((await brian.get(`/documents/${ids[0]}/file`)).status, 404, "another borrower cannot open the file");
  assert.equal((await g.get(`/documents/${ids[0]}/file`)).status, 200);
  ok(await g.post("/me/messages", { body: "When can I bring the car?" }), 201);

  const list = await officer.get("/customers?source=self_signup");
  ok(list);
  const row = list.data.find((c: any) => c.id === customerId);
  assert.ok(row, "appears in the sign-ups queue");
  assert.equal(row.documentsToReview, 3);
  assert.equal(row.unreadMessages, 1);
  const dash = await officer.get("/dashboard/summary");
  assert.ok(dash.data.newSignupsCount >= 1 && dash.data.documentsToReviewCount >= 3 && dash.data.unreadMessagesCount >= 1);

  const detail = await officer.get(`/customers/${customerId}`);
  ok(detail);
  assert.equal(detail.data.documents.length, 3);
  await officer.post(`/customers/${customerId}/messages/read`, {});
  assert.equal((await officer.get("/customers?source=self_signup")).data.find((c: any) => c.id === customerId).unreadMessages, 0, "opening the chat marks messages read");

  // Reject the logbook copy: the borrower is told why in the portal.
  assert.equal((await officer.patch(`/documents/${ids[2]}`, { status: "rejected" })).status, 400, "rejection needs a reason");
  ok(await officer.patch(`/documents/${ids[2]}`, { status: "rejected", note: "Photo is blurred" }));
  ok(await officer.patch(`/documents/${ids[0]}`, { status: "accepted" }));
  ok(await officer.patch(`/documents/${ids[1]}`, { status: "accepted" }));
  const after = await g.get("/me/portal");
  assert.deepEqual(after.data.missingDocuments, ["logbook"]);
  assert.ok(after.data.messages.some((m: any) => /blurred/.test(m.body) && m.createdByName === "DriveVault"));
  assert.equal((await g.del(`/me/documents/${ids[0]}`)).status, 400, "accepted documents stay on file");
  ok(await g.del(`/me/documents/${ids[2]}`));

  // Contact log.
  ok(await officer.post(`/customers/${customerId}/contacts`, { kind: "call", body: "Booked inspection for Friday", outcome: "reached" }), 201);
  ok(await officer.post(`/customers/${customerId}/contacts`, { kind: "note", body: "Seems genuine" }), 201);
  ok(await officer.post(`/customers/${customerId}/contacts`, { kind: "message", body: "Please bring the original logbook on Friday." }), 201);
  assert.equal((await g.post(`/customers/${customerId}/contacts`, { kind: "note", body: "x" })).status, 403);
  const msgs = (await g.get("/me/portal")).data.messages;
  assert.ok(msgs.some((m: any) => /original logbook/.test(m.body)));
  assert.ok(!msgs.some((m: any) => /genuine|Friday/.test(m.body) && m.body !== "Please bring the original logbook on Friday."), "staff notes and call logs stay internal");

  // Approval waits for staff valuation and the original logbook.
  ok(await manager.patch(`/customers/${customerId}`, { kycStatus: "verified" }));
  ok(await officer.patch(`/vehicles/${vehicleId}`, { logbookCustodyStatus: "in_vault" }));
  const pending = await manager.get(`/loans/${loanId}`);
  assert.ok(pending.data.blockers.some((b: string) => /estimate/.test(b)), "borrower's own value is not enough");
  ok(await officer.patch(`/vehicles/${vehicleId}`, { valuationAmount: 1_300_000 }));
  const approved = await manager.post(`/loans/${loanId}/approve`, {});
  ok(approved);
  assert.equal(approved.data.status, "active");
});

test("owner can close online sign-up", async () => {
  ok(await owner.patch("/settings", { selfSignupEnabled: false }));
  const r = await new Client("closed").post("/auth/register", { fullName: "Closed Door", email: `cd${uniq}@example.co.ke`, phone: "0713000556", nationalId: `6${uniq}`, location: "Ruiru", password: "Signup2026x", acceptTerms: true, vehicle: { registrationNumber: "KDQ 1", make: "a", model: "b", year: 2017, color: "c", chassisNumber: "xxxxxx", logbookNumber: "yyyyy", estimatedValue: 1 } });
  assert.equal(r.status, 403);
  ok(await owner.patch("/settings", { selfSignupEnabled: true }));
});

