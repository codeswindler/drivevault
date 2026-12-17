import { useEffect, useRef, useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import { CheckCircle2, AlertTriangle, ShieldX, Hourglass, Info, ArrowRight } from "lucide-react";
import type { ApplicationProgress, RepaymentBehaviour, RepaymentVerdict } from "@workspace/api-client-react";
import { kes } from "@/lib/format";
import { cn } from "@/lib/utils";

export const VERDICT: Record<RepaymentVerdict, { label: string; long: string; cls: string; bar: string; ring: string; icon: typeof CheckCircle2 }> = {
  eligible: { label: "Eligible", long: "Eligible for future loans", cls: "bg-emerald-50 text-emerald-700 ring-emerald-600/25", bar: "bg-emerald-500", ring: "text-emerald-500", icon: CheckCircle2 },
  watch: { label: "Watch", long: "Watch: lend with care", cls: "bg-amber-50 text-amber-800 ring-amber-600/25", bar: "bg-amber-500", ring: "text-amber-500", icon: AlertTriangle },
  liability: { label: "Liability", long: "Liability: do not lend again", cls: "bg-rose-50 text-rose-700 ring-rose-600/25", bar: "bg-rose-500", ring: "text-rose-500", icon: ShieldX },
  no_history: { label: "New", long: "No repayment history yet", cls: "bg-violet-50 text-violet-700 ring-violet-600/25", bar: "bg-violet-500", ring: "text-violet-500", icon: Hourglass },
};

export function VerdictPill({ verdict, testId }: { verdict: RepaymentVerdict; testId?: string }) {
  const v = VERDICT[verdict];
  return (
    <span data-testid={testId} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset whitespace-nowrap", v.cls)}>
      <v.icon className="h-3 w-3" />{v.label}
    </span>
  );
}

/** A small circular gauge. */
export function Gauge({ value, size = 64, stroke = 7, className, label }: { value: number; size?: number; stroke?: number; className?: string; label?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-slate-200" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} className={cn("transition-all duration-700", className)} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center leading-none">
        <span className="font-num font-semibold text-ink" style={{ fontSize: size / 4 }}>{label ?? Math.round(v)}</span>
      </div>
    </div>
  );
}

/** One compact cell for tables: the repayment score once there is history, otherwise the application %. */
export function StandingCell({ repayment, application }: { repayment: RepaymentBehaviour; application: ApplicationProgress }) {
  if (repayment.verdict === "no_history") {
    return (
      <div className="min-w-[130px]" title={`${application.stepsDone} of ${application.stepsTotal} onboarding steps done`}>
        <div className="flex items-center justify-between text-[11px]"><span className="font-semibold text-violet-700">Application</span><span className="font-num font-semibold">{application.percent}%</span></div>
        <div className="mt-1 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-violet-500" style={{ width: `${application.percent}%` }} /></div>
      </div>
    );
  }
  const v = VERDICT[repayment.verdict];
  return (
    <div className="flex items-center gap-2 min-w-[130px]" title={repayment.reasons.join(" · ")}>
      <span className="font-num text-base font-semibold w-7 text-right">{repayment.score}</span>
      <div className="flex-1">
        <VerdictPill verdict={repayment.verdict} />
        <div className="mt-1 text-[10px] text-slate-500 font-num">{repayment.onTimeRate}% on time</div>
      </div>
      <span className={cn("sr-only", v.ring)} />
    </div>
  );
}

const STEP_HINT: Record<string, string> = {
  vehicle: "Register the vehicle on this page",
  loan_request: "Capture the amount and term as a new loan",
  id_front: "Open Documents and accept or reject the upload",
  id_back: "Open Documents and accept or reject the upload",
  logbook_copy: "Open Documents and accept or reject the copy",
  valuation: "Inspect the car, then confirm its value on the vehicle card",
  kyc: "A manager verifies once the ID is accepted",
  vault: "Collect the original at inspection, then set custody to In vault",
};
const STEP_ACTION: Record<string, string> = {
  vehicle: "Go to vehicles",
  loan_request: "Go to loans",
  id_front: "Review the ID",
  id_back: "Review the ID",
  logbook_copy: "Review the logbook copy",
  valuation: "Confirm the value",
  kyc: "Verify KYC",
  vault: "Lodge the logbook",
};
export const STEP_ANCHOR: Record<string, string> = {
  vehicle: "vehicles", loan_request: "loans", id_front: "documents", id_back: "documents", logbook_copy: "documents",
  valuation: "vehicles", kyc: "kyc", vault: "vehicles",
};

/** Scroll to a section of the page and flash it so the eye lands on it. */
export function goTo(anchor: string) {
  const el = document.getElementById(anchor);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  el.classList.add("flash-target");
  window.setTimeout(() => el.classList.remove("flash-target"), 1800);
  history.replaceState(null, "", `#${anchor}`);
}

/** When the page is opened with #section (e.g. from a loan's blockers), go there once the data is in. */
export function useScrollToHash(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const h = window.location.hash.slice(1);
    if (h) window.setTimeout(() => goTo(h), 250);
  }, [ready]);
}

export function ApplicationProgressPanel({ application, canVerify, canDecide = canVerify, pendingLoan }: { application: ApplicationProgress; canVerify: boolean; canDecide?: boolean; pendingLoan: { id: number; loanNumber: string } | null }) {
  const next = application.steps.find((s) => !s.done);
  const waitingOnManager = next?.key === "kyc" && !canVerify;
  const bannerRef = useRef<HTMLDivElement>(null);
  const [bannerVisible, setBannerVisible] = useState(true);
  useEffect(() => {
    const el = bannerRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setBannerVisible(entry.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, [next?.key, !!pendingLoan]);
  // Tell the user when a step they just finished moves them on.
  const prevDone = useRef(application.stepsDone);
  const { toast } = useToast();
  useEffect(() => {
    if (application.stepsDone > prevDone.current) {
      toast({ title: next ? `Done. Next: ${next.label}` : pendingLoan ? `All checks done: ${pendingLoan.loanNumber} is ready for a decision` : "All checks done" });
    }
    prevDone.current = application.stepsDone;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [application.stepsDone]);
  const floating = !bannerVisible && (next ? !waitingOnManager : !!pendingLoan);
  return (
    <div className="space-y-4" ref={bannerRef}>
      {floating && (
        <div className="fixed bottom-5 left-1/2 z-40 -translate-x-1/2 lg:left-[calc(50%+128px)]" data-testid="bar-next-step">
          {next ? (
            <button onClick={() => goTo(STEP_ANCHOR[next.key])} className="flex items-center gap-3 rounded-full bg-slate-900/95 px-5 py-3 text-sm text-white shadow-2xl shadow-slate-900/30 ring-1 ring-white/10 hover:bg-slate-900">
              <span className="rounded-full bg-blue-500 px-2 py-0.5 text-[10px] font-bold">{application.percent}%</span>
              <span>Next: <span className="font-semibold">{next.label}</span></span>
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : pendingLoan && (
            <Link href={`/loans/${pendingLoan.id}`} className="flex items-center gap-3 rounded-full bg-emerald-600 px-5 py-3 text-sm text-white shadow-2xl shadow-emerald-900/30 hover:bg-emerald-700">
              <CheckCircle2 className="h-4 w-4" />All checks done. Open {pendingLoan.loanNumber} to decide<ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      )}
      {next ? (
        <div data-testid="banner-next-step" className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 p-4 text-white shadow-md shadow-blue-600/20">
          <div className="flex-1">
            <div className="text-[10px] uppercase tracking-[0.18em] text-blue-100 font-semibold">Next step · {application.stepsDone} of {application.stepsTotal} done</div>
            <div className="font-semibold text-lg leading-snug">{next.label}</div>
            <div className="text-xs text-blue-100">{waitingOnManager ? "Waiting for a credit manager to sign this off. Everything before it is done." : STEP_HINT[next.key]}</div>
          </div>
          {!waitingOnManager && (
            <button data-testid="button-next-step" onClick={() => goTo(STEP_ANCHOR[next.key])} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-blue-700 shadow hover:bg-blue-50">
              {STEP_ACTION[next.key]}<ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      ) : pendingLoan ? (
        <div data-testid="banner-next-step" className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 p-4 text-white shadow-md shadow-emerald-600/20">
          <div className="flex-1">
            <div className="text-[10px] uppercase tracking-[0.18em] text-emerald-50 font-semibold">All checks done</div>
            <div className="font-semibold text-lg">{pendingLoan.loanNumber} is ready for a credit decision</div>
            <div className="text-xs text-emerald-50">{canDecide ? "Open the application to approve or decline it." : "A credit manager can now approve or decline it."}</div>
          </div>
          <Link href={`/loans/${pendingLoan.id}`} data-testid="link-decide-loan" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-emerald-700 shadow hover:bg-emerald-50">Open application<ArrowRight className="h-4 w-4" /></Link>
        </div>
      ) : null}
      <div className="grid gap-5 lg:grid-cols-[200px_1fr] items-center" data-testid="panel-application-progress">
        <div className="flex items-center gap-4 lg:flex-col lg:text-center">
          <Gauge value={application.percent} size={112} stroke={10} className="text-violet-500" label={`${application.percent}%`} />
          <div>
            <div className="font-display text-lg">Application {application.percent}% complete</div>
            <div className="text-xs text-slate-500">{application.stepsDone} of {application.stepsTotal} steps done. A repayment score replaces this once the first installment falls due.</div>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {application.steps.map((s, i) => (
            <button
              key={s.key}
              type="button"
              data-testid={`step-${s.key}`}
              onClick={() => goTo(STEP_ANCHOR[s.key])}
              className={cn(
                "group flex items-start gap-2.5 rounded-xl border p-3 text-left transition hover:shadow-md",
                s.done ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/60",
                s.key === next?.key && "ring-2 ring-blue-500 ring-offset-1",
              )}
            >
              <span className={cn("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white", s.done ? "bg-emerald-500" : "bg-amber-400")}>{s.done ? <CheckCircle2 className="h-3 w-3" /> : i + 1}</span>
              <div className="flex-1"><div className="text-sm font-semibold text-ink leading-snug">{s.label}</div><div className="text-[11px] text-slate-600">{s.done ? "Done" : STEP_HINT[s.key]}</div></div>
              <ArrowRight className="h-3.5 w-3.5 mt-1 text-slate-400 opacity-0 group-hover:opacity-100 transition" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const STATUS_LABEL: Record<string, string> = { active: "Active", overdue: "Overdue", paid_off: "Paid off", written_off: "Written off" };

/** Full repayment behaviour: score, verdict, reasons, counts and % repaid per loan. */
export function RepaymentPanel({ repayment, highlightLoanId }: { repayment: RepaymentBehaviour; highlightLoanId?: number }) {
  const v = VERDICT[repayment.verdict];
  const r = repayment;
  const stat = (label: string, value: string, tone?: string) => (
    <div className="rounded-xl border bg-white p-3"><div className="text-[10px] uppercase tracking-[0.14em] text-slate-500 font-semibold">{label}</div><div className={cn("font-num text-lg font-semibold mt-0.5", tone)}>{value}</div></div>
  );
  return (
    <div className="space-y-5" data-testid="panel-repayment">
      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <div className={cn("rounded-2xl ring-1 ring-inset p-5 flex items-center gap-4", v.cls)}>
          <Gauge value={r.score ?? 0} size={96} stroke={9} className={v.ring} label={r.score === null ? "–" : String(r.score)} />
          <div>
            <div className="text-[10px] uppercase tracking-[0.16em] font-semibold opacity-80">Repayment score</div>
            <div className="font-display text-xl font-bold mt-0.5 flex items-center gap-1.5" data-testid="text-verdict"><v.icon className="h-5 w-5" />{v.label}</div>
            <div className="text-xs mt-0.5 opacity-90">{v.long}</div>
          </div>
        </div>
        <div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {stat("Paid on time", r.onTimeRate === null ? "–" : `${r.onTimeRate}%`, r.onTimeRate !== null && r.onTimeRate < 75 ? "text-amber-700" : "text-emerald-700")}
            {stat("On time · late · missed", `${r.onTime} · ${r.late} · ${r.missed}`, undefined)}
            {stat("Avg / worst days late", `${r.averageDaysLate} / ${r.worstDaysLate}`, r.worstDaysLate > 30 ? "text-rose-700" : undefined)}
            {stat("In arrears now", r.arrearsAmount ? `${kes(r.arrearsAmount, true)} · ${r.currentDaysPastDue}d` : "Nothing", r.arrearsAmount ? "text-rose-700" : "text-emerald-700")}
          </div>
          <ul className="mt-3 flex flex-wrap gap-2">
            {r.reasons.map((x) => <li key={x} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-700">{x}</li>)}
          </ul>
        </div>
      </div>
      {r.loans.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500 font-semibold">Repaid per loan</div>
          {r.loans.map((l) => (
            <div key={l.loanId} data-testid={`progress-loan-${l.loanId}`} className={cn("rounded-xl border p-3", l.loanId === highlightLoanId && "border-blue-300 bg-blue-50/40")}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-num font-semibold">{l.loanNumber} <span className="text-xs font-sans font-normal text-slate-500">· {STATUS_LABEL[l.status] ?? l.status}</span></span>
                <span className="text-xs text-slate-600 font-num">{kes(l.amountPaid)} of {kes(l.totalPayable)} · {l.installmentsDue} of {l.installmentsTotal} installments due · {l.onTime} on time, {l.late} late, {l.missed} missed</span>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <div className="h-2.5 flex-1 rounded-full bg-slate-100 overflow-hidden"><div className={cn("h-full rounded-full", l.status === "written_off" ? "bg-rose-500" : l.missed ? "bg-amber-500" : "bg-emerald-500")} style={{ width: `${Math.min(100, l.percentRepaid)}%` }} /></div>
                <span className="font-num text-sm font-semibold w-14 text-right">{l.percentRepaid}%</span>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="flex items-start gap-1.5 text-[11px] text-slate-500"><Info className="h-3.5 w-3.5 mt-px shrink-0" />Worked out from the loan schedules and payments received. Out of 100: on-time share 50, average lateness 25, nothing in arrears today 15, progress repaying 10. A write-off caps it at 10. 75+ with nothing overdue is eligible; under 50, over 60 days past due or any write-off is a liability; anything between is watch. Separate from the credit score a manager sets.</p>
    </div>
  );
}
