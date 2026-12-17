import { StaffStkDialog } from "@/components/mpesa-pay";
import { useState } from "react";
import { Link, useParams } from "wouter";
import { motion } from "framer-motion";
import { Smartphone, ArrowLeft, Wallet, CalendarClock, AlertTriangle, CheckCircle2, History, XCircle, Ban, Activity, ArrowRight } from "lucide-react";
import { useGetLoan, getGetLoanQueryKey } from "@workspace/api-client-react";
import { Panel, ErrorState, EmptyState, StatusPill, AnimatedNumber, Ring, Plate, Bone } from "@/components/kit";
import { PaymentDialog } from "@/components/dialogs";
import { LoanActionDialog, PaymentActions } from "@/components/actions";
import { VehicleCard, PaymentTable } from "@/components/rows";
import { Button } from "@/components/ui/button";
import { kes, fmtDate, ago, asPct, rateLabel, LOAN_STATUS, INSTALLMENT_STATUS, KYC_STATUS } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { RepaymentPanel, VERDICT } from "@/components/standing";
import { cn } from "@/lib/utils";

const CHANNEL: Record<string, string> = { branch: "Branch", portal: "Borrower portal", seed: "Branch" };

export default function LoanDetail() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const auth = useAuth();
  const isApprover = auth.can("loans.approve");
  const { data, isLoading, isError, refetch } = useGetLoan(id, { query: { enabled: !!id, queryKey: getGetLoanQueryKey(id) } });
  const [pay, setPay] = useState(false);
  const [stk, setStk] = useState(false);
  const [action, setAction] = useState<"approve" | "decline" | "write_off" | null>(null);
  const [selected, setSelected] = useState<number | null>(null);

  if (isError) return <Panel><ErrorState onRetry={() => refetch()} message="This loan could not be loaded. It may not exist." /></Panel>;
  if (isLoading || !data) return <div className="space-y-4"><Bone className="h-48" /><Bone className="h-80" /></div>;
  const { loan: l, customer: c, vehicle: v, payments, schedule, history, allowedActions, blockers } = data;
  const can = (a: string) => allowedActions.includes(a as never);
  const prog = l.totalPayable ? (l.amountPaid / l.totalPayable) * 100 : 0;
  const maxAmt = Math.max(1, ...schedule.map((s) => s.amount));
  const sel = schedule.find((s) => s.installmentNumber === selected) ?? schedule.find((s) => s.status === "overdue") ?? schedule.find((s) => s.status === "due_next") ?? schedule[0];
  const pending = l.status === "pending_approval";
  const closed = l.status === "paid_off" || l.status === "declined";

  return (
    <div className="space-y-5">
      <Link href="/loans" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground" data-testid="link-back"><ArrowLeft className="h-4 w-4" />Loan book</Link>

      {pending && (
        <Panel className={cn("p-5 border-2", blockers.length ? "border-amber-300" : "border-emerald-300")}>
          <div className="flex flex-col md:flex-row md:items-center gap-4">
            <div className="flex-1">
              <div className="flex items-center gap-2 font-semibold">
                {blockers.length ? <AlertTriangle className="h-5 w-5 text-amber-600" /> : <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
                {blockers.length ? "Not ready to approve yet" : "Ready for a decision"}
              </div>
              {blockers.length > 0 ? (
                <ul className="mt-2 space-y-1.5 text-sm text-slate-700" data-testid="list-blockers">{blockers.map((b) => {
                  const anchor = blockerAnchor(b);
                  return (
                    <li key={b} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0" />{b}
                      {anchor && <Link href={`/customers/${c.id}#${anchor}`} data-testid={`link-fix-${anchor}`} className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-primary hover:bg-blue-100">Fix this<ArrowRight className="h-3 w-3" /></Link>}
                    </li>
                  );
                })}</ul>
              ) : (
                <p className="text-sm text-muted-foreground mt-1">KYC is verified, the logbook is in the vault and the amount is within policy.</p>
              )}
              <p className="text-xs text-muted-foreground mt-2">Captured {ago(l.createdAt)} via {CHANNEL[l.channel] ?? l.channel}{l.createdByName ? ` by ${l.createdByName}` : ""}. {isApprover ? "The person who captured a loan cannot approve it." : "A manager approves or declines applications."}</p>
            </div>
            {isApprover && (
              <div className="flex gap-2 shrink-0">
                <Button data-testid="button-decline" variant="outline" disabled={!can("decline")} onClick={() => setAction("decline")}><XCircle className="h-4 w-4 mr-1.5" />Decline</Button>
                <Button data-testid="button-approve" disabled={!can("approve")} onClick={() => setAction("approve")}><CheckCircle2 className="h-4 w-4 mr-1.5" />Approve</Button>
              </div>
            )}
          </div>
        </Panel>
      )}
      {l.decisionReason && (l.status === "declined" || l.status === "written_off") && (
        <div className="rounded-xl bg-rose-50 ring-1 ring-rose-200 px-4 py-3 text-sm text-rose-800"><b>{l.status === "declined" ? "Declined" : "Written off"}:</b> {l.decisionReason}</div>
      )}

      <div className="grid lg:grid-cols-[1.5fr_1fr] gap-5">
        <Panel className="p-6">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-num text-sm text-muted-foreground" data-testid="text-loan-number">{l.loanNumber}</span>
            <StatusPill map={LOAN_STATUS} value={l.status} testId="status-loan" />
            {l.arrearsAmount > 0 && <span className="text-xs font-semibold text-rose-600" data-testid="text-arrears">{kes(l.arrearsAmount)} overdue · {l.daysPastDue} days late</span>}
          </div>
          <div className="flex flex-col sm:flex-row sm:items-end gap-6 mt-4">
            <div className="flex-1">
              <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">{pending ? "Amount requested" : "Remaining balance"}</div>
              <AnimatedNumber value={pending ? l.principalAmount : l.remainingBalance} format={(n) => kes(n)} className="block text-4xl md:text-5xl font-semibold mt-1" />
              <div className="text-sm text-muted-foreground mt-2" data-testid="text-balance-breakdown">
                {pending ? `${kes(l.totalPayable)} payable over ${l.termMonths} months if approved` : `of ${kes(l.totalPayable)} total payable · ${kes(l.amountPaid)} received · principal left ${kes(l.principalOutstanding)}`}
              </div>
            </div>
            {!pending && <Ring value={prog} sub="repaid" />}
          </div>
          <div className="grid grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4 mt-6 pt-6 border-t">
            {[
              ["Principal", kes(l.principalAmount)],
              ["Rate", rateLabel(l.interestRateMonthly)],
              ["Installment", kes(l.monthlyInstallment)],
              ["Term", `${l.termMonths} months`],
              ["LTV", `${asPct(l.ltvRatio).toFixed(1)}%`],
              ["Disbursed", fmtDate(l.disbursedAt)],
              [closed ? "Closed" : "Next due", closed ? fmtDate(l.closedAt) : l.nextDueDate ? `${fmtDate(l.nextDueDate)}${l.nextInstallmentAmount ? ` · ${kes(l.nextInstallmentAmount, true)}` : ""}` : "-"],
              ["Approved by", l.approvedByName ?? "-"],
              ["Purpose", l.purpose ?? "-"],
              ["Captured by", l.createdByName ?? CHANNEL[l.channel] ?? "-"],
            ].map(([k, val]) => (
              <div key={k}><div className="text-[10px] uppercase tracking-widest text-muted-foreground">{k}</div><div className="font-num text-sm mt-0.5 break-words">{val}</div></div>
            ))}
          </div>
          {l.notes && <div className="mt-5 text-sm rounded-xl bg-muted/60 p-3"><span className="text-muted-foreground">Notes: </span>{l.notes}</div>}
        </Panel>
        <div className="space-y-5">
          <Panel className="p-5 hero-vault text-white border-slate-800">
            <div className="text-[10px] uppercase tracking-[0.2em] text-slate-300">Borrower</div>
            <Link href={`/customers/${c.id}`} className="font-display text-2xl hover:text-sky-300 transition-colors block mt-1 text-white" data-testid="link-borrower">{c.fullName}</Link>
            <div className="text-sm text-slate-300 font-num">{c.phone} · ID {c.nationalId}</div>
            <div className="mt-3 flex items-center gap-2"><StatusPill map={KYC_STATUS} value={c.kycStatus} /><span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white" data-testid="badge-loan-verdict">{data.repayment.verdict === "no_history" ? "No repayment history yet" : `Repayment ${data.repayment.score}/100 · ${VERDICT[data.repayment.verdict].label}`}</span></div>
            <div className="mt-2 flex items-center gap-2"><span className="text-xs text-slate-300" title="Borrower credit score, 300 to 850, set by a manager">Credit score <span className="font-num text-sky-300 font-semibold">{c.creditScore}</span> <span className="text-slate-400">({c.creditScore >= 760 ? "A+" : c.creditScore >= 680 ? "A" : c.creditScore >= 600 ? "B" : "C"})</span></span></div>
            <div className="grid grid-cols-1 gap-2 mt-5">
              {can("record_payment") && auth.can("payments.record") && l.status !== "written_off" && (
                <Button data-testid="button-send-stk" className="bg-emerald-600 text-white hover:bg-emerald-700 shadow-md shadow-emerald-600/25" onClick={() => setStk(true)}><Smartphone className="h-4 w-4 mr-1.5" />Send M-Pesa prompt</Button>
              )}
              {can("record_payment") && (
                <Button data-testid="button-record-payment" className="bg-primary text-white hover:bg-primary/90 shadow-md shadow-blue-600/25" onClick={() => setPay(true)}><Wallet className="h-4 w-4 mr-1.5" />{l.status === "written_off" ? "Post a recovery" : "Record repayment"}</Button>
              )}
              {can("write_off") && l.status === "overdue" && (
                <Button data-testid="button-write-off" variant="outline" className="bg-transparent text-rose-200 border-rose-300/30 hover:bg-rose-500/10 hover:text-rose-100" onClick={() => setAction("write_off")}><Ban className="h-4 w-4 mr-1.5" />Write off balance</Button>
              )}
              {closed && <div className="text-xs text-slate-300">This loan is closed. {l.status === "paid_off" && v.logbookCustodyStatus !== "released" ? "The logbook can now be released from the vault." : ""}</div>}
            </div>
          </Panel>
          <Panel title={<span className="flex items-center gap-2"><History className="h-4 w-4 text-brass" />History</span>}>
            {history.length === 0 ? <div className="px-5 pb-5 text-sm text-muted-foreground">No recorded actions yet.</div> : (
              <ol className="px-5 pb-5 space-y-3 max-h-72 overflow-y-auto" data-testid="list-history">
                {history.map((h) => (
                  <li key={h.id} className="text-sm border-l-2 border-brass/40 pl-3">
                    <div>{h.summary}</div>
                    <div className="text-[11px] text-muted-foreground">{h.actorName} · {fmtDate(h.createdAt, "d MMM yyyy, HH:mm")}</div>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>
      </div>

      {data.repayment.verdict !== "no_history" && (
        <Panel title={<span className="flex items-center gap-2"><Activity className="h-4 w-4 text-brass" />How {c.fullName.split(" ")[0]} repays, across all loans</span>}>
          <div className="px-5 pb-5"><RepaymentPanel repayment={data.repayment} highlightLoanId={l.id} /></div>
        </Panel>
      )}

      <Panel title={<span className="flex items-center gap-2"><CalendarClock className="h-4 w-4 text-brass" />{l.status === "pending_approval" ? "Indicative schedule (if approved today)" : "Repayment schedule"}</span>} action={<div className="flex gap-3 text-[11px] text-muted-foreground"><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-petrol" />Principal</span><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-brass" />Interest</span></div>}>
        {schedule.length === 0 ? <EmptyState icon={<CalendarClock className="h-6 w-6" />} title="No schedule" body="There is no repayment schedule for this loan." /> : (
          <div className="px-5 pb-5">
            <div className="flex items-end gap-1 h-40 overflow-x-auto pb-1">
              {schedule.map((s) => {
                const h = (s.amount / maxAmt) * 100;
                const pp = s.amount ? (s.principalPortion / s.amount) * 100 : 0;
                const active = sel?.installmentNumber === s.installmentNumber;
                return (
                  <button key={s.installmentNumber} data-testid={`bar-installment-${s.installmentNumber}`} onMouseEnter={() => setSelected(s.installmentNumber)} onClick={() => setSelected(s.installmentNumber)} className={cn("flex-1 min-w-[14px] flex flex-col justify-end h-full rounded-t-md transition-opacity", s.status === "paid" ? "opacity-45" : "", active && "opacity-100")}>
                    <motion.div initial={{ height: 0 }} animate={{ height: `${h}%` }} transition={{ duration: 0.8, delay: s.installmentNumber * 0.02 }} className={cn("w-full rounded-t-md overflow-hidden flex flex-col ring-offset-2", active && "ring-2 ring-brass", s.status === "overdue" && "ring-2 ring-bad")}>
                      <div className="bg-brass" style={{ height: `${100 - pp}%` }} />
                      <div className="bg-petrol flex-1" />
                    </motion.div>
                  </button>
                );
              })}
            </div>
            {sel && (
              <div className="mt-4 grid grid-cols-2 md:grid-cols-5 gap-4 rounded-xl bg-muted/50 p-4" data-testid="panel-installment">
                <div><div className="text-[10px] uppercase tracking-widest text-muted-foreground">Installment</div><div className="font-num">#{sel.installmentNumber} of {schedule.length}</div></div>
                <div><div className="text-[10px] uppercase tracking-widest text-muted-foreground">Due</div><div className="font-num">{fmtDate(sel.dueDate)}</div></div>
                <div><div className="text-[10px] uppercase tracking-widest text-muted-foreground">Amount</div><div className="font-num font-semibold">{kes(sel.amount)}</div></div>
                <div><div className="text-[10px] uppercase tracking-widest text-muted-foreground">Principal / interest</div><div className="font-num text-sm">{kes(sel.principalPortion, true)} / {kes(sel.interestPortion, true)}</div></div>
                <div><StatusPill map={INSTALLMENT_STATUS} value={sel.status} />{sel.paidAmount > 0 && sel.status !== "paid" && <div className="text-[11px] text-muted-foreground mt-1 font-num">{kes(sel.paidAmount)} paid, {kes(sel.outstanding)} left</div>}</div>
              </div>
            )}
          </div>
        )}
      </Panel>

      <div className="grid lg:grid-cols-[360px_1fr] gap-5">
        <div><h2 className="font-display text-lg mb-3 flex items-center gap-2">Collateral <Plate reg={v.registrationNumber} /></h2><VehicleCard v={v} /></div>
        <Panel title="Payments">
          {payments.length === 0 ? <EmptyState icon={<Wallet className="h-6 w-6" />} title="No payments yet" body="Repayments against this loan will be listed here." /> : <PaymentTable payments={payments} showCustomer={false} actions={(p) => <PaymentActions p={p} />} />}
        </Panel>
      </div>
      <StaffStkDialog open={stk} onOpenChange={setStk} loan={l} phone={c.phone} />
      <PaymentDialog open={pay} onOpenChange={setPay} loanId={l.id} customerId={l.customerId} />
      <LoanActionDialog loan={l} action={action} onClose={() => setAction(null)} />
    </div>
  );
}

/** Where on the borrower's page each approval blocker gets fixed. */
function blockerAnchor(b: string): string | null {
  const t = b.toLowerCase();
  if (t.includes("kyc") || t.includes("identity")) return "kyc";
  if (t.includes("valuation") || t.includes("estimate") || t.includes("logbook") || t.includes("vault") || t.includes("vehicle")) return "vehicles";
  if (t.includes("document") || t.includes("national id")) return "documents";
  return null;
}
