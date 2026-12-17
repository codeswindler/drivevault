import { Link } from "wouter";
import { motion } from "framer-motion";
import { useState } from "react";
import { Satellite, BookLock, Link2, Car, Gauge, Loader2 } from "lucide-react";
import { useUpdateVehicle, type Vehicle, type LoanWithDetails, type PaymentWithDetails, type CustodyStatus, type TrackerStatus } from "@workspace/api-client-react";
import { errMsg, useAuth } from "@/lib/auth";
import { Plate, StatusPill, NativeSelect, useRefreshAll, Bar, inputCls } from "@/components/kit";
import { useToast } from "@/hooks/use-toast";
import { kes, fmtDate, asPct, CUSTODY_STATUS, TRACKER_STATUS, LOAN_STATUS, PAYMENT_STATUS, METHOD_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";

export function VehicleCard({ v, owner, controls = true, i = 0 }: { v: Vehicle; owner?: { id: number; name: string }; controls?: boolean; i?: number }) {
  const update = useUpdateVehicle();
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const { can } = useAuth();
  const patch = (data: { logbookCustodyStatus?: CustodyStatus; trackerStatus?: TrackerStatus }) => {
    if (data.logbookCustodyStatus === "released" && !window.confirm(`Release the logbook for ${v.registrationNumber} back to the owner? Only do this once it has been handed over.`)) return;
    update.mutate({ id: v.id, data }, {
      onSuccess: () => { refresh(); toast({ title: "Vehicle updated", description: `${v.registrationNumber} · ${data.logbookCustodyStatus ? CUSTODY_STATUS[data.logbookCustodyStatus].label : TRACKER_STATUS[data.trackerStatus ?? "active"].label}` }); },
      onError: (e) => toast({ title: "Not changed", description: errMsg(e), variant: "destructive" }),
    });
  };
  // Custody moves the screen offers: under lien is set only by approving a loan, and releasing is a manager's job.
  const custodyOptions = (Object.keys(CUSTODY_STATUS) as CustodyStatus[]).filter((k) => {
    if (k === v.logbookCustodyStatus) return true;
    if (k === "under_lien") return false;
    if (k === "released") return can("collateral.release") && !v.openLoanId;
    if (v.logbookCustodyStatus === "under_lien" && v.openLoanId) return false; // the lien holds while the loan is open
    if (k === "pending_verification") return v.logbookCustodyStatus !== "under_lien";
    return true;
  });
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className={cn("lift rounded-2xl border border-card-border bg-card overflow-hidden", update.isPending && "opacity-70")} data-testid={`card-vehicle-${v.id}`}>
      <div className="p-5 pb-4 bg-[linear-gradient(135deg,hsl(var(--ink)),hsl(var(--petrol)))] text-parchment relative overflow-hidden">
        <div className="absolute inset-0 vault-grid opacity-60" />
        <div className="relative flex items-start justify-between">
          <div>
            <Plate reg={v.registrationNumber} testId={`text-reg-${v.id}`} />
            <div className="font-display text-xl mt-3">{v.year} {v.make} {v.model}</div>
            <div className="text-xs text-parchment/60">{v.color}{owner && <> · <Link href={`/customers/${owner.id}`} className="underline-offset-2 hover:underline">{owner.name}</Link></>}</div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[10px] uppercase tracking-widest text-slate-300">{v.valuationConfirmed ? "Valuation" : "Owner's estimate"}</div>
            <div className="font-num text-white font-semibold whitespace-nowrap">{kes(v.valuationAmount)}</div>
            {!v.valuationConfirmed && <span className="mt-1 inline-block rounded-full bg-amber-400/90 px-2 py-0.5 text-[10px] font-bold text-slate-900">Not inspected</span>}
          </div>
        </div>
        <Car className="absolute -right-4 -bottom-6 h-24 w-24 text-white/[0.06]" strokeWidth={1.2} />
      </div>
      <div className="p-5 space-y-3">
        {controls && !v.valuationConfirmed && <ConfirmValuation v={v} />}
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div><div className="text-muted-foreground">Logbook no.</div><div className="font-num">{v.logbookNumber}</div></div>
          <div><div className="text-muted-foreground">Chassis</div><div className="font-num truncate">{v.chassisNumber}</div></div>
        </div>
        {controls ? (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-widest text-muted-foreground mb-1"><BookLock className="h-3 w-3" />Custody</div>
              <NativeSelect testId={`select-custody-${v.id}`} className="h-9 text-xs" value={v.logbookCustodyStatus} onChange={(val) => patch({ logbookCustodyStatus: val as CustodyStatus })}>
                {custodyOptions.map((k) => <option key={k} value={k}>{CUSTODY_STATUS[k].label}</option>)}
              </NativeSelect>
            </div>
            <div>
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-widest text-muted-foreground mb-1"><Satellite className="h-3 w-3" />Tracker</div>
              <NativeSelect testId={`select-tracker-${v.id}`} className="h-9 text-xs" value={v.trackerStatus} onChange={(val) => patch({ trackerStatus: val as TrackerStatus })}>
                {Object.entries(TRACKER_STATUS).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
              </NativeSelect>
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusPill map={CUSTODY_STATUS} value={v.logbookCustodyStatus} testId={`status-custody-${v.id}`} />
          <StatusPill map={TRACKER_STATUS} value={v.trackerStatus} />
          {v.openLoanId && <Link href={`/loans/${v.openLoanId}`} className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"><Link2 className="h-3 w-3" />{v.openLoanNumber}</Link>}
        </div>
      </div>
    </motion.div>
  );
}

const rowAccent: Record<string, string> = {
  active: "border-l-blue-500",
  overdue: "border-l-rose-500",
  pending_approval: "border-l-indigo-500",
  paid_off: "border-l-emerald-500",
  declined: "border-l-slate-300",
  written_off: "border-l-rose-900",
};

export function LoanTable({ loans, showCustomer = true, actions }: { loans: LoanWithDetails[]; showCustomer?: boolean; actions?: (l: LoanWithDetails) => React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-[11px] uppercase tracking-[0.12em] text-slate-500 bg-slate-50/80 border-b">
          <th className="px-4 py-3 font-semibold">Loan</th>{showCustomer && <th className="px-2.5 py-3 font-semibold">Borrower</th>}<th className="px-2.5 py-3 font-semibold">Collateral</th><th className="px-2.5 py-3 font-semibold">Status</th><th className="px-2.5 py-3 font-semibold text-right">Principal</th><th className="px-2.5 py-3 font-semibold min-w-[120px]">Repaid</th><th className="px-2.5 py-3 font-semibold">Due</th>{actions && <th className="px-4 py-3" />}
        </tr></thead>
        <tbody>
          {loans.map((l) => {
            const prog = l.totalPayable ? (l.amountPaid / l.totalPayable) * 100 : 0;
            return (
              <tr key={l.id} className={`border-t border-l-[3px] ${rowAccent[l.status] ?? "border-l-transparent"} hover:bg-blue-50/45 transition-colors group`} data-testid={`row-loan-${l.id}`}>
                <td className="px-4 py-3.5 whitespace-nowrap"><Link href={`/loans/${l.id}`} className="font-num font-semibold text-slate-900 group-hover:text-blue-600 transition-colors" data-testid={`link-loan-${l.id}`}>{l.loanNumber}</Link><div className="text-[11px] text-slate-500">{l.termMonths} mo · LTV {asPct(l.ltvRatio).toFixed(0)}%</div></td>
                {showCustomer && <td className="px-2.5 py-3.5"><Link href={`/customers/${l.customerId}`} className="font-semibold text-slate-900 hover:text-blue-600 transition-colors">{l.customerName}</Link><div className="text-[11px] text-slate-500 font-num whitespace-nowrap">{l.customerPhone}</div></td>}
                <td className="px-2.5 py-3.5"><Plate reg={l.vehicleReg} /><div className="text-[11px] text-slate-500 mt-1">{l.vehicleLabel}</div></td>
                <td className="px-2.5 py-3.5"><StatusPill map={LOAN_STATUS} value={l.status} testId={`status-loan-${l.id}`} /></td>
                <td className="px-2.5 py-3.5 text-right font-num font-semibold text-slate-900 whitespace-nowrap">{kes(l.principalAmount)}</td>
                <td className="px-2.5 py-3.5"><div className="flex justify-between text-[11px] mb-1 font-num"><span className="font-medium text-slate-700">{kes(l.amountPaid, true)}</span><span className="text-slate-500">{prog.toFixed(0)}%</span></div><Bar value={prog} tone={l.status === "overdue" ? "bad" : l.status === "paid_off" ? "petrol" : "brass"} /></td>
                <td className="px-2.5 py-3.5 text-xs font-num whitespace-nowrap text-slate-600">
                  {l.status === "paid_off" ? "Closed" : l.status === "declined" ? "-" : fmtDate(l.nextDueDate, "d MMM")}
                  {l.arrearsAmount > 0 && <div className="text-[11px] text-rose-600 font-semibold">{kes(l.arrearsAmount, true)} late · {l.daysPastDue}d</div>}
                </td>
                {actions && <td className="px-4 py-3.5 text-right whitespace-nowrap">{actions(l)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const methodTone: Record<string, string> = { mpesa: "bg-emerald-50 text-emerald-700", bank_transfer: "bg-blue-50 text-blue-700", card: "bg-indigo-50 text-indigo-700", cash: "bg-slate-100 text-slate-600" };

export function PaymentTable({ payments, showCustomer = true, actions }: { payments: PaymentWithDetails[]; showCustomer?: boolean; actions?: (p: PaymentWithDetails) => React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
          <th className="px-5 py-3 font-semibold">Date</th>{showCustomer && <th className="px-3 py-3 font-semibold">Borrower</th>}<th className="px-3 py-3 font-semibold">Loan</th><th className="px-3 py-3 font-semibold">Method</th><th className="px-3 py-3 font-semibold">Reference</th><th className="px-3 py-3 font-semibold">Status</th><th className="px-5 py-3 font-semibold text-right">Amount</th>{actions && <th className="px-4 py-3" />}
        </tr></thead>
        <tbody>
          {payments.map((p) => (
            <tr key={p.id} className="border-t hover:bg-brass/[0.06] transition-colors" data-testid={`row-payment-${p.id}`}>
              <td className="px-5 py-3 font-num text-xs whitespace-nowrap">{fmtDate(p.paidAt, "d MMM yyyy")}{p.recordedByName && <div className="text-[11px] text-muted-foreground font-sans">by {p.recordedByName}</div>}</td>
              {showCustomer && <td className="px-3"><Link href={`/customers/${p.customerId}`} className="hover:underline">{p.customerName}</Link></td>}
              <td className="px-3 whitespace-nowrap"><Link href={`/loans/${p.loanId}`} className="font-num hover:underline">{p.loanNumber}</Link><div className="text-[11px] text-muted-foreground font-num">{p.vehicleReg}</div></td>
              <td className="px-3"><span className={cn("rounded-md px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap", methodTone[p.paymentMethod])}>{METHOD_LABEL[p.paymentMethod]}</span></td>
              <td className="px-3 font-num text-xs">{p.referenceCode}</td>
              <td className="px-3"><StatusPill map={PAYMENT_STATUS} value={p.status} testId={`status-payment-${p.id}`} />{p.reversalReason && <div className="text-[11px] text-muted-foreground mt-0.5 max-w-[220px] truncate" title={p.reversalReason}>{p.reversalReason}</div>}</td>
              <td className={cn("px-5 text-right font-num font-semibold whitespace-nowrap", (p.status === "reversed" || p.status === "rejected") && "line-through text-muted-foreground")}>{kes(p.amount)}</td>
              {actions && <td className="px-4 text-right whitespace-nowrap">{actions(p)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Turn a borrower's own estimate into a staff valuation after inspection. */
function ConfirmValuation({ v }: { v: Vehicle }) {
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState(v.valuationAmount.toLocaleString("en-KE"));
  const update = useUpdateVehicle();
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const amount = Number(val.replace(/[^\d]/g, "")) || 0;
  if (!open) {
    return (
      <button data-testid={`button-confirm-valuation-${v.id}`} onClick={() => setOpen(true)} className="w-full flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-left text-xs text-amber-900 hover:border-amber-300">
        <Gauge className="h-4 w-4 shrink-0" />
        <span className="flex-1"><span className="font-semibold">Inspect and confirm the value.</span> Loans on this car can't be approved until staff do.</span>
      </button>
    );
  }
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2">
      <div className="text-[11px] font-semibold text-amber-900">Value after inspection (KES)</div>
      <div className="flex gap-2">
        <input data-testid={`input-valuation-${v.id}`} autoFocus inputMode="numeric" value={val} onChange={(e) => setVal((Number(e.target.value.replace(/[^\d]/g, "")) || 0).toLocaleString("en-KE"))} className={cn(inputCls, "h-8 bg-white font-num text-xs")} />
        <button data-testid={`button-save-valuation-${v.id}`}
          disabled={amount < 50_000 || update.isPending}
          onClick={() => update.mutate({ id: v.id, data: { valuationAmount: amount } }, {
            onSuccess: () => { toast({ title: "Valuation confirmed", description: `${v.registrationNumber} at ${kes(amount)}` }); refresh(); },
            onError: (e) => toast({ title: "Not saved", description: errMsg(e), variant: "destructive" }),
          })}
          className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-white disabled:opacity-50"
        >{update.isPending && <Loader2 className="h-3 w-3 animate-spin" />}Confirm</button>
      </div>
    </div>
  );
}
