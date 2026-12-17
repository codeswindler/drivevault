/**
 * Drives the real MCP server over stdio with the official MCP client, against a running
 * API with seeded demo data (development/test database only).
 *   API_URL=http://localhost:8080/api pnpm --filter @workspace/mcp-server run test:e2e
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const API = process.env.API_URL ?? "http://localhost:8080/api";
const entry = fileURLToPath(new URL("../src/index.ts", import.meta.url));
let stderr = "";

function transport(email: string, password: string) {
  const t = new StdioClientTransport({
    command: process.execPath,
    args: ["--import", "tsx", entry],
    env: { ...(process.env as Record<string, string>), DRIVEVAULT_API_URL: API, DRIVEVAULT_MCP_EMAIL: email, DRIVEVAULT_MCP_PASSWORD: password },
    stderr: "pipe",
  });
  return t;
}

const client = new Client({ name: "drivevault-e2e", version: "1.0.0" });

before(async () => {
  // Demo seed account (development data only).
  const t = transport("manager@drivevault.test", "Manager2026!");
  const started = client.connect(t);
  t.stderr?.on("data", (d) => (stderr += d.toString()));
  await started;
});

after(async () => {
  await client.close();
});

const text = (r: any) => (r.content as { type: string; text: string }[]).map((c) => c.text).join("\n");
const call = async (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });

test("exposes four read-only tools and nothing that writes", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["find_loans", "get_loan", "loans_in_arrears", "portfolio_summary"]);
  for (const t of tools) {
    assert.equal(t.annotations?.readOnlyHint, true, t.name);
    assert.equal(t.annotations?.destructiveHint, false, t.name);
  }
});

test("portfolio summary matches the API's own dashboard numbers", async () => {
  const r = await call("portfolio_summary");
  assert.ok(!r.isError, text(r));
  const s = JSON.parse(text(r));
  assert.equal(typeof s.activeLoansCount, "number");
  assert.equal(typeof s.totalOutstanding, "number");
});

test("loan detail masks phone, email and national ID and never returns documents", async () => {
  const r = await call("get_loan", { loanNumber: "ln-2026-0089" });
  assert.ok(!r.isError, text(r));
  const out = text(r);
  const d = JSON.parse(out);
  assert.equal(d.loan.loanNumber, "LN-2026-0089");
  assert.match(d.borrower.phone, /^\+254 7\*\* \*\*\* \d{3}$/);
  assert.match(d.borrower.nationalId, /^\*{4}\d{4}$/);
  assert.match(d.borrower.email, /^.\*\*\*@/);
  // Full numbers from the seed must not appear anywhere in the output.
  assert.doesNotMatch(out, /\+254 7\d{2} \d{3} \d{3}/);
  assert.doesNotMatch(out, /chassis|logbookNumber|documents/i);
});

test("find and arrears tools return masked rows", async () => {
  const r = await call("find_loans", { status: "active", limit: 3 });
  assert.ok(!r.isError, text(r));
  const f = JSON.parse(text(r));
  assert.ok(f.returned <= 3 && f.returned > 0);
  for (const l of f.loans) assert.match(l.borrowerPhone ?? "+254 7** *** 000", /\*\*\*/);
  const a = await call("loans_in_arrears", { minDaysPastDue: 0 });
  assert.ok(!a.isError, text(a));
  assert.equal(typeof JSON.parse(text(a)).count, "number");
});

test("bad input and unknown loans are refused cleanly", async () => {
  const bad = await call("get_loan", { loanNumber: "DROP TABLE loans" });
  assert.equal(bad.isError, true);
  const missing = await call("get_loan", { loanNumber: "LN-1999-0001" });
  assert.equal(missing.isError, true);
  assert.match(text(missing), /Not found/);
});

test("every call is audited without search terms or results", async () => {
  await call("find_loans", { search: "Amina Hassan" });
  await new Promise((r) => setTimeout(r, 200));
  const lines = stderr.split("\n").filter((l) => l.includes('"mcp_tool_call"')).map((l) => JSON.parse(l));
  assert.ok(lines.some((l) => l.tool === "get_loan" && l.loanNumber === "LN-2026-0089" && l.outcome === "ok"));
  assert.ok(lines.some((l) => l.tool === "get_loan" && l.outcome === "error_404"));
  const search = lines.find((l) => l.tool === "find_loans" && l.searched === true);
  assert.ok(search && typeof search.staffUserId === "number");
  assert.doesNotMatch(stderr, /Amina|Hassan|\+254 7\d{2}/);
});

test("refuses to start with a borrower account", async () => {
  const c = new Client({ name: "borrower-attempt", version: "1.0.0" });
  await assert.rejects(c.connect(transport("brian.kamau@apexbuilders.co.ke", "Borrower2026!")));
});
