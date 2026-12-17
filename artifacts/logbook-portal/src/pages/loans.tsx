import { useAuth } from "@/lib/auth";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { AnimatePresence, motion } from "framer-motion";
import {
  Plus,
  Search,
  Wallet,
  FileText,
  Inbox,
  Clock,
  AlertTriangle,
  CheckCircle2,
  ArrowUpRight,
} from "lucide-react";
import {
  useListLoans,
  type LoanStatus,
  type LoanWithDetails,
} from "@workspace/api-client-react";
import {
  AnimatedNumber,
  PageHeader,
  Panel,
  LoadingBlock,
  ErrorState,
  EmptyState,
  Chips,
  inputCls,
  Plate,
} from "@/components/kit";
import { LoanDialog, PaymentDialog } from "@/components/dialogs";
import { LoanTable } from "@/components/rows";
import { Button } from "@/components/ui/button";
import { kes, asPct, rateLabel, ago } from "@/lib/format";
import { cn } from "@/lib/utils";

type F = "all" | LoanStatus;

export default function Loans() {
  const { can } = useAuth();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<F>("all");
  const params = useMemo(
    () => ({
      search: search || undefined,
      status: status === "all" ? undefined : status,
    }),
    [search, status],
  );
  const { data, isLoading, isError, refetch } = useListLoans(params);
  const { data: allLoans } = useListLoans();
  const { data: pending } = useListLoans({ status: "pending_approval" });
  const [newOpen, setNewOpen] = useState(false);
  const [payLoan, setPayLoan] = useState<number | null>(null);

  const summary = useMemo(() => {
    const list = allLoans ?? [];
    const active = list.filter((l) => l.status === "active" || l.status === "overdue");
    const pend = list.filter((l) => l.status === "pending_approval");
    const overdue = list.filter((l) => l.status === "overdue");
    const paid = list.filter((l) => l.status === "paid_off");
    return {
      activeCount: active.length,
      activePrincipal: active.reduce((s, l) => s + l.principalAmount, 0),
      activeOutstanding: active.reduce((s, l) => s + l.remainingBalance, 0),
      pendingCount: pend.length,
      pendingAmount: pend.reduce((s, l) => s + l.principalAmount, 0),
      overdueCount: overdue.length,
      overdueBalance: overdue.reduce((s, l) => s + l.arrearsAmount, 0),
      paidCount: paid.length,
      paidAmount: paid.reduce((s, l) => s + l.totalPayable, 0),
    };
  }, [allLoans]);

  return (
    <div>
      <PageHeader
        icon={<FileText />}
        eyebrow="Loan book"
        title="Loans & applications"
        sub="Decide on incoming applications, then manage the live book."
        actions={
          can("loans.capture") && <Button
            data-testid="button-new-loan"
            onClick={() => setNewOpen(true)}
            className="shadow-md shadow-blue-600/20"
          >
            <Plus className="h-4 w-4 mr-1.5" />
            New application
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 mb-7">
        <button
          type="button"
          onClick={() => setStatus(status === "active" ? "all" : "active")}
          data-testid="card-summary-active"
          className={cn(
            "lift text-left rounded-2xl hero-vault text-white p-5 relative overflow-hidden shadow-md shadow-slate-900/10",
            status === "active" && "ring-2 ring-blue-400 ring-offset-2",
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-[0.2em] text-slate-300 font-semibold">
              Principal lent (running)
            </span>
            <span className="h-8 w-8 rounded-lg bg-blue-500/20 text-sky-300 grid place-items-center">
              <FileText className="h-4 w-4" />
            </span>
          </div>
          <AnimatedNumber
            value={summary.activePrincipal}
            format={(n) => kes(n, true)}
            className="block text-2xl font-bold text-white mt-3"
          />
          <div className="text-xs text-sky-300 mt-1 font-num">
            {summary.activeCount} running · {kes(summary.activeOutstanding, true)} still to collect
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatus(status === "pending_approval" ? "all" : "pending_approval")
          }
          data-testid="card-summary-pending"
          className={cn(
            "lift text-left rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/90 via-blue-50/40 to-white p-5",
            status === "pending_approval" && "ring-2 ring-indigo-500",
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-[0.18em] text-indigo-700 font-semibold">
              Pending review
            </span>
            <span className="h-8 w-8 rounded-lg bg-indigo-100 text-indigo-600 grid place-items-center">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <AnimatedNumber
            value={summary.pendingAmount}
            format={(n) => kes(n, true)}
            className="block text-2xl font-bold text-slate-900 mt-3"
          />
          <div className="text-xs text-indigo-700/80 mt-1 font-medium">
            {summary.pendingCount} awaiting decision
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatus(status === "overdue" ? "all" : "overdue")}
          data-testid="card-summary-overdue"
          className={cn(
            "lift text-left rounded-2xl border border-rose-200/80 bg-gradient-to-br from-rose-50/90 via-rose-50/30 to-white p-5",
            status === "overdue" && "ring-2 ring-rose-500",
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-[0.18em] text-rose-700 font-semibold">
              Arrears
            </span>
            <span className="h-8 w-8 rounded-lg bg-rose-100 text-rose-600 grid place-items-center">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <AnimatedNumber
            value={summary.overdueBalance}
            format={(n) => kes(n, true)}
            className="block text-2xl font-bold text-slate-900 mt-3"
          />
          <div className="text-xs text-rose-700/80 mt-1 font-medium">
            overdue on {summary.overdueCount} loan
            {summary.overdueCount === 1 ? "" : "s"}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatus(status === "paid_off" ? "all" : "paid_off")}
          data-testid="card-summary-paid"
          className={cn(
            "lift text-left rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/90 via-emerald-50/30 to-white p-5",
            status === "paid_off" && "ring-2 ring-emerald-500",
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-[0.18em] text-emerald-700 font-semibold">
              Settled loans
            </span>
            <span className="h-8 w-8 rounded-lg bg-emerald-100 text-emerald-600 grid place-items-center">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <AnimatedNumber
            value={summary.paidAmount}
            format={(n) => kes(n, true)}
            className="block text-2xl font-bold text-slate-900 mt-3"
          />
          <div className="text-xs text-emerald-700/80 mt-1 font-medium">
            {summary.paidCount} loan{summary.paidCount === 1 ? "" : "s"} fully repaid
          </div>
        </button>
      </div>

      <div className="mb-7">
        <div className="flex items-center gap-2.5 mb-3">
          <span className="h-7 w-7 rounded-lg bg-indigo-100 text-indigo-600 grid place-items-center">
            <Inbox className="h-4 w-4" />
          </span>
          <h2 className="font-display text-xl text-slate-900">Decision queue</h2>
          <span className="font-num text-xs font-semibold rounded-full bg-indigo-600 text-white px-2.5 py-0.5">
            {pending?.length ?? 0}
          </span>
        </div>
        {pending && pending.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-blue-200 bg-blue-50/40 p-6 text-sm text-slate-600">
            No applications waiting for a decision.
          </div>
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
            <AnimatePresence>
              {pending?.map((l, i) => (
                <PendingCard key={l.id} l={l} i={i} />
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>

      <Panel className="overflow-hidden">
        <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between p-4 border-b bg-gradient-to-r from-slate-50/90 via-blue-50/30 to-slate-50/90">
          <div className="relative md:w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              data-testid="input-search-loans"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Loan no., borrower or plate"
              className={`${inputCls} pl-9 bg-white`}
            />
          </div>
          <Chips
            testPrefix="filter-status"
            value={status}
            onChange={setStatus}
            options={[
              { value: "all", label: "All" },
              { value: "active", label: "Active" },
              { value: "overdue", label: "Overdue" },
              { value: "pending_approval", label: "Pending" },
              { value: "paid_off", label: "Paid off" },
              { value: "declined", label: "Declined" },
              { value: "written_off", label: "Written off" },
            ]}
          />
        </div>
        {isError ? (
          <ErrorState onRetry={() => refetch()} />
        ) : isLoading ? (
          <LoadingBlock rows={6} />
        ) : !data?.length ? (
          <EmptyState
            icon={<FileText className="h-6 w-6" />}
            title="No loans here"
            body="Nothing matches this filter. Try another status or clear the search."
          />
        ) : (
          <LoanTable
            loans={data}
            actions={(l) =>
              l.status === "active" || l.status === "overdue" || l.status === "written_off" ? (
                <Button
                  size="sm"
                  variant="outline"
                  data-testid={`button-pay-${l.id}`}
                  onClick={() => setPayLoan(l.id)}
                  className="border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-600 hover:text-white hover:border-blue-600 transition-colors"
                >
                  <Wallet className="h-3.5 w-3.5 mr-1" />
                  Repay
                </Button>
              ) : (
                <Link
                  href={`/loans/${l.id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800"
                >
                  Open <ArrowUpRight className="h-3 w-3" />
                </Link>
              )
            }
          />
        )}
      </Panel>
      <LoanDialog open={newOpen} onOpenChange={setNewOpen} />
      <PaymentDialog
        open={payLoan !== null}
        onOpenChange={(o) => !o && setPayLoan(null)}
        loanId={payLoan ?? undefined}
      />
    </div>
  );
}

function PendingCard({ l, i }: { l: LoanWithDetails; i: number }) {
  const ltv = asPct(l.ltvRatio);
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0, transition: { delay: i * 0.05 } }}
      exit={{ opacity: 0, scale: 0.95 }}
      className="lift relative rounded-2xl border border-indigo-200/80 bg-white overflow-hidden shadow-sm"
      data-testid={`card-pending-${l.id}`}
    >
      <div className="p-5 pb-4 bg-gradient-to-br from-[#0F172A] via-[#1B2B52] to-[#1D4ED8] text-white relative overflow-hidden">
        <div className="flex justify-between items-start gap-2">
          <div>
            <Link href={`/loans/${l.id}`} className="font-num text-xs text-sky-300 hover:underline font-medium">{l.loanNumber}</Link>
            <div className="font-bold text-base mt-0.5 text-white">{l.customerName}</div>
            <div className="text-[11px] text-slate-300">
              {l.channel === "portal" ? "Applied online" : `Captured by ${l.createdByName ?? "branch"}`} · {ago(l.createdAt)}
            </div>
          </div>
          <Plate reg={l.vehicleReg} />
        </div>
        <div className="font-num text-2xl font-bold mt-4 text-white">{kes(l.principalAmount)}</div>
        <div className="text-xs text-sky-200/90 mt-0.5">
          {l.termMonths} months · {rateLabel(l.interestRateMonthly)} · {kes(l.monthlyInstallment)}/mo
        </div>
      </div>
      <div className="p-5 pt-4">
        <div className="flex justify-between text-xs mb-1.5">
          <span className="text-slate-600 font-medium">LTV against {kes(l.vehicleValuation, true)}</span>
          <span className={cn("font-num font-bold", ltv > 70 ? "text-rose-600" : ltv > 55 ? "text-amber-600" : "text-emerald-600")}>{ltv.toFixed(1)}%</span>
        </div>
        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
          <div className={cn("h-full rounded-full", ltv > 70 ? "bg-rose-500" : ltv > 55 ? "bg-amber-500" : "bg-emerald-500")} style={{ width: `${Math.min(100, ltv)}%` }} />
        </div>
        {l.purpose && <div className="text-xs mt-3.5 rounded-xl bg-blue-50/70 border border-blue-100 px-3 py-2 text-slate-700 italic">"{l.purpose}"</div>}
        <Link
          href={`/loans/${l.id}`}
          data-testid={`button-review-${l.id}`}
          className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          Review application <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </motion.div>
  );
}
