import { useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowUpRight, Plus, FilePlus2, CheckCircle2, XCircle, Wallet, UserPlus, BookLock, AlertTriangle, Clock, Vault, Undo2, Ban, KeyRound, Settings2, Inbox, Globe, FileSearch, MessagesSquare, Gavel, LayoutDashboard, FileCheck2, PhoneCall } from "lucide-react";
import { useGetDashboardSummary } from "@workspace/api-client-react";
import { AnimatedNumber, PageHeader, Panel, Bone, ErrorState, Ring, Bar } from "@/components/kit";
import { LoanDialog, PaymentDialog } from "@/components/dialogs";
import { Button } from "@/components/ui/button";
import { kes, ago, fmtDate, LOAN_STATUS } from "@/lib/format";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const ACT_ICON: Record<string, typeof FilePlus2> = {
  loan_applied: FilePlus2, loan_created: FilePlus2, loan_approved: CheckCircle2, loan_declined: XCircle, loan_written_off: Ban,
  payment_posted: Wallet, payment_confirmed: CheckCircle2, payment_rejected: XCircle, payment_reversed: Undo2,
  customer_created: UserPlus, borrower_signed_up: Globe, document_uploaded: FileSearch, document_accepted: FileCheck2, document_rejected: XCircle, contact_logged: PhoneCall, message_sent: MessagesSquare, valuation_confirmed: CheckCircle2, custody_changed: BookLock, vehicle_registered: BookLock, portal_access_granted: KeyRound, portal_access_reset: KeyRound,
  settings_updated: Settings2,
};
const ACT_TONE = (a: string) => /declined|rejected|reversed|written_off/.test(a) ? "bg-rose-50 text-rose-600" : /payment/.test(a) ? "bg-emerald-50 text-emerald-600" : "bg-blue-50 text-blue-600";

const STATUS_COLOR: Record<string, string> = {
  active: "hsl(var(--ok))", pending_approval: "hsl(var(--brass))", overdue: "hsl(var(--bad))", paid_off: "hsl(var(--petrol))", declined: "hsl(var(--muted-foreground))", written_off: "#7f1d1d",
};

export default function Dashboard() {
  const { user, can } = useAuth();
  const isApprover = can("loans.approve");
  const { data, isLoading, isError, refetch } = useGetDashboardSummary();
  const [loanOpen, setLoanOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const first = user?.fullName.split(" ")[0] ?? "";

  return (
    <div>
      <PageHeader
        icon={<LayoutDashboard />}
        eyebrow="Portfolio overview"
        title={<>{greet}, {first}.</>}
        sub={data ? `Position as of ${fmtDate(data.asOf, "EEEE d MMMM yyyy")}: balances, arrears, the vault and what needs a decision.` : "Balances, arrears, the vault and what needs a decision."}
        actions={<>
          {can("payments.record") && <Button variant="outline" data-testid="button-record-payment" onClick={() => setPayOpen(true)}><Wallet className="h-4 w-4 mr-1.5" />Record repayment</Button>}
          {can("loans.capture") && <Button data-testid="button-new-loan" onClick={() => setLoanOpen(true)}><Plus className="h-4 w-4 mr-1.5" />New application</Button>}
        </>}
      />
      {isError ? <Panel><ErrorState onRetry={() => refetch()} /></Panel> : isLoading || !data ? (
        <div className="grid gap-4 md:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Bone key={i} className="h-32" />)}</div>
      ) : (
        <div className="space-y-5">
          {(() => {
            const todo = [
              { n: data.newSignupsCount, href: "/customers", label: "new online sign-up", plural: "new online sign-ups", icon: Globe, cls: "from-violet-500 to-indigo-600" },
              { n: data.documentsToReviewCount, href: "/customers", label: "document to check", plural: "documents to check", icon: FileSearch, cls: "from-amber-400 to-orange-500" },
              { n: data.unreadMessagesCount, href: "/customers", label: "unread borrower message", plural: "unread borrower messages", icon: MessagesSquare, cls: "from-sky-500 to-blue-600" },
              { n: data.pendingApplicationsCount, href: "/loans", label: isApprover ? "application to decide" : "application with managers", plural: isApprover ? "applications to decide" : "applications with managers", icon: Gavel, cls: "from-blue-600 to-indigo-700" },
              { n: data.pendingPaymentsCount, href: "/payments", label: "reported payment to confirm", plural: "reported payments to confirm", icon: Wallet, cls: "from-emerald-500 to-teal-600" },
              { n: data.logbooksAwaitingVerification, href: "/vehicles", label: "logbook to verify", plural: "logbooks to verify", icon: Inbox, cls: "from-slate-600 to-slate-800" },
            ].filter((t) => t.n > 0);
            if (!todo.length) return null;
            return (
              <div data-testid="panel-todo">
                <div className="flex items-center gap-2 mb-2 text-sm font-semibold text-ink"><Inbox className="h-4 w-4 text-brass" />Needs attention today</div>
                <div className="grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
                  {todo.map((t, i) => (
                    <motion.div key={t.plural} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                      <Link href={t.href} className="lift group flex h-full items-center gap-3 rounded-2xl border border-card-border bg-white p-3">
                        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-white shadow-md ${t.cls}`}><t.icon className="h-4 w-4" /></span>
                        <span className="min-w-0"><span className="block font-num text-xl font-semibold text-ink leading-none">{t.n}</span><span className="block text-[11px] text-slate-600 leading-tight mt-1">{t.n === 1 ? t.label : t.plural}</span></span>
                      </Link>
                    </motion.div>
                  ))}
                </div>
              </div>
            );
          })()}
          <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr_1fr]">
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl hero-vault text-white p-6 relative overflow-hidden lg:row-span-2 shadow-lg shadow-slate-900/15">
              <div className="absolute -right-16 -top-16 h-64 w-64 rounded-full bg-blue-500/15 blur-3xl pointer-events-none" />
              <div className="text-[10px] uppercase tracking-[0.22em] text-slate-400 font-semibold">Principal outstanding</div>
              <AnimatedNumber value={data.principalOutstanding} format={(n) => kes(n)} className="block text-3xl 2xl:text-5xl font-bold mt-3 text-white tracking-tight break-all" />
              <div className="text-xs text-slate-400 mt-1">Money lent out and not yet repaid, excluding future interest.</div>
              <div className="grid grid-cols-3 gap-4 mt-8">
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-slate-400 font-medium">To collect</div>
                  <AnimatedNumber value={data.totalOutstanding} format={(n) => kes(n, true)} className="text-lg block mt-1 text-sky-300 font-semibold" />
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-slate-400 font-medium">Collected</div>
                  <AnimatedNumber value={data.totalCollected} format={(n) => kes(n, true)} className="text-lg block mt-1 text-emerald-300 font-semibold" />
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-slate-400 font-medium">In arrears</div>
                  <AnimatedNumber value={data.arrearsAmount} format={(n) => kes(n, true)} className="text-lg block mt-1 text-rose-300 font-semibold" />
                </div>
              </div>
              <div className="mt-8 flex items-center gap-5">
                <Ring value={data.collectionRate} size={92} stroke={8} sub="on time" />
                <div className="text-sm text-slate-300 max-w-[260px]" data-testid="text-collection-rate">
                  Of everything that has fallen due, <span className="text-white font-num font-semibold">{data.collectionRate.toFixed(1)}%</span> has been paid.
                  PAR30 is <span className={cn("font-num font-semibold", data.portfolioAtRisk30 > 10 ? "text-rose-300" : "text-sky-300")}>{data.portfolioAtRisk30.toFixed(1)}%</span>; average LTV <span className="text-sky-300 font-num font-semibold">{data.averageLtv.toFixed(1)}%</span>.
                </div>
              </div>
            </motion.div>
            <Kpi label="Running loans" value={data.activeLoansCount} href="/loans" icon={<CheckCircle2 className="h-4 w-4" />} delay={0.05} sub={`${kes(data.totalDisbursed, true)} disbursed to date`} />
            <Kpi label="Overdue" value={data.overdueLoansCount} href="/reports" tone="bad" icon={<AlertTriangle className="h-4 w-4" />} delay={0.1} sub={`${kes(data.arrearsAmount, true)} late · see aging`} />
            <Kpi label="Awaiting decision" value={data.pendingApplicationsCount} href="/loans" tone="brass" icon={<Clock className="h-4 w-4" />} delay={0.15} />
            <Kpi label="Logbooks held" value={data.logbooksInVaultCount} href="/vehicles" icon={<Vault className="h-4 w-4" />} sub={`${data.totalCustomersCount} borrowers on file`} delay={0.2} />
          </div>

          <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
            <Panel title="Disbursed vs collected, last 6 months" delay={0.1} action={<div className="flex gap-3 text-xs text-muted-foreground"><Legend c="hsl(var(--chart-1))" l="Disbursed" /><Legend c="hsl(var(--chart-2))" l="Collected" /></div>}>
              <div className="h-[280px] px-2 pb-4">
                <ResponsiveContainer>
                  <AreaChart data={data.monthlyCollections} margin={{ left: 8, right: 16, top: 10 }}>
                    <defs>
                      <linearGradient id="gd" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="hsl(var(--chart-1))" stopOpacity={0.28} /><stop offset="100%" stopColor="hsl(var(--chart-1))" stopOpacity={0} /></linearGradient>
                      <linearGradient id="gc" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="hsl(var(--chart-2))" stopOpacity={0.32} /><stop offset="100%" stopColor="hsl(var(--chart-2))" stopOpacity={0} /></linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 6" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
                    <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : `${Math.round(v / 1e3)}K`)} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))", fontFamily: "JetBrains Mono" }} width={44} />
                    <Tooltip contentStyle={{ background: "hsl(var(--ink))", border: "none", borderRadius: 12, color: "#fff", fontSize: 12 }} formatter={(v: number) => kes(v)} />
                    <Area type="monotone" dataKey="disbursed" name="Disbursed" stroke="hsl(var(--chart-1))" strokeWidth={2.2} fill="url(#gd)" />
                    <Area type="monotone" dataKey="collected" name="Collected" stroke="hsl(var(--chart-2))" strokeWidth={2.5} fill="url(#gc)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title="Book by status" delay={0.15}>
              <div className="px-5 pb-5 space-y-4">
                {data.statusBreakdown.map((s) => {
                  const total = data.statusBreakdown.reduce((a, b) => a + b.count, 0) || 1;
                  return (
                    <div key={s.status} data-testid={`row-status-${s.status}`}>
                      <div className="flex items-center justify-between text-sm mb-1.5">
                        <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLOR[s.status] ?? "hsl(var(--muted-foreground))" }} />{LOAN_STATUS[s.status]?.label ?? s.status}</span>
                        <span className="font-num text-xs text-muted-foreground">{s.count} · {kes(s.amount, true)}</span>
                      </div>
                      <Bar value={(s.count / total) * 100} tone={s.status === "overdue" || s.status === "written_off" ? "bad" : s.status === "active" ? "petrol" : "brass"} />
                    </div>
                  );
                })}
              </div>
            </Panel>
          </div>

          <Panel title="Recent activity" delay={0.2} action={can("audit.view") ? <Link href="/audit" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1" data-testid="link-all-activity">Full audit trail <ArrowUpRight className="h-3 w-3" /></Link> : undefined}>
            <ol className="px-5 pb-5 relative">
              {data.recentActivity.length === 0 && <li className="text-sm text-muted-foreground py-6">Quiet day. No activity yet.</li>}
              {data.recentActivity.map((a, i) => {
                const Icon = ACT_ICON[a.action] ?? FilePlus2;
                return (
                  <motion.li key={a.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.25 + i * 0.04 }} className="flex gap-4 py-3 border-b border-dashed last:border-0" data-testid={`row-activity-${a.id}`}>
                    <div className={`h-9 w-9 shrink-0 rounded-xl grid place-items-center ${ACT_TONE(a.action)}`}><Icon className="h-4 w-4" /></div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold truncate">{a.summary}</div>
                      <div className="text-xs text-muted-foreground truncate">{a.actorName}</div>
                    </div>
                    <div className="text-right shrink-0">
                      {a.amount !== null && <div className="font-num text-sm">{kes(a.amount)}</div>}
                      <div className="text-[11px] text-muted-foreground">{ago(a.createdAt)}</div>
                    </div>
                  </motion.li>
                );
              })}
            </ol>
          </Panel>
        </div>
      )}
      <LoanDialog open={loanOpen} onOpenChange={setLoanOpen} />
      <PaymentDialog open={payOpen} onOpenChange={setPayOpen} />
    </div>
  );
}

function Legend({ c, l }: { c: string; l: string }) {
  return <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: c }} />{l}</span>;
}

function Kpi({ label, value, href, icon, tone, sub, delay }: { label: string; value: number; href: string; icon: React.ReactNode; tone?: "bad" | "brass"; sub?: string; delay: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }}>
      <Link href={href} data-testid={`card-kpi-${label.toLowerCase().replace(/\s/g, "-")}`} className="lift block rounded-2xl border border-card-border bg-card p-5 h-full group">
        <div className="flex items-center justify-between">
          <span className="text-[11px] uppercase tracking-[0.16em] font-semibold text-muted-foreground">{label}</span>
          <span className={`h-8 w-8 rounded-lg grid place-items-center ${tone === "bad" ? "bg-rose-50 text-rose-600" : tone === "brass" ? "bg-amber-50 text-amber-600" : "bg-blue-50 text-blue-600"}`}>{icon}</span>
        </div>
        <AnimatedNumber value={value} format={(n) => Math.round(n).toString()} className="block text-4xl font-semibold mt-4" />
        <div className="text-xs text-muted-foreground mt-1 flex items-center gap-1">{sub ?? "View"} <ArrowUpRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /></div>
      </Link>
    </motion.div>
  );
}
