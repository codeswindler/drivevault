import { useState } from "react";
import { Link, useParams } from "wouter";
import { motion } from "framer-motion";
import { Smartphone, ArrowLeft, Eye, ShieldCheck, Wallet, Plus, CalendarDays, Car, Lock, Satellite, Phone, FileText, MessagesSquare } from "lucide-react";
import { ApplicationTracker, DocumentsPanel } from "@/components/onboarding";
import { openChat } from "@/components/chat";
import {
  useGetMyPortal,
  useGetCustomerPortal,
  getGetCustomerPortalQueryKey,
  type CustomerPortalSummary,
} from "@workspace/api-client-react";
import { AnimatedNumber, Ring, Bone, ErrorState, EmptyState, StatusPill, Plate, Panel, Bar } from "@/components/kit";
import { LoanDialog, PaymentDialog } from "@/components/dialogs";
import { MpesaPayDialog } from "@/components/mpesa-pay";
import { useGetMyPayOptions } from "@workspace/api-client-react";
import { PaymentTable } from "@/components/rows";
import { Button } from "@/components/ui/button";
import { kes, fmtDate, initials, LOAN_STATUS, INSTALLMENT_STATUS, CUSTODY_STATUS, TRACKER_STATUS } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAYABLE = new Set(["active", "overdue", "written_off"]);

/** The signed-in borrower's own account. */
export default function Portal() {
  const { data, isLoading, isError, refetch } = useGetMyPortal();
  if (isError) return <Panel><ErrorState onRetry={() => refetch()} message="We couldn't open your account right now. Please try again." /></Panel>;
  if (isLoading || !data) return <PortalSkeleton />;
  return <PortalView data={data} />;
}

/** Staff see exactly what a borrower sees, read-only. */
export function PortalPreview() {
  const id = Number(useParams<{ id: string }>().id);
  const { data, isLoading, isError, refetch } = useGetCustomerPortal(id, { query: { enabled: !!id, queryKey: getGetCustomerPortalQueryKey(id) } });
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6 rounded-xl bg-blue-50 ring-1 ring-blue-200 px-4 py-3 text-sm text-blue-900">
        <span className="flex items-center gap-2"><Eye className="h-4 w-4" />Preview of the borrower portal. Buttons are disabled here.</span>
        <Link href={`/customers/${id}`} className="inline-flex items-center gap-1 font-semibold hover:underline"><ArrowLeft className="h-4 w-4" />Back to borrower</Link>
      </div>
      {isError ? <Panel><ErrorState onRetry={() => refetch()} /></Panel> : isLoading || !data ? <PortalSkeleton /> : <PortalView data={data} preview />}
    </div>
  );
}

function PortalSkeleton() {
  return <div className="space-y-4"><Bone className="h-16 w-2/3" /><Bone className="h-64" /><div className="grid md:grid-cols-2 gap-4"><Bone className="h-48" /><Bone className="h-48" /></div></div>;
}

function PortalView({ data, preview = false }: { data: CustomerPortalSummary; preview?: boolean }) {
  const [pay, setPay] = useState(false);
  const [mpesa, setMpesa] = useState(false);
  const [apply, setApply] = useState(false);
  const payOpts = useGetMyPayOptions({ query: { queryKey: ["/api/me/pay-options"], enabled: !preview } });
  const canStk = !preview && !!payOpts.data?.available;
  const firstName = data.customer.fullName.split(" ")[0] ?? "";
  const hasActive = data.loans.some((l) => PAYABLE.has(l.status) && l.remainingBalance > 0);
  const overdue = data.loans.some((l) => l.status === "overdue");
  const pendingApp = data.loans.some((l) => l.status === "pending_approval");
  const pendingPayments = data.payments.filter((p) => p.status === "pending");
  const onboarding = data.customer.kycStatus !== "verified" || pendingApp;
  // A new applicant has no balance, schedule or receipts yet: don't show empty money panels.
  const hasHistory = data.loans.some((l) => l.status !== "pending_approval" && l.status !== "declined");
  const unreadFromUs = data.messages.filter((m) => m.direction === "outbound" && !m.readAt).slice(-1)[0];

  return (
    <div>
      {!preview && <div className="text-xs text-muted-foreground flex items-center gap-2 mb-6"><ShieldCheck className="h-4 w-4 text-ok" />Secure session. You'll be signed out automatically after 2 hours.</div>}
      {pendingPayments.length > 0 && (
        <div className="mb-5 rounded-xl bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900" data-testid="banner-pending-payments">
          We're confirming {pendingPayments.length === 1 ? "your payment" : `${pendingPayments.length} payments`} of {kes(pendingPayments.reduce((a, p) => a + p.amount, 0))}. Your balance updates once it's matched to our statement.
        </div>
      )}
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }} className="space-y-6">
          <div className="flex items-center gap-4">
            <div className="h-14 w-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white grid place-items-center font-display text-xl shadow-md shadow-blue-600/20">{initials(data.customer.fullName)}</div>
            <div>
              <h1 className="font-display text-3xl md:text-4xl font-bold" data-testid="text-portal-greeting">Habari, {firstName}.</h1>
              <p className="text-muted-foreground text-sm">{overdue ? "A payment is overdue. Clearing it keeps your logbook safe and your record clean." : hasActive ? "Your account is in good standing. Here's where things are." : pendingApp ? "Your application is with our credit team. We'll call you soon." : "No active loans right now. Your car could unlock funds today."}</p>
            </div>
          </div>

          {onboarding && (
            <>
              <ApplicationTracker customer={data.customer} vehicles={data.vehicles} loans={data.loans} documents={data.documents} missingDocuments={data.missingDocuments} supportPhone={data.supportPhone} />
              <Panel title={<span className="flex items-center gap-2"><FileText className="h-4 w-4 text-brass" />Your documents</span>} action={!preview && <button data-testid="button-open-chat-inline" onClick={openChat} className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary hover:bg-primary/15"><MessagesSquare className="h-3.5 w-3.5" />Questions? Chat with us</button>}>
                <div className="px-5 pb-5"><DocumentsPanel documents={data.documents} mode={preview ? "preview" : "borrower"} vehicles={data.vehicles} /></div>
              </Panel>
            </>
          )}
          {!onboarding && unreadFromUs && !unreadFromUs.body.startsWith("We could not accept") && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-sm text-indigo-950 flex gap-3 items-start" data-testid="banner-latest-message">
              <MessagesSquare className="h-4 w-4 mt-0.5 shrink-0 text-indigo-600" />
              <div className="flex-1"><span className="font-semibold">New message from us · {fmtDate(unreadFromUs.createdAt, "d MMM")}</span><br />{unreadFromUs.body}</div>
              {!preview && <button onClick={openChat} className="shrink-0 rounded-full bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white">Reply</button>}
            </div>
          )}

          {hasHistory && <div className="grid lg:grid-cols-[1.5fr_1fr] gap-5">
            <div className="rounded-3xl hero-vault text-white p-6 md:p-8 relative overflow-hidden shadow-xl shadow-slate-900/15">
              <div className="absolute -right-24 -bottom-24 h-72 w-72 rounded-full bg-blue-500/15 blur-3xl pointer-events-none" />
              <div className="relative flex flex-col md:flex-row gap-8 md:items-center">
                <div className="flex-1">
                  <div className="flex items-center gap-2"><span className="text-[10px] uppercase tracking-[0.22em] text-slate-400 font-semibold">Outstanding balance</span>{overdue && <StatusPill map={LOAN_STATUS} value="overdue" />}</div>
                  <AnimatedNumber value={data.totalOutstanding} format={(n) => kes(n)} className="block text-4xl md:text-5xl font-bold mt-2 tracking-tight" />
                  <div className="grid grid-cols-2 gap-4 mt-6 text-sm">
                    <div><div className="text-slate-400 text-xs">Repaid so far</div><div className="font-num text-emerald-300 font-semibold">{kes(data.totalPaid)}</div></div>
                    <div><div className="text-slate-400 text-xs">Total borrowed</div><div className="font-num text-sky-200 font-semibold">{kes(data.totalBorrowed)}</div></div>
                    {data.arrearsAmount > 0 && <div className="col-span-2"><div className="text-slate-400 text-xs">Overdue now</div><div className="font-num text-rose-300 font-semibold" data-testid="text-portal-arrears">{kes(data.arrearsAmount)}</div></div>}
                  </div>
                  <div className="flex flex-wrap gap-2 mt-7">
                    {canStk && hasActive && <Button data-testid="button-pay-mpesa" onClick={() => setMpesa(true)} className="bg-emerald-500 text-white hover:bg-emerald-600 h-11 px-5 rounded-full shadow-lg shadow-emerald-600/30"><Smartphone className="h-4 w-4 mr-2" />Pay with M-Pesa</Button>}
                    <Button data-testid="button-make-repayment" disabled={!hasActive || preview} onClick={() => setPay(true)} className={canStk && hasActive ? "h-11 px-5 rounded-full bg-white/5 text-white border border-white/20 hover:bg-white/10" : "bg-primary text-white hover:bg-primary/90 h-11 px-5 rounded-full shadow-lg shadow-blue-600/30"}><Wallet className="h-4 w-4 mr-2" />{canStk && hasActive ? "I paid another way" : "I've made a payment"}</Button>
                    <Button data-testid="button-apply-loan" variant="outline" disabled={preview || pendingApp} onClick={() => setApply(true)} className="h-11 px-5 rounded-full bg-white/5 text-white border-white/20 hover:bg-white/10 hover:text-white"><Plus className="h-4 w-4 mr-2" />{pendingApp ? "Application in review" : "Apply for a loan"}</Button>
                  </div>
                </div>
                <div className="self-center"><Ring value={data.repaymentProgressPercent} size={150} stroke={12} sub="repaid" /></div>
              </div>
            </div>
            <div className="rounded-3xl border border-blue-200/80 bg-white shadow-sm p-6 flex flex-col">
              <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] font-semibold text-primary"><CalendarDays className="h-4 w-4 text-primary" />{data.amountDueNow > 0 ? "Pay now" : "Next payment"}</div>
              {data.amountDueNow > 0 ? (
                <>
                  <AnimatedNumber value={data.amountDueNow} format={(n) => kes(n)} className="block text-3xl font-semibold mt-3 text-rose-600" />
                  <div className="text-sm text-muted-foreground mt-1">is overdue. Paying it brings your account back to good standing.</div>
                </>
              ) : data.nextPaymentAmount ? (
                <>
                  <AnimatedNumber value={data.nextPaymentAmount} format={(n) => kes(n)} className="block text-3xl font-semibold mt-3" />
                  <div className="text-sm text-muted-foreground mt-1">due <span className="text-foreground font-semibold">{fmtDate(data.nextPaymentDate, "EEEE, d MMMM")}</span></div>
                </>
              ) : <div className="text-sm text-muted-foreground mt-3">Nothing due. Enjoy the open road.</div>}
              {canStk && hasActive && (data.amountDueNow > 0 || data.nextPaymentAmount) && <Button data-testid="button-pay-now-mpesa" onClick={() => setMpesa(true)} className="mt-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"><Smartphone className="h-4 w-4 mr-2" />Pay {kes(data.amountDueNow > 0 ? data.amountDueNow : data.nextPaymentAmount ?? 0)} now</Button>}
              {hasActive && <div className="mt-auto pt-6 rounded-xl text-xs text-muted-foreground"><span className="font-semibold text-foreground">M-Pesa Paybill {data.paybillNumber}</span><br />Account: your loan number{data.loans.filter((l) => PAYABLE.has(l.status)).map((l) => <span key={l.id} className="font-num text-foreground"> {l.loanNumber}</span>)}</div>}
            </div>
          </div>}

          {hasHistory && data.loans.length > 0 && (
            <div className="grid md:grid-cols-2 gap-4">
              {data.loans.map((l) => {
                const p = l.totalPayable ? (l.amountPaid / l.totalPayable) * 100 : 0;
                return (
                  <div key={l.id} className="rounded-2xl border border-card-border bg-card p-5" data-testid={`card-portal-loan-${l.id}`}>
                    <div className="flex justify-between items-start"><div><div className="font-num text-xs text-muted-foreground">{l.loanNumber}</div><div className="font-semibold">{l.vehicleLabel}</div></div><StatusPill map={LOAN_STATUS} value={l.status} /></div>
                    <div className="flex justify-between items-end mt-4"><div><div className="text-xs text-muted-foreground">{l.status === "pending_approval" ? "Requested" : "Remaining"}</div><div className="font-num text-xl font-semibold">{kes(l.status === "pending_approval" ? l.principalAmount : l.remainingBalance)}</div></div><div className="text-right text-xs text-muted-foreground">{kes(l.monthlyInstallment)} / month<br />{l.termMonths} months</div></div>
                    <div className="mt-3"><Bar value={p} tone={l.status === "overdue" ? "bad" : "brass"} /></div>
                  </div>
                );
              })}
            </div>
          )}

          <div className={cn("grid gap-5", hasHistory ? "lg:grid-cols-[1fr_1.2fr]" : "lg:grid-cols-2")}>
            <Panel title={<span className="flex items-center gap-2"><Lock className="h-4 w-4 text-brass" />Your logbook, safely held</span>}>
              <div className="px-5 pb-5 space-y-3">
                {data.vehicles.length === 0 ? <EmptyState icon={<Car className="h-6 w-6" />} title="No vehicle on file" body={`Visit our ${data.branchName} with your logbook to get started.`} /> : data.vehicles.map((v) => (
                  <div key={v.id} className="rounded-xl border p-4 flex gap-4 items-center" data-testid={`card-portal-vehicle-${v.id}`}>
                    <div className={cn("h-12 w-12 rounded-xl grid place-items-center shrink-0", v.logbookCustodyStatus === "in_vault" ? "bg-emerald-50 text-emerald-600" : "bg-blue-50 text-blue-600")}><Lock className="h-5 w-5" /></div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2"><Plate reg={v.registrationNumber} /><span className="text-sm font-semibold truncate">{v.year} {v.make} {v.model}</span></div>
                      <div className="text-xs text-muted-foreground mt-1">Logbook <span className="font-num">{v.logbookNumber}</span> · {v.valuationConfirmed ? "valued" : "your estimate"} {kes(v.valuationAmount, true)}</div>
                      <div className="flex gap-1.5 mt-2"><StatusPill map={CUSTODY_STATUS} value={v.logbookCustodyStatus} /><span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"><Satellite className="h-3 w-3" />{TRACKER_STATUS[v.trackerStatus].label}</span></div>
                    </div>
                  </div>
                ))}
                <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pt-1"><ShieldCheck className="h-3.5 w-3.5 text-ok" />Logbooks are kept in our vault and released after your final payment clears.</p>
              </div>
            </Panel>
            {hasHistory && <Panel title="Upcoming installments">
              {data.upcomingSchedule.length === 0 ? <EmptyState icon={<CalendarDays className="h-6 w-6" />} title="Schedule is clear" body="No upcoming installments on your account." /> : (
                <ol className="px-5 pb-5">
                  {data.upcomingSchedule.map((s, i) => (
                    <motion.li key={`${s.loanNumber}-${s.installmentNumber}`} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }} className="flex items-center gap-4 py-3 border-b border-dashed last:border-0" data-testid={`row-schedule-${s.installmentNumber}`}>
                      <div className={cn("w-12 text-center rounded-lg py-1.5 shrink-0", s.status === "due_next" ? "bg-primary text-white" : s.status === "overdue" ? "bg-rose-600 text-white" : "bg-slate-100 text-slate-700")}>
                        <div className="text-[10px] uppercase font-semibold">{fmtDate(s.dueDate, "MMM")}</div>
                        <div className="font-num font-semibold leading-none">{fmtDate(s.dueDate, "d")}</div>
                      </div>
                      <div className="flex-1"><div className="text-sm font-semibold">Installment {s.installmentNumber}</div><div className="text-xs text-muted-foreground font-num">{s.loanNumber} · principal {kes(s.principalPortion, true)}</div></div>
                      <div className="text-right"><div className="font-num font-semibold">{kes(s.amount)}</div><StatusPill map={INSTALLMENT_STATUS} value={s.status} /></div>
                    </motion.li>
                  ))}
                </ol>
              )}
            </Panel>}
            {!hasHistory && (
              <Panel title="Your request">
                <div className="px-5 pb-5 space-y-3">
                  {data.loans.length === 0 ? <EmptyState icon={<Plus className="h-6 w-6" />} title="No application yet" body="Apply for a loan against your vehicle from the button above." /> : data.loans.map((l) => (
                    <div key={l.id} className="rounded-xl border p-4" data-testid={`card-portal-loan-${l.id}`}>
                      <div className="flex justify-between items-start"><div><div className="font-num text-xs text-muted-foreground">{l.loanNumber}</div><div className="font-semibold">{l.vehicleLabel}</div></div><StatusPill map={LOAN_STATUS} value={l.status} /></div>
                      <div className="grid grid-cols-3 gap-3 mt-4">
                        <div><div className="text-xs text-muted-foreground">Requested</div><div className="font-num text-lg font-semibold">{kes(l.principalAmount)}</div></div>
                        <div><div className="text-xs text-muted-foreground">About</div><div className="font-num text-lg font-semibold">{kes(l.monthlyInstallment)}<span className="text-xs text-muted-foreground"> /mo</span></div></div>
                        <div><div className="text-xs text-muted-foreground">Over</div><div className="font-num text-lg font-semibold">{l.termMonths} mo</div></div>
                      </div>
                      {l.purpose && <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">"{l.purpose}"</div>}
                    </div>
                  ))}
                  <p className="text-[11px] text-muted-foreground">Indicative until the vehicle is inspected and the loan approved.</p>
                </div>
              </Panel>
            )}
          </div>

          {(hasHistory || !onboarding) && <div className="grid gap-5">
            <Panel title="Payment history">
              {data.payments.length === 0 ? <EmptyState icon={<Wallet className="h-6 w-6" />} title="No payments yet" body="Your receipts will appear here the moment we receive them." /> : <PaymentTable payments={data.payments} showCustomer={false} />}
            </Panel>
          </div>}

          <div className="rounded-2xl bg-[#0F172A] text-white p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-md">
            <div><div className="font-display text-xl">Need to talk it through?</div><div className="text-sm text-slate-300">Call or visit {data.branchName}. Have your loan number ready.</div></div>
            <a href={`tel:${data.supportPhone.replace(/\s/g, "")}`} className="flex items-center gap-2 font-num text-sky-300 font-semibold hover:text-sky-200"><Phone className="h-4 w-4" />{data.supportPhone}</a>
          </div>
        </motion.div>
      {!preview && <PaymentDialog open={pay} onOpenChange={setPay} portalLoans={data.loans} />}
      {!preview && <MpesaPayDialog open={mpesa} onOpenChange={setMpesa} />}
      {!preview && <LoanDialog open={apply} onOpenChange={setApply} portalVehicles={data.vehicles} />}
    </div>
  );
}
