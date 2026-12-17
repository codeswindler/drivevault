import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { CheckCircle2, Inbox, Loader2, Smartphone, XCircle } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetMyPayOptions,
  useStartMyStk,
  useGetMyStk,
  getGetMyStkQueryKey,
  useStartLoanStk,
  useGetStk,
  getGetStkQueryKey,
  useListGatewayReceipts,
  useAssignGatewayReceipt,
  useDismissGatewayReceipt,
  useListLoans,
  type StkRequest,
  type GatewayReceipt,
} from "@workspace/api-client-react";
import { Shell } from "@/components/dialogs";
import { Field, NativeSelect, Panel, inputCls, useRefreshAll } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { errMsg, useAuth } from "@/lib/auth";
import { ago, kes } from "@/lib/format";
import { cn } from "@/lib/utils";

const DONE = new Set(["paid", "failed", "cancelled", "expired"]);
const toInt = (s: string) => Math.round(Number(s.replace(/[^\d]/g, "")) || 0);

/* ------------------------------------------------------------ borrower */

/** "Pay with M-Pesa": choose an amount, get a PIN prompt, watch it post. */
export function MpesaPayDialog({ open, onOpenChange, loanId: presetLoan }: { open: boolean; onOpenChange: (o: boolean) => void; loanId?: number }) {
  const { data: opts } = useGetMyPayOptions({ query: { queryKey: ["/api/me/pay-options"], enabled: open } });
  const start = useStartMyStk();
  const { toast } = useToast();
  const [loanId, setLoanId] = useState<number | null>(null);
  const [choice, setChoice] = useState<"due" | "next" | "full" | "other">("due");
  const [other, setOther] = useState("");
  const [phone, setPhone] = useState("");
  const [reqId, setReqId] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setReqId(null);
    setOther("");
  }, [open]);
  useEffect(() => {
    if (!opts || !open) return;
    const l = opts.loans.find((x) => x.loanId === presetLoan) ?? opts.loans[0];
    setLoanId(l?.loanId ?? null);
    setChoice(l && l.dueNow > 0 ? "due" : l?.nextAmount ? "next" : "full");
    setPhone(opts.phone ?? "");
  }, [opts, open, presetLoan]);

  const loan = opts?.loans.find((l) => l.loanId === loanId) ?? null;
  const amount = !loan ? 0 : choice === "due" ? loan.dueNow : choice === "next" ? (loan.nextAmount ?? 0) : choice === "full" ? loan.balance : toInt(other);
  const amountProblem = !loan ? "Choose a loan" : amount < 1 ? "Enter an amount" : amount > loan.balance ? `At most ${kes(loan.balance)}` : amount > 250_000 ? "M-Pesa allows at most KES 250,000 at a time" : null;
  const phoneOk = /^(\+?254|0)?[17]\d{8}$/.test(phone.replace(/\s/g, ""));

  const send = () =>
    loan &&
    start.mutate({ data: { loanId: loan.loanId, amount, phone } }, {
      onSuccess: (r) => setReqId(r.id),
      onError: (e) => toast({ title: "Prompt not sent", description: errMsg(e), variant: "destructive" }),
    });

  const options = loan
    ? ([
        loan.dueNow > 0 && { k: "due" as const, label: loan.overdue ? "Overdue now" : "Due now", amt: loan.dueNow },
        loan.nextAmount && loan.nextAmount !== loan.dueNow && { k: "next" as const, label: "Next installment", amt: loan.nextAmount },
        { k: "full" as const, label: "Clear the loan", amt: loan.balance },
      ].filter(Boolean) as { k: "due" | "next" | "full"; label: string; amt: number }[])
    : [];

  return (
    <Shell open={open} onOpenChange={onOpenChange} eyebrow="Pay with M-Pesa" title={reqId ? "Check your phone" : "Pay in one tap"} desc={reqId ? undefined : "We send a payment request to your phone. Enter your M-Pesa PIN to approve it and the payment goes straight onto your loan."}>
      <div className="p-6 space-y-5" data-testid="dialog-mpesa-pay">
        {reqId ? (
          <StkProgress id={reqId} mine onDone={() => undefined} onRetry={() => setReqId(null)} onClose={() => onOpenChange(false)} />
        ) : !opts ? (
          <div className="py-10 grid place-items-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
        ) : !opts.available ? (
          <p className="text-sm text-muted-foreground">Paying by prompt isn't available right now. Pay through M-Pesa Paybill <span className="font-num font-semibold text-foreground">{opts.paybillNumber}</span> with your loan number as the account.</p>
        ) : opts.loans.length === 0 ? (
          <p className="text-sm text-muted-foreground">You have no loan that needs paying.</p>
        ) : (
          <>
            {opts.demo && <div className="rounded-xl bg-amber-50 ring-1 ring-amber-200 px-3 py-2 text-xs text-amber-900" data-testid="note-demo">Demo mode: no real prompt is sent and no money moves. The payment is approved by itself after a few seconds.</div>}
            {opts.loans.length > 1 && (
              <Field label="Loan">
                <NativeSelect testId="select-pay-loan" value={String(loanId)} onChange={(v) => setLoanId(Number(v))}>
                  {opts.loans.map((l) => <option key={l.loanId} value={l.loanId}>{l.loanNumber} · {kes(l.balance)} left</option>)}
                </NativeSelect>
              </Field>
            )}
            <div>
              <div className="text-[11px] uppercase tracking-[0.14em] font-semibold text-muted-foreground mb-2">How much</div>
              <div className="grid grid-cols-2 gap-2">
                {options.map((o) => (
                  <button key={o.k} type="button" data-testid={`choice-${o.k}`} onClick={() => setChoice(o.k)} className={cn("rounded-xl border p-3 text-left transition", choice === o.k ? "border-primary bg-primary/5 ring-2 ring-primary/30" : "bg-white hover:border-slate-300")}>
                    <div className="text-xs text-muted-foreground">{o.label}</div>
                    <div className="font-num font-semibold text-lg">{kes(o.amt)}</div>
                  </button>
                ))}
                <button type="button" data-testid="choice-other" onClick={() => setChoice("other")} className={cn("rounded-xl border p-3 text-left transition", choice === "other" ? "border-primary bg-primary/5 ring-2 ring-primary/30" : "bg-white hover:border-slate-300")}>
                  <div className="text-xs text-muted-foreground">Another amount</div>
                  {choice === "other" ? (
                    <input autoFocus data-testid="input-pay-amount" inputMode="numeric" className="mt-0.5 w-full bg-transparent font-num font-semibold text-lg outline-none" placeholder="KES" value={other} onChange={(e) => setOther(e.target.value.replace(/[^\d,]/g, ""))} />
                  ) : <div className="font-semibold text-lg text-slate-400">Choose</div>}
                </button>
              </div>
              {amountProblem && (choice !== "other" || other) && <div className="mt-1.5 text-xs text-rose-600" data-testid="text-pay-problem">{amountProblem}{amount > 250_000 ? ". Pay in parts, or choose another amount." : ""}</div>}
            </div>
            <Field label="M-Pesa phone number" hint="The prompt goes to this phone.">
              <input data-testid="input-pay-phone" inputMode="tel" className={cn(inputCls, "font-num")} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Button data-testid="button-send-prompt" disabled={!!amountProblem || !phoneOk || start.isPending} onClick={send} className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-base">
              {start.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Smartphone className="h-4 w-4 mr-2" />}
              {amountProblem ? "Pay with M-Pesa" : `Send prompt for ${kes(amount)}`}
            </Button>
            <p className="text-[11px] text-center text-muted-foreground">Or pay through Paybill <span className="font-num">{opts.paybillNumber}</span>, account <span className="font-num">{loan?.loanNumber}</span>.</p>
          </>
        )}
      </div>
    </Shell>
  );
}

/** Live status of one prompt, polled every few seconds until it settles. */
function StkProgress({ id, mine, onRetry, onClose }: { id: number; mine: boolean; onDone: () => void; onRetry: () => void; onClose: () => void }) {
  const qc = useQueryClient();
  const refresh = useRefreshAll();
  const poll = (d?: StkRequest) => (d && DONE.has(d.status) ? false : 3000);
  const my = useGetMyStk(id, { query: { queryKey: getGetMyStkQueryKey(id), enabled: mine, refetchInterval: (q) => poll(q.state.data) } });
  const staff = useGetStk(id, { query: { queryKey: getGetStkQueryKey(id), enabled: !mine, refetchInterval: (q) => poll(q.state.data) } });
  const r = mine ? my.data : staff.data;
  const settled = r && DONE.has(r.status);
  useEffect(() => {
    if (r?.status === "paid") {
      if (mine) qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("/api/me/") });
      else refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r?.status]);

  if (!r) return <div className="py-10 grid place-items-center"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  return (
    <div className="text-center py-2" data-testid="stk-progress" data-status={r.status}>
      {!settled ? (
        <>
          <motion.div animate={{ y: [0, -6, 0] }} transition={{ repeat: Infinity, duration: 1.6 }} className="mx-auto h-20 w-14 rounded-2xl border-4 border-slate-800 bg-gradient-to-b from-emerald-50 to-white grid place-items-center shadow-lg">
            <Smartphone className="h-6 w-6 text-emerald-600" />
          </motion.div>
          <div className="mt-4 font-semibold text-lg">{kes(r.amount)} to {r.loanNumber}</div>
          <p className="text-sm text-muted-foreground mt-1">{mine ? r.message : `Waiting for the borrower to enter their PIN on ${r.phone}.`}</p>
          <div className="mt-4 inline-flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" />Waiting for M-Pesa{r.demo ? " (demo)" : ""}</div>
        </>
      ) : r.status === "paid" ? (
        <>
          <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}><CheckCircle2 className="mx-auto h-16 w-16 text-emerald-500" /></motion.div>
          <div className="mt-3 font-semibold text-xl">{kes(r.amount)} paid</div>
          <p className="text-sm text-muted-foreground mt-1">M-Pesa code <span className="font-num font-semibold text-foreground" data-testid="text-stk-receipt">{r.receipt}</span>. It's already on {r.loanNumber}.</p>
          <Button className="mt-5" data-testid="button-stk-done" onClick={onClose}>Done</Button>
        </>
      ) : (
        <>
          <XCircle className="mx-auto h-14 w-14 text-rose-500" />
          <div className="mt-3 font-semibold text-lg">Not paid</div>
          <p className="text-sm text-muted-foreground mt-1">{r.message}</p>
          <div className="mt-5 flex justify-center gap-2">
            <Button variant="outline" onClick={onClose}>Close</Button>
            <Button data-testid="button-stk-retry" onClick={onRetry}>Try again</Button>
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ staff */

/** Staff send the borrower a PIN prompt for this loan (as MVerify's cashiers do). */
export function StaffStkDialog({ open, onOpenChange, loan, phone: defaultPhone }: { open: boolean; onOpenChange: (o: boolean) => void; loan: { id: number; loanNumber: string; remainingBalance: number; arrearsAmount?: number | null }; phone: string }) {
  const start = useStartLoanStk();
  const { toast } = useToast();
  const [amount, setAmount] = useState("");
  const [phone, setPhone] = useState(defaultPhone);
  const [reqId, setReqId] = useState<number | null>(null);
  // Reset only when the dialog opens: a payment landing refreshes the loan, which must not wipe the result.
  useEffect(() => {
    if (open) {
      setReqId(null);
      setPhone(defaultPhone);
      setAmount(String(loan.arrearsAmount && loan.arrearsAmount > 0 ? loan.arrearsAmount : ""));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const amt = toInt(amount);
  const problem = amt < 1 ? "Enter an amount" : amt > loan.remainingBalance ? `At most ${kes(loan.remainingBalance)}` : null;
  return (
    <Shell open={open} onOpenChange={onOpenChange} eyebrow="Send M-Pesa prompt" title={loan.loanNumber} desc={reqId ? undefined : "The borrower gets a PIN prompt on their phone. When they approve, the payment posts to this loan by itself."}>
      <div className="p-6 space-y-4" data-testid="dialog-staff-stk">
        {reqId ? (
          <StkProgress id={reqId} mine={false} onDone={() => undefined} onRetry={() => setReqId(null)} onClose={() => onOpenChange(false)} />
        ) : (
          <>
            <Field label="Amount (KES)" hint={`${kes(loan.remainingBalance)} left on the loan`}><input data-testid="input-staff-stk-amount" inputMode="numeric" className={cn(inputCls, "font-num")} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d,]/g, ""))} /></Field>
            <Field label="Borrower's M-Pesa number"><input data-testid="input-staff-stk-phone" className={cn(inputCls, "font-num")} value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button data-testid="button-staff-send-prompt" disabled={!!problem || start.isPending} onClick={() => start.mutate({ id: loan.id, data: { amount: amt, phone } }, { onSuccess: (r) => setReqId(r.id), onError: (e) => toast({ title: "Prompt not sent", description: errMsg(e), variant: "destructive" }) })}>
                {start.isPending ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Smartphone className="h-4 w-4 mr-1.5" />}{problem ?? `Send prompt for ${kes(amt)}`}
              </Button>
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}

/** Money M-Pesa confirmed that couldn't go onto a loan by itself. Nothing is lost: staff decide. */
export function UnmatchedReceiptsPanel() {
  const { can } = useAuth();
  const { data } = useListGatewayReceipts({ query: { queryKey: ["/api/gateway/receipts"], refetchInterval: 20_000 } });
  if (!data || data.unmatchedCount === 0) return null;
  return (
    <Panel
      testId="panel-unmatched"
      className="mb-5 border-amber-200"
      title={<span className="flex items-center gap-2"><Inbox className="h-5 w-5 text-amber-600" />M-Pesa payments to match <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">{data.unmatchedCount}</span></span>}
    >
      <p className="px-5 -mt-1 mb-2 text-xs text-muted-foreground">Safaricom confirmed these, but they couldn't be posted by themselves, usually because the payer typed the wrong account. Post each one to the right loan, or set it aside once refunded.</p>
      <div className="divide-y">{data.receipts.map((r) => <ReceiptRow key={r.id} r={r} canAct={can("payments.confirm")} />)}</div>
    </Panel>
  );
}

function ReceiptRow({ r, canAct }: { r: GatewayReceipt; canAct: boolean }) {
  const { data: loans } = useListLoans(undefined, { query: { queryKey: ["/api/loans", "payable"], enabled: canAct } });
  const assign = useAssignGatewayReceipt();
  const dismiss = useDismissGatewayReceipt();
  const refresh = useRefreshAll();
  const qc = useQueryClient();
  const { toast } = useToast();
  const payable = useMemo(() => (loans ?? []).filter((l) => ["active", "overdue", "written_off"].includes(l.status)), [loans]);
  const [loanId, setLoanId] = useState(String(r.loanId ?? ""));
  const [note, setNote] = useState("");
  const [setAside, setSetAside] = useState(false);
  const done = () => { qc.invalidateQueries({ queryKey: ["/api/gateway/receipts"] }); refresh(); };
  const fail = (e: unknown) => toast({ title: "Not done", description: errMsg(e), variant: "destructive" });
  return (
    <div className="px-5 py-3 flex flex-col lg:flex-row lg:items-center gap-3" data-testid={`row-receipt-${r.id}`}>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2"><span className="font-num font-semibold">{kes(r.amount)}</span><span className="font-num text-xs text-slate-500">{r.transId}</span><span className="text-xs text-slate-400">· {ago(r.paidAt)}</span></div>
        <div className="text-xs text-slate-600">{r.payerName ?? "Unknown payer"}{r.phone ? ` · ${r.phone}` : ""} · typed account <span className="font-num font-semibold">"{r.accountReference ?? ""}"</span></div>
        <div className="text-xs text-amber-700">{r.reason}</div>
      </div>
      {canAct && (setAside ? (
        <div className="flex items-center gap-2">
          <input className={cn(inputCls, "h-9 w-64")} placeholder="What happened, e.g. refunded to sender" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button size="sm" variant="ghost" onClick={() => setSetAside(false)}>Back</Button>
          <Button size="sm" variant="outline" disabled={note.trim().length < 3 || dismiss.isPending} onClick={() => dismiss.mutate({ id: r.id, data: { note } }, { onSuccess: () => { done(); toast({ title: "Set aside" }); }, onError: fail })}>Set aside</Button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <NativeSelect testId={`select-receipt-loan-${r.id}`} className="h-9 w-56 text-xs" value={loanId} onChange={setLoanId}>
            <option value="">Choose the loan…</option>
            {payable.map((l) => <option key={l.id} value={l.id}>{l.loanNumber} · {l.customerName} · {kes(l.remainingBalance)}</option>)}
          </NativeSelect>
          <Button size="sm" data-testid={`button-assign-receipt-${r.id}`} disabled={!loanId || assign.isPending} onClick={() => assign.mutate({ id: r.id, data: { loanId: Number(loanId) } }, { onSuccess: (x) => { done(); toast({ title: "Posted", description: `${kes(r.amount)} to ${x.loanNumber}` }); }, onError: fail })}>Post</Button>
          <Button size="sm" variant="ghost" onClick={() => setSetAside(true)}>Set aside</Button>
        </div>
      ))}
    </div>
  );
}
