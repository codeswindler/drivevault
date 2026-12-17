import { UnmatchedReceiptsPanel } from "@/components/mpesa-pay";
import { useAuth } from "@/lib/auth";
import { useMemo, useState } from "react";
import { Plus, Wallet, Search, Clock } from "lucide-react";
import { useListPayments, type PaymentStatus } from "@workspace/api-client-react";
import { Sparkline, PageHeader, Panel, LoadingBlock, ErrorState, EmptyState, Chips, AnimatedNumber, inputCls } from "@/components/kit";
import { PaymentDialog } from "@/components/dialogs";
import { PaymentActions } from "@/components/actions";
import { PaymentTable } from "@/components/rows";
import { Button } from "@/components/ui/button";
import { kes, METHOD_LABEL } from "@/lib/format";

type M = "all" | "mpesa" | "bank_transfer" | "card" | "cash";
type S = "all" | PaymentStatus;

export default function Payments() {
  const { can } = useAuth();
  const { data, isLoading, isError, refetch } = useListPayments();
  const [method, setMethod] = useState<M>("all");
  const [status, setStatus] = useState<S>("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const all = data ?? [];
  const pending = all.filter((p) => p.status === "pending");
  const rows = useMemo(
    () => all.filter((p) =>
      (method === "all" || p.paymentMethod === method) &&
      (status === "all" || p.status === status) &&
      (!q || `${p.customerName} ${p.loanNumber} ${p.referenceCode} ${p.vehicleReg}`.toLowerCase().includes(q.toLowerCase()))),
    [all, method, status, q],
  );
  const completed = all.filter((p) => p.status === "completed");
  const total = completed.reduce((a, p) => a + p.amount, 0);
  const byMethod = (m: string) => completed.filter((p) => p.paymentMethod === m).reduce((a, p) => a + p.amount, 0);
  // Confirmed money per week for the last 12 weeks, oldest first.
  const weekly = Array.from({ length: 12 }, (_, i) => {
    const end = Date.now() - (11 - i) * 7 * 86_400_000;
    return completed.filter((p) => { const t = new Date(p.paidAt).getTime(); return t <= end && t > end - 7 * 86_400_000; }).reduce((a, p) => a + p.amount, 0);
  });
  const count = (s: PaymentStatus) => all.filter((p) => p.status === s).length;

  return (
    <div>
      <PageHeader icon={<Wallet />} eyebrow="Repayments ledger" title="Money in" sub="Every shilling received. Borrower-reported M-Pesa payments wait here until someone matches them to the statement." actions={can("payments.record") && <Button data-testid="button-record-payment" onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-1.5" />Record repayment</Button>} />
      <UnmatchedReceiptsPanel />
      <div className="grid md:grid-cols-[1.2fr_2fr] gap-4 mb-6">
        <div className="rounded-2xl hero-vault text-white p-5">
          <div className="text-[10px] uppercase tracking-[0.2em] text-slate-300">Total received (confirmed)</div>
          <AnimatedNumber value={total} format={(n) => kes(n)} className="block text-3xl font-bold text-white mt-1" />
          <div className="text-xs text-slate-300 mt-1">{completed.length} payments · last 12 weeks below</div>
          <Sparkline values={weekly} className="mt-3 h-14 w-full text-emerald-300" />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {(["mpesa", "bank_transfer", "card", "cash"] as const).map((m) => {
            const v = byMethod(m);
            const share = total ? (v / total) * 100 : 0;
            return (
              <button key={m} data-testid={`card-method-${m}`} onClick={() => setMethod(method === m ? "all" : m)} className={`lift text-left rounded-2xl border p-4 bg-card ${method === m ? "border-brass ring-2 ring-brass/30" : "border-card-border"}`}>
                <div className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">{METHOD_LABEL[m]}</div>
                <div className="font-num font-semibold mt-1">{kes(v, true)}</div>
                <div className="h-1 rounded-full bg-muted mt-2 overflow-hidden"><div className="h-full bg-brass" style={{ width: `${share}%` }} /></div>
                <div className="text-[11px] text-muted-foreground mt-1 font-num">{share.toFixed(1)}%</div>
              </button>
            );
          })}
        </div>
      </div>

      {pending.length > 0 && (
        <Panel className="mb-6 border-amber-200" title={<span className="flex items-center gap-2"><Clock className="h-4 w-4 text-amber-600" />Waiting for confirmation <span className="font-num text-xs rounded-full bg-amber-500 text-white px-2 py-0.5">{pending.length}</span></span>}>
          <p className="px-5 -mt-1 mb-2 text-xs text-muted-foreground">Check each code on the M-Pesa or bank statement. Confirming applies the money to the loan; rejecting tells the borrower it was not found.</p>
          <PaymentTable payments={pending} actions={(p) => <PaymentActions p={p} />} />
        </Panel>
      )}

      <Panel>
        <div className="flex flex-col xl:flex-row gap-3 xl:items-center justify-between p-4 border-b">
          <div className="relative md:w-80"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><input data-testid="input-search-payments" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Borrower, loan, reference" className={`${inputCls} pl-9`} /></div>
          <div className="flex flex-wrap gap-2">
            <Chips testPrefix="filter-status" value={status} onChange={setStatus} options={[{ value: "all", label: "All" }, { value: "completed", label: "Completed", count: count("completed") }, { value: "pending", label: "Pending", count: count("pending") }, { value: "reversed", label: "Reversed", count: count("reversed") }, { value: "rejected", label: "Rejected", count: count("rejected") }]} />
            <Chips testPrefix="filter-method" value={method} onChange={setMethod} options={[{ value: "all", label: "All methods" }, { value: "mpesa", label: "M-Pesa" }, { value: "bank_transfer", label: "Bank" }, { value: "card", label: "Card" }, { value: "cash", label: "Cash" }]} />
          </div>
        </div>
        {isError ? <ErrorState onRetry={() => refetch()} /> : isLoading ? <LoadingBlock rows={8} /> : rows.length === 0 ? (
          <EmptyState icon={<Wallet className="h-6 w-6" />} title="No repayments found" body="Nothing matches. Clear filters or record a new repayment." />
        ) : <PaymentTable payments={rows} actions={(p) => <PaymentActions p={p} />} />}
      </Panel>
      <PaymentDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}
