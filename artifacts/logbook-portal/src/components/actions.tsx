import { useEffect, useState, type ReactNode } from "react";
import { Check, Loader2, Undo2, X } from "lucide-react";
import {
  useApproveLoan,
  useDeclineLoan,
  useWriteOffLoan,
  useConfirmPayment,
  useRejectPayment,
  useReversePayment,
  type LoanWithDetails,
  type PaymentWithDetails,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, inputCls, useRefreshAll } from "@/components/kit";
import { useToast } from "@/hooks/use-toast";
import { errMsg, useAuth } from "@/lib/auth";
import { kes, nairobiToday } from "@/lib/format";
import { cn } from "@/lib/utils";

/** A small confirm dialog that asks for a reason (kept in the audit trail). */
export function ReasonDialog({
  open, onOpenChange, title, body, confirmLabel, danger, pending, onConfirm, children, needReason = true, placeholder,
}: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; body: ReactNode; confirmLabel: string; danger?: boolean; pending?: boolean;
  onConfirm: (reason: string) => void; children?: ReactNode; needReason?: boolean; placeholder?: string;
}) {
  const [reason, setReason] = useState("");
  useEffect(() => { if (open) setReason(""); }, [open]);
  const ok = !needReason || reason.trim().length >= 3;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">{title}</DialogTitle>
          <DialogDescription asChild><div className="text-sm text-muted-foreground">{body}</div></DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {children}
          {needReason && (
            <Field label="Reason" hint="Saved in the audit trail with your name.">
              <textarea data-testid="input-reason" autoFocus rows={3} maxLength={300} className={cn(inputCls, "h-auto py-2")} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} />
            </Field>
          )}
        </div>
        <div className="flex justify-end gap-2 mt-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button data-testid="button-confirm-action" variant={danger ? "destructive" : "default"} disabled={!ok || pending} onClick={() => onConfirm(reason.trim())}>
            {pending && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}{confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type LoanAction = "approve" | "decline" | "write_off";

/** Approve / decline / write-off dialogs for one loan. */
export function LoanActionDialog({ loan, action, onClose }: { loan: LoanWithDetails; action: LoanAction | null; onClose: () => void }) {
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const approve = useApproveLoan();
  const decline = useDeclineLoan();
  const writeOff = useWriteOffLoan();
  const [disbursedOn, setDisbursedOn] = useState(nairobiToday());
  useEffect(() => { if (action) setDisbursedOn(nairobiToday()); }, [action]);
  const done = (title: string) => () => { refresh(); toast({ title, description: loan.loanNumber }); onClose(); };
  const fail = (e: unknown) => toast({ title: "Not done", description: errMsg(e), variant: "destructive" });
  const open = (a: LoanAction) => action === a;

  return (
    <>
      <ReasonDialog
        open={open("approve")} onOpenChange={(o) => !o && onClose()}
        title={`Approve ${loan.loanNumber}?`}
        body={<>This disburses <b>{kes(loan.principalAmount)}</b> to {loan.customerName} over {loan.termMonths} months and places the logbook for <b>{loan.vehicleReg}</b> under lien.</>}
        confirmLabel="Approve and disburse" needReason={false} pending={approve.isPending}
        onConfirm={() => approve.mutate({ id: loan.id, data: { disbursedOn } }, { onSuccess: done("Loan approved and disbursed"), onError: fail })}
      >
        <Field label="Date money was paid out" hint="Today, or up to 31 days back if it went out earlier. The first installment falls due one month later.">
          <input data-testid="input-disbursed-on" type="date" max={nairobiToday()} min={nairobiToday(-31)} className={inputCls} value={disbursedOn} onChange={(e) => setDisbursedOn(e.target.value)} />
        </Field>
      </ReasonDialog>
      <ReasonDialog
        open={open("decline")} onOpenChange={(o) => !o && onClose()}
        title={`Decline ${loan.loanNumber}?`} body={<>The application from {loan.customerName} for {kes(loan.principalAmount)} will be closed. The vehicle becomes free for another application.</>}
        confirmLabel="Decline application" danger pending={decline.isPending} placeholder="e.g. Valuation too low for amount requested"
        onConfirm={(reason) => decline.mutate({ id: loan.id, data: { reason } }, { onSuccess: done("Application declined"), onError: fail })}
      />
      <ReasonDialog
        open={open("write_off")} onOpenChange={(o) => !o && onClose()}
        title={`Write off ${loan.loanNumber}?`}
        body={<>The remaining <b>{kes(loan.remainingBalance)}</b> moves out of the active book and into losses. Any later recovery can still be posted against it, and the logbook stays held.</>}
        confirmLabel="Write off" danger pending={writeOff.isPending} placeholder="e.g. Borrower unreachable 120+ days, vehicle not located"
        onConfirm={(reason) => writeOff.mutate({ id: loan.id, data: { reason } }, { onSuccess: done("Loan written off"), onError: fail })}
      />
    </>
  );
}

/** Confirm / reject (pending) and reverse (completed) buttons for a payment row. */
export function PaymentActions({ p }: { p: PaymentWithDetails }) {
  const { can } = useAuth();
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const confirm = useConfirmPayment();
  const reject = useRejectPayment();
  const reverse = useReversePayment();
  const [dialog, setDialog] = useState<"reject" | "reverse" | null>(null);
  const fail = (e: unknown) => toast({ title: "Not done", description: errMsg(e), variant: "destructive" });
  const btn = "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset transition-colors disabled:opacity-50";

  if (p.status === "pending" && can("payments.confirm")) {
    return (
      <span className="inline-flex gap-1.5">
        <button
          data-testid={`button-confirm-payment-${p.id}`} disabled={confirm.isPending}
          className={cn(btn, "bg-emerald-50 text-emerald-700 ring-emerald-600/20 hover:bg-emerald-100")}
          onClick={() => confirm.mutate({ id: p.id }, { onSuccess: () => { refresh(); toast({ title: "Payment confirmed", description: `${kes(p.amount)} applied to ${p.loanNumber}` }); }, onError: fail })}
        >
          {confirm.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}Confirm
        </button>
        <button data-testid={`button-reject-payment-${p.id}`} className={cn(btn, "bg-white text-slate-600 ring-slate-300 hover:bg-slate-50")} onClick={() => setDialog("reject")}><X className="h-3 w-3" />Reject</button>
        <ReasonDialog
          open={dialog === "reject"} onOpenChange={(o) => !o && setDialog(null)}
          title="Reject this payment report?" body={<>{p.customerName} reported {kes(p.amount)} with reference <span className="font-num">{p.referenceCode}</span>. Reject it only if it is not on the statement.</>}
          confirmLabel="Reject" danger pending={reject.isPending} placeholder="e.g. Code not found on M-Pesa statement"
          onConfirm={(reason) => reject.mutate({ id: p.id, data: { reason } }, { onSuccess: () => { refresh(); setDialog(null); toast({ title: "Payment rejected" }); }, onError: fail })}
        />
      </span>
    );
  }
  if (p.status === "completed" && can("payments.reverse")) {
    return (
      <>
        <button data-testid={`button-reverse-payment-${p.id}`} className={cn(btn, "bg-white text-rose-700 ring-rose-200 hover:bg-rose-50")} onClick={() => setDialog("reverse")}><Undo2 className="h-3 w-3" />Reverse</button>
        <ReasonDialog
          open={dialog === "reverse"} onOpenChange={(o) => !o && setDialog(null)}
          title={`Reverse ${kes(p.amount)}?`} body={<>Payment <span className="font-num">{p.referenceCode}</span> on {p.loanNumber} will be taken off the loan and the balance and arrears recalculated. Use this for bounced or mis-posted payments.</>}
          confirmLabel="Reverse payment" danger pending={reverse.isPending} placeholder="e.g. Cheque bounced / posted to wrong loan"
          onConfirm={(reason) => reverse.mutate({ id: p.id, data: { reason } }, { onSuccess: () => { refresh(); setDialog(null); toast({ title: "Payment reversed", description: "Balances recalculated" }); }, onError: fail })}
        />
      </>
    );
  }
  return null;
}
