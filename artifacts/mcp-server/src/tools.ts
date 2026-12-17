import { appendFileSync } from "node:fs";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiError, type DriveVaultApi } from "./api";
import { maskEmail, maskId, maskPhone, maskText } from "./mask";

/**
 * Read-only tools. None of them can approve, pay, reverse or change anything: the API
 * client only has a GET method. Results are summaries with masked contact details.
 */

const LOAN_STATUSES = ["pending_approval", "active", "overdue", "paid_off", "written_off", "declined"] as const;
const LOAN_NUMBER = /^LN-\d{4}-\d{4}$/;

type Loan = Record<string, any>;

function loanRow(l: Loan) {
  return {
    loanNumber: l.loanNumber,
    status: l.status,
    borrower: l.customerName,
    borrowerPhone: maskPhone(l.customerPhone),
    vehicle: `${l.vehicleLabel} (${l.vehicleReg})`,
    principal: l.principalAmount,
    balance: l.remainingBalance,
    arrears: l.arrearsAmount,
    daysPastDue: l.daysPastDue,
    nextDueDate: l.nextDueDate,
    nextInstallment: l.nextInstallmentAmount,
    ltvPercent: l.ltvRatio,
  };
}

/** One audit line per call: who, which tool, which identifiers, outcome. Never free-text search terms or results. */
function audit(api: DriveVaultApi, tool: string, details: Record<string, unknown>, outcome: string) {
  const line = JSON.stringify({
    at: new Date().toISOString(),
    event: "mcp_tool_call",
    tool,
    staffUserId: api.user?.id ?? null,
    ...details,
    outcome,
  });
  process.stderr.write(line + "\n");
  const file = process.env["MCP_AUDIT_LOG"];
  if (file) appendFileSync(file, line + "\n");
}

function result(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function failure(err: unknown) {
  const message =
    err instanceof ApiError
      ? err.status === 403
        ? "The signed-in staff account is not allowed to see this."
        : err.status === 404
          ? "Not found."
          : err.message
      : "The DriveVault API could not be reached.";
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

async function run(api: DriveVaultApi, tool: string, details: Record<string, unknown>, fn: () => Promise<{ data: unknown; count?: number }>) {
  try {
    const { data, count } = await fn();
    audit(api, tool, { ...details, ...(count !== undefined ? { items: count } : {}) }, "ok");
    return result(data);
  } catch (err) {
    audit(api, tool, details, err instanceof ApiError ? `error_${err.status}` : "error_unreachable");
    return failure(err);
  }
}

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export function registerTools(server: McpServer, api: DriveVaultApi) {
  server.registerTool(
    "portfolio_summary",
    {
      title: "Portfolio summary",
      description: "Today's lending position: money out, collected, in arrears, portfolio at risk, loans by status and work waiting for staff. Amounts are whole Kenyan shillings (KES).",
      inputSchema: {},
      annotations: readOnly,
    },
    () =>
      run(api, "portfolio_summary", {}, async () => {
        const s = await api.get<Record<string, any>>("/dashboard/summary");
        const { recentActivity: _drop, ...rest } = s;
        return { data: rest };
      }),
  );

  server.registerTool(
    "find_loans",
    {
      title: "Find loans",
      description: "Search loans by loan number, borrower name or vehicle registration, optionally filtered by status. Returns at most `limit` rows, newest first.",
      inputSchema: {
        search: z.string().trim().min(2).max(60).optional().describe("Loan number, borrower name or vehicle registration"),
        status: z.enum(LOAN_STATUSES).optional(),
        limit: z.number().int().min(1).max(50).default(20),
      },
      annotations: readOnly,
    },
    ({ search, status, limit }) =>
      run(api, "find_loans", { status: status ?? null, searched: !!search, limit }, async () => {
        const q = new URLSearchParams();
        if (search) q.set("search", search);
        if (status) q.set("status", status);
        const loans = await api.get<Loan[]>(`/loans?${q}`);
        const rows = loans.slice(0, limit).map(loanRow);
        return { data: { total: loans.length, returned: rows.length, loans: rows }, count: rows.length };
      }),
  );

  server.registerTool(
    "get_loan",
    {
      title: "Loan detail",
      description: "One loan by number (e.g. LN-2026-0089): balance, arrears, repayment behaviour, the next installments and recent payments. Contact details are masked.",
      inputSchema: { loanNumber: z.string().trim().toUpperCase().regex(LOAN_NUMBER, "Use the form LN-2026-0089") },
      annotations: readOnly,
    },
    ({ loanNumber }) =>
      run(api, "get_loan", { loanNumber }, async () => {
        const matches = await api.get<Loan[]>(`/loans?search=${encodeURIComponent(loanNumber)}`);
        const hit = matches.find((l) => l.loanNumber === loanNumber);
        if (!hit) throw new ApiError(404, "Not found");
        const d = await api.get<Record<string, any>>(`/loans/${hit.id}`);
        const c = d.customer ?? {};
        return {
          data: {
            loan: loanRow(d.loan),
            terms: {
              interestRateMonthly: d.loan.interestRateMonthly,
              termMonths: d.loan.termMonths,
              monthlyInstallment: d.loan.monthlyInstallment,
              totalPayable: d.loan.totalPayable,
              amountPaid: d.loan.amountPaid,
              disbursedAt: d.loan.disbursedAt,
            },
            borrower: {
              name: c.fullName,
              phone: maskPhone(c.phone),
              email: maskEmail(c.email),
              nationalId: maskId(c.nationalId),
              kycStatus: c.kycStatus,
              creditScore: c.creditScore,
            },
            repayment: d.repayment ? { ...d.repayment, loans: undefined } : null,
            upcomingInstallments: (d.schedule ?? []).filter((i: any) => i.status !== "paid").slice(0, 3)
              .map((i: any) => ({ number: i.installmentNumber, dueDate: i.dueDate, amount: i.amount, outstanding: i.outstanding, status: i.status })),
            recentPayments: (d.payments ?? []).slice(0, 5)
              .map((p: any) => ({ amount: p.amount, method: p.paymentMethod, paidAt: p.paidAt, status: p.status })),
            recentHistory: (d.history ?? []).slice(0, 5).map((h: any) => ({ at: h.createdAt, by: h.actorName, what: maskText(h.summary) })),
          },
          count: 1,
        };
      }),
  );

  server.registerTool(
    "loans_in_arrears",
    {
      title: "Loans in arrears",
      description: "Loans with money overdue, worst first, for collections follow-up.",
      inputSchema: { minDaysPastDue: z.number().int().min(0).max(3650).default(1) },
      annotations: readOnly,
    },
    ({ minDaysPastDue }) =>
      run(api, "loans_in_arrears", { minDaysPastDue }, async () => {
        const loans = (await Promise.all([api.get<Loan[]>("/loans?status=overdue"), api.get<Loan[]>("/loans?status=active")])).flat();
        const late = loans
          .filter((l) => l.arrearsAmount > 0 && l.daysPastDue >= minDaysPastDue)
          .sort((a, b) => b.daysPastDue - a.daysPastDue || b.arrearsAmount - a.arrearsAmount)
          .map(loanRow);
        return { data: { count: late.length, totalArrears: late.reduce((s, l) => s + l.arrears, 0), loans: late }, count: late.length };
      }),
  );
}
