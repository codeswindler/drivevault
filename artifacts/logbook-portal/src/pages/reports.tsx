import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { Download, BarChart3 } from "lucide-react";
import { BarChart3 as BarChart3Icon } from "lucide-react";
import { Bar as RBar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend as RLegend } from "recharts";
import {
  useGetPortfolioReport,
  useGetCollectionsReport,
  useGetDisbursementsReport,
  getGetPortfolioReportQueryKey,
  getGetCollectionsReportQueryKey,
  getGetDisbursementsReportQueryKey,
  useListCustomers,
} from "@workspace/api-client-react";
import { PageHeader, Panel, Chips, LoadingBlock, ErrorState, EmptyState, Plate, StatusPill, inputCls } from "@/components/kit";
import { PaymentTable } from "@/components/rows";
import { Button } from "@/components/ui/button";
import { kes, fmtDate, nairobiToday, monthStart, downloadCsv, METHOD_LABEL, LOAN_STATUS, rateLabel } from "@/lib/format";
import { VerdictPill, VERDICT } from "@/components/standing";
import { cn } from "@/lib/utils";

type Tab = "portfolio" | "behaviour" | "collections" | "disbursements";

const BUCKET_LABEL: Record<string, string> = { current: "Current", "1-30": "1 to 30 days", "31-60": "31 to 60 days", "61-90": "61 to 90 days", "90+": "Over 90 days" };
const BUCKET_TONE: Record<string, string> = { current: "bg-emerald-500", "1-30": "bg-amber-400", "31-60": "bg-orange-500", "61-90": "bg-rose-500", "90+": "bg-rose-800" };

export default function Reports() {
  const [tab, setTab] = useState<Tab>("portfolio");
  return (
    <div>
      <PageHeader icon={<BarChart3Icon />} eyebrow="Reports" title="How the book is performing" sub="Every figure is worked out from the loan ledger, so it ties back to individual loans and payments. Export any table to Excel as CSV." />
      <div className="mb-5">
        <Chips testPrefix="tab-report" value={tab} onChange={setTab} options={[{ value: "portfolio", label: "Portfolio & arrears" }, { value: "behaviour", label: "Repayment behaviour" }, { value: "collections", label: "Collections" }, { value: "disbursements", label: "Disbursements" }]} />
      </div>
      {tab === "portfolio" && <Portfolio />}
      {tab === "behaviour" && <Behaviour />}
      {tab === "collections" && <Collections />}
      {tab === "disbursements" && <Disbursements />}
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "bad" | "ok" }) {
  return (
    <div className="rounded-2xl border border-card-border bg-card p-4">
      <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground font-semibold">{label}</div>
      <div className={cn("font-num text-xl font-semibold mt-1", tone === "bad" && "text-rose-600", tone === "ok" && "text-emerald-700")}>{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground mt-0.5">{sub}</div>}
    </div>
  );
}

function RangePicker({ from, to, setFrom, setTo }: { from: string; to: string; setFrom: (v: string) => void; setTo: (v: string) => void }) {
  const today = nairobiToday();
  const presets: [string, string, string][] = [
    ["This month", monthStart(), today],
    ["Last 30 days", nairobiToday(-29), today],
    ["Last 90 days", nairobiToday(-89), today],
    ["This year", today.slice(0, 4) + "-01-01", today],
  ];
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="text-xs"><span className="block text-muted-foreground mb-1">From</span><input data-testid="input-from" type="date" max={to} className={cn(inputCls, "w-40")} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
      <label className="text-xs"><span className="block text-muted-foreground mb-1">To</span><input data-testid="input-to" type="date" min={from} max={today} className={cn(inputCls, "w-40")} value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
      <div className="flex flex-wrap gap-1.5">
        {presets.map(([l, f, t]) => (
          <button key={l} type="button" onClick={() => { setFrom(f); setTo(t); }} className={cn("rounded-full border px-3 py-1.5 text-xs font-semibold", from === f && to === t ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted")}>{l}</button>
        ))}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- portfolio */
function Portfolio() {
  const [asOf, setAsOf] = useState(nairobiToday());
  const params = { asOf };
  const { data, isLoading, isError, refetch } = useGetPortfolioReport(params, { query: { queryKey: getGetPortfolioReportQueryKey(params) } });
  const exportCsv = () => data && downloadCsv(
    `portfolio-${data.asOf}.csv`,
    ["Loan", "Borrower", "Phone", "Vehicle", "Disbursed", "Principal", "Paid", "Principal outstanding", "Balance", "Arrears", "Days past due", "Bucket", "Next due", "Status", "Logbook", "Tracker"],
    data.loans.map((l) => [l.loanNumber, l.customerName, l.customerPhone, l.vehicleReg, l.disbursedOn, l.principalAmount, l.amountPaid, l.principalOutstanding, l.balance, l.arrearsAmount, l.daysPastDue, l.bucket, l.nextDueDate, l.status, l.custodyStatus, l.trackerStatus]),
  );
  return (
    <div className="space-y-5">
      <Panel className="p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="text-xs"><span className="block text-muted-foreground mb-1">Position as of</span><input data-testid="input-as-of" type="date" max={nairobiToday()} className={cn(inputCls, "w-44")} value={asOf} onChange={(e) => e.target.value && setAsOf(e.target.value)} /></label>
          <Button variant="outline" data-testid="button-export-portfolio" disabled={!data} onClick={exportCsv}><Download className="h-4 w-4 mr-1.5" />Export loans (CSV)</Button>
        </div>
        <p className="text-[11px] text-muted-foreground mt-2">Pick an earlier date to see the book as it stood then: only payments received by that date count.</p>
      </Panel>
      {isError ? <Panel><ErrorState onRetry={() => refetch()} /></Panel> : isLoading || !data ? <Panel><LoadingBlock /></Panel> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3" data-testid="portfolio-stats">
            <Stat label="Open loans" value={data.openLoans} />
            <Stat label="Principal outstanding" value={kes(data.principalOutstanding, true)} />
            <Stat label="Balance incl. interest" value={kes(data.balance, true)} />
            <Stat label="In arrears" value={kes(data.arrearsAmount, true)} tone={data.arrearsAmount > 0 ? "bad" : "ok"} />
            <Stat label="PAR30" value={`${data.portfolioAtRisk30.toFixed(1)}%`} sub="Principal on loans 30+ days late" tone={data.portfolioAtRisk30 > 5 ? "bad" : "ok"} />
            <Stat label="Collateral held" value={kes(data.collateralValue, true)} sub="Valuation of vehicles securing open loans" />
          </div>
          <Panel title="Arrears aging">
            <div className="px-5 pb-5">
              <div className="flex h-3 rounded-full overflow-hidden bg-muted mb-4">
                {data.aging.map((b) => <div key={b.bucket} className={BUCKET_TONE[b.bucket]} style={{ width: `${b.sharePercent}%` }} title={`${BUCKET_LABEL[b.bucket]}: ${b.sharePercent}%`} />)}
              </div>
              <table className="w-full text-sm">
                <thead><tr className="text-left text-[11px] uppercase tracking-[0.12em] text-muted-foreground"><th className="py-2">Days late</th><th className="py-2 text-right">Loans</th><th className="py-2 text-right">Principal outstanding</th><th className="py-2 text-right">Share</th><th className="py-2 text-right">Balance</th><th className="py-2 text-right">Overdue amount</th></tr></thead>
                <tbody>
                  {data.aging.map((b) => (
                    <tr key={b.bucket} className="border-t" data-testid={`row-aging-${b.bucket}`}>
                      <td className="py-2.5"><span className="inline-flex items-center gap-2"><span className={cn("h-2.5 w-2.5 rounded-sm", BUCKET_TONE[b.bucket])} />{BUCKET_LABEL[b.bucket]}</span></td>
                      <td className="py-2.5 text-right font-num">{b.loanCount}</td>
                      <td className="py-2.5 text-right font-num">{kes(b.principalOutstanding)}</td>
                      <td className="py-2.5 text-right font-num">{b.sharePercent.toFixed(1)}%</td>
                      <td className="py-2.5 text-right font-num">{kes(b.balance)}</td>
                      <td className={cn("py-2.5 text-right font-num", b.arrearsAmount > 0 && "text-rose-600 font-semibold")}>{kes(b.arrearsAmount)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 font-semibold">
                    <td className="py-2.5">Total</td>
                    <td className="py-2.5 text-right font-num">{data.openLoans}</td>
                    <td className="py-2.5 text-right font-num">{kes(data.principalOutstanding)}</td>
                    <td className="py-2.5 text-right font-num">100%</td>
                    <td className="py-2.5 text-right font-num">{kes(data.balance)}</td>
                    <td className="py-2.5 text-right font-num text-rose-600">{kes(data.arrearsAmount)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Open loans, most overdue first">
            {data.loans.length === 0 ? <EmptyState icon={<BarChart3 className="h-6 w-6" />} title="No open loans" body="Nothing was outstanding on this date." /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-[11px] uppercase tracking-[0.12em] text-muted-foreground bg-slate-50/80 border-b">
                    <th className="px-4 py-3">Loan</th><th className="px-3 py-3">Borrower</th><th className="px-3 py-3">Vehicle</th><th className="px-3 py-3 text-right">Balance</th><th className="px-3 py-3 text-right">Overdue</th><th className="px-3 py-3 text-right">Days late</th><th className="px-3 py-3">Earliest unpaid due</th><th className="px-3 py-3">Logbook</th>
                  </tr></thead>
                  <tbody>
                    {[...data.loans].sort((a, b) => b.daysPastDue - a.daysPastDue || b.balance - a.balance).map((l) => (
                      <tr key={l.loanId} className="border-t hover:bg-blue-50/40" data-testid={`row-portfolio-${l.loanId}`}>
                        <td className="px-4 py-2.5"><Link href={`/loans/${l.loanId}`} className="font-num font-semibold hover:text-primary">{l.loanNumber}</Link></td>
                        <td className="px-3 py-2.5"><Link href={`/customers/${l.customerId}`} className="hover:text-primary">{l.customerName}</Link><div className="text-[11px] text-muted-foreground font-num">{l.customerPhone}</div></td>
                        <td className="px-3 py-2.5"><Plate reg={l.vehicleReg} /></td>
                        <td className="px-3 py-2.5 text-right font-num">{kes(l.balance)}</td>
                        <td className={cn("px-3 py-2.5 text-right font-num", l.arrearsAmount > 0 && "text-rose-600 font-semibold")}>{kes(l.arrearsAmount)}</td>
                        <td className="px-3 py-2.5 text-right font-num">{l.daysPastDue}</td>
                        <td className="px-3 py-2.5 font-num text-xs">{fmtDate(l.nextDueDate)}</td>
                        <td className="px-3 py-2.5 text-xs">{l.custodyStatus.replace(/_/g, " ")}{l.trackerStatus === "offline" && <span className="text-rose-600"> · GPS offline</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- collections */
function Collections() {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(nairobiToday());
  const params = { from, to };
  const { data, isLoading, isError, refetch } = useGetCollectionsReport(params, { query: { queryKey: getGetCollectionsReportQueryKey(params) } });
  const exportCsv = () => data && downloadCsv(
    `collections-${data.from}-to-${data.to}.csv`,
    ["Date", "Reference", "Loan", "Borrower", "Vehicle", "Method", "Amount", "Status", "Recorded by", "Note"],
    data.payments.map((p) => [p.paidAt.slice(0, 10), p.referenceCode, p.loanNumber, p.customerName, p.vehicleReg, METHOD_LABEL[p.paymentMethod], p.amount, p.status, p.recordedByName, p.reversalReason ?? p.notes]),
  );
  return (
    <div className="space-y-5">
      <Panel className="p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <RangePicker from={from} to={to} setFrom={setFrom} setTo={setTo} />
          <Button variant="outline" data-testid="button-export-collections" disabled={!data} onClick={exportCsv}><Download className="h-4 w-4 mr-1.5" />Export payments (CSV)</Button>
        </div>
      </Panel>
      {isError ? <Panel><ErrorState onRetry={() => refetch()} message="Check the dates: the start must be before the end." /></Panel> : isLoading || !data ? <Panel><LoadingBlock /></Panel> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3" data-testid="collections-stats">
            <Stat label="Fell due in period" value={kes(data.expected, true)} sub="Installments scheduled for these dates" />
            <Stat label="Collected" value={kes(data.collected, true)} sub={`${data.paymentsCount} confirmed payments`} tone="ok" />
            <Stat label="Collection rate" value={`${data.collectionRate.toFixed(1)}%`} sub="Collected vs fell due" tone={data.collectionRate < 90 ? "bad" : "ok"} />
            <Stat label="Awaiting confirmation" value={kes(data.pendingAmount, true)} sub="Reported by borrowers, not yet matched" />
            <Stat label="Reversed" value={kes(data.reversedAmount, true)} sub="Bounced or mis-posted" tone={data.reversedAmount > 0 ? "bad" : undefined} />
          </div>
          <div className="grid lg:grid-cols-[2fr_1fr] gap-5">
            <Panel title="Due vs collected by day">
              <div className="h-[260px] px-2 pb-4">
                <ResponsiveContainer>
                  <BarChart data={data.daily.filter((d) => d.expected > 0 || d.collected > 0)} margin={{ left: 8, right: 16, top: 10 }}>
                    <CartesianGrid strokeDasharray="3 6" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={(d) => fmtDate(d, "d MMM")} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                    <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : `${Math.round(v / 1e3)}K`)} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} width={44} />
                    <Tooltip labelFormatter={(d) => fmtDate(String(d))} formatter={(v: number) => kes(v)} contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                    <RLegend wrapperStyle={{ fontSize: 12 }} />
                    <RBar dataKey="expected" name="Fell due" fill="hsl(var(--chart-1))" radius={[4, 4, 0, 0]} />
                    <RBar dataKey="collected" name="Collected" fill="hsl(var(--chart-2))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title="By method">
              <div className="px-5 pb-5 space-y-3">
                {data.byMethod.length === 0 && <div className="text-sm text-muted-foreground">No confirmed payments in this period.</div>}
                {data.byMethod.map((m) => (
                  <div key={m.method} className="flex items-center justify-between text-sm border-b border-dashed pb-2 last:border-0">
                    <span>{METHOD_LABEL[m.method] ?? m.method} <span className="text-muted-foreground text-xs">· {m.count}</span></span>
                    <span className="font-num font-semibold">{kes(m.amount)}</span>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
          <Panel title="Payments in period">
            {data.payments.length === 0 ? <EmptyState icon={<BarChart3 className="h-6 w-6" />} title="No payments" body="Nothing was received in these dates." /> : <PaymentTable payments={data.payments} />}
          </Panel>
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- disbursements */
function Disbursements() {
  const [from, setFrom] = useState(nairobiToday(-89));
  const [to, setTo] = useState(nairobiToday());
  const params = { from, to };
  const { data, isLoading, isError, refetch } = useGetDisbursementsReport(params, { query: { queryKey: getGetDisbursementsReportQueryKey(params) } });
  const exportCsv = () => data && downloadCsv(
    `disbursements-${data.from}-to-${data.to}.csv`,
    ["Loan", "Disbursed", "Borrower", "Vehicle", "Principal", "Rate % / month", "Term (months)", "Installment", "Total payable", "LTV %", "Approved by", "Status"],
    data.loans.map((l) => [l.loanNumber, l.disbursedAt?.slice(0, 10), l.customerName, l.vehicleReg, l.principalAmount, l.interestRateMonthly, l.termMonths, l.monthlyInstallment, l.totalPayable, l.ltvRatio, l.approvedByName, l.status]),
  );
  return (
    <div className="space-y-5">
      <Panel className="p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <RangePicker from={from} to={to} setFrom={setFrom} setTo={setTo} />
          <Button variant="outline" data-testid="button-export-disbursements" disabled={!data} onClick={exportCsv}><Download className="h-4 w-4 mr-1.5" />Export loans (CSV)</Button>
        </div>
      </Panel>
      {isError ? <Panel><ErrorState onRetry={() => refetch()} message="Check the dates: the start must be before the end." /></Panel> : isLoading || !data ? <Panel><LoadingBlock /></Panel> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3" data-testid="disbursement-stats">
            <Stat label="Loans paid out" value={data.count} />
            <Stat label="Principal" value={kes(data.principal, true)} />
            <Stat label="Interest contracted" value={kes(data.expectedInterest, true)} sub="If repaid on schedule" tone="ok" />
            <Stat label="Average rate" value={`${data.averageRate.toFixed(2)}%`} sub="Per month, weighted" />
            <Stat label="Average LTV" value={`${data.averageLtv.toFixed(1)}%`} sub="Weighted by principal" />
            <Stat label="Applications" value={`${data.applicationsReceived}`} sub={`${data.applicationsDeclined} declined`} />
          </div>
          <Panel title="Loans disbursed">
            {data.loans.length === 0 ? <EmptyState icon={<BarChart3 className="h-6 w-6" />} title="Nothing disbursed" body="No loans were paid out in these dates." /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-[11px] uppercase tracking-[0.12em] text-muted-foreground bg-slate-50/80 border-b">
                    <th className="px-4 py-3">Loan</th><th className="px-3 py-3">Disbursed</th><th className="px-3 py-3">Borrower</th><th className="px-3 py-3 text-right">Principal</th><th className="px-3 py-3">Terms</th><th className="px-3 py-3 text-right">LTV</th><th className="px-3 py-3">Approved by</th><th className="px-3 py-3">Status</th>
                  </tr></thead>
                  <tbody>
                    {data.loans.map((l) => (
                      <tr key={l.id} className="border-t hover:bg-blue-50/40">
                        <td className="px-4 py-2.5"><Link href={`/loans/${l.id}`} className="font-num font-semibold hover:text-primary">{l.loanNumber}</Link></td>
                        <td className="px-3 py-2.5 font-num text-xs">{fmtDate(l.disbursedAt)}</td>
                        <td className="px-3 py-2.5">{l.customerName}<div className="text-[11px] text-muted-foreground">{l.vehicleReg}</div></td>
                        <td className="px-3 py-2.5 text-right font-num">{kes(l.principalAmount)}</td>
                        <td className="px-3 py-2.5 text-xs">{l.termMonths} mo · {rateLabel(l.interestRateMonthly)}</td>
                        <td className="px-3 py-2.5 text-right font-num">{l.ltvRatio.toFixed(1)}%</td>
                        <td className="px-3 py-2.5 text-xs">{l.approvedByName ?? "-"}</td>
                        <td className="px-3 py-2.5"><StatusPill map={LOAN_STATUS} value={l.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

type BKey = "name" | "score" | "onTime" | "late" | "missed" | "worst" | "repaid" | "arrears" | "verdict";

/** Every borrower who has had a loan disbursed, ranked by how they actually repay. */
function Behaviour() {
  const { data, isLoading, isError, refetch } = useListCustomers();
  const [key, setKey] = useState<BKey>("verdict");
  const [asc, setAsc] = useState(true);
  const [only, setOnly] = useState<"all" | "eligible" | "watch" | "liability">("all");
  const rank = { liability: 0, watch: 1, eligible: 2, no_history: 3 } as const;
  const all = (data ?? []).filter((c) => c.repayment.verdict !== "no_history");
  const val = (c: (typeof all)[number]): number | string => {
    const r = c.repayment;
    switch (key) {
      case "name": return c.fullName;
      case "score": return r.score ?? -1;
      case "onTime": return r.onTimeRate ?? -1;
      case "late": return r.late;
      case "missed": return r.missed;
      case "worst": return r.worstDaysLate;
      case "repaid": return r.percentRepaid ?? -1;
      case "arrears": return r.arrearsAmount;
      case "verdict": return rank[r.verdict] * 1000 + (r.score ?? 0);
    }
  };
  const rows = all
    .filter((c) => only === "all" || c.repayment.verdict === only)
    .sort((a, b) => { const x = val(a), y = val(b); const d = typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number); return asc ? d : -d; });
  const count = (v: string) => all.filter((c) => c.repayment.verdict === v).length;
  const avg = all.length ? Math.round(all.reduce((s, c) => s + (c.repayment.score ?? 0), 0) / all.length) : 0;
  const th = (k: BKey, label: string, right = false) => (
    <th className={cn("px-3 py-3", right && "text-right")}>
      <button data-testid={`sort-${k}`} onClick={() => { if (key === k) setAsc(!asc); else { setKey(k); setAsc(k === "name" || k === "verdict"); } }} className={cn("inline-flex items-center gap-1 uppercase tracking-[0.12em] hover:text-ink", key === k && "text-ink")}>
        {label}{key === k ? (asc ? " ↑" : " ↓") : ""}
      </button>
    </th>
  );
  const exportCsv = () => downloadCsv(
    `repayment-behaviour-${nairobiToday()}.csv`,
    ["Borrower", "Phone", "Verdict", "Repayment score", "Paid on time %", "On time", "Late", "Missed", "Average days late", "Worst days late", "Repaid %", "In arrears (KES)", "Days past due", "Loans paid off", "Loans written off", "Credit score", "Reasons"],
    rows.map((c) => { const r = c.repayment; return [c.fullName, c.phone, VERDICT[r.verdict].label, r.score, r.onTimeRate, r.onTime, r.late, r.missed, r.averageDaysLate, r.worstDaysLate, r.percentRepaid, r.arrearsAmount, r.currentDaysPastDue, r.loansPaidOff, r.loansWrittenOff, c.creditScore, r.reasons.join("; ")]; }),
  );
  if (isError) return <Panel><ErrorState onRetry={() => refetch()} /></Panel>;
  if (isLoading || !data) return <Panel><LoadingBlock /></Panel>;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button onClick={() => setOnly(only === "eligible" ? "all" : "eligible")} className="text-left"><Stat label="Eligible for more" value={count("eligible")} sub="75+ and nothing overdue" tone="ok" /></button>
        <button onClick={() => setOnly(only === "watch" ? "all" : "watch")} className="text-left"><Stat label="Watch" value={count("watch")} sub="Late payments or something overdue" /></button>
        <button onClick={() => setOnly(only === "liability" ? "all" : "liability")} className="text-left"><Stat label="Liability" value={count("liability")} sub="Under 50, 60+ days late or written off" tone="bad" /></button>
        <Stat label="Average repayment score" value={`${avg} / 100`} sub={`${all.length} borrowers with installments due`} />
      </div>
      <Panel title={only === "all" ? "Borrowers by repayment behaviour" : `Showing: ${VERDICT[only].label}`} action={<Button variant="outline" size="sm" onClick={exportCsv} disabled={!rows.length}><Download className="h-4 w-4 mr-1.5" />Export (CSV)</Button>}>
        {rows.length === 0 ? <EmptyState icon={<BarChart3 className="h-6 w-6" />} title="Nobody here yet" body="Borrowers appear once their first installment falls due." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[11px] text-muted-foreground bg-slate-50/80 border-b">
                {th("name", "Borrower")}{th("verdict", "Verdict")}{th("score", "Score", true)}{th("onTime", "On time", true)}{th("late", "Late", true)}{th("missed", "Missed", true)}{th("worst", "Worst late", true)}{th("repaid", "Repaid", true)}{th("arrears", "In arrears", true)}
              </tr></thead>
              <tbody>
                {rows.map((c) => { const r = c.repayment; return (
                  <tr key={c.id} className="border-t hover:bg-blue-50/40" data-testid={`row-behaviour-${c.id}`} title={r.reasons.join(" · ")}>
                    <td className="px-3 py-2.5"><Link href={`/customers/${c.id}`} className="font-semibold hover:text-primary">{c.fullName}</Link><div className="text-[11px] text-muted-foreground">{r.loans.length} loan{r.loans.length === 1 ? "" : "s"} · credit score {c.creditScore}</div></td>
                    <td className="px-3"><VerdictPill verdict={r.verdict} /></td>
                    <td className="px-3 text-right font-num font-semibold">{r.score}</td>
                    <td className="px-3 text-right font-num">{r.onTimeRate}%<div className="text-[10px] text-muted-foreground">{r.onTime} of {r.installmentsDue}</div></td>
                    <td className="px-3 text-right font-num">{r.late}</td>
                    <td className={cn("px-3 text-right font-num", r.missed && "text-rose-600 font-semibold")}>{r.missed}</td>
                    <td className="px-3 text-right font-num">{r.worstDaysLate ? `${r.worstDaysLate}d` : "–"}</td>
                    <td className="px-3 text-right"><div className="flex items-center justify-end gap-2"><div className="h-1.5 w-16 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${r.percentRepaid ?? 0}%` }} /></div><span className="font-num w-12">{r.percentRepaid}%</span></div></td>
                    <td className={cn("px-3 text-right font-num whitespace-nowrap", r.arrearsAmount && "text-rose-600")}>{r.arrearsAmount ? `${kes(r.arrearsAmount)} · ${r.currentDaysPastDue}d` : "–"}</td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="text-[11px] text-muted-foreground px-1">Worked out from loan schedules and payments received. Out of 100: share of installments paid on time (50), average days late (25), nothing in arrears today (15), progress repaying (10); a write-off caps it at 10. Click a column to sort; hover a row for the reasons.</p>
    </div>
  );
}
