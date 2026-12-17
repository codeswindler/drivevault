import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Pencil,
  Plus,
  Mail,
  Phone,
  MapPin,
  IdCard,
  Car,
  FileText,
  Wallet,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Check,
  Gauge,
  KeyRound,
  Copy,
  Trash2,
  Lock,
  Briefcase,
  Banknote,
  Globe,
  ListChecks,
  MessagesSquare,
  CircleDot,
  Check as CheckIcon,
  Activity,
  PhoneCall,
} from "lucide-react";
import { DocumentsPanel, ContactLog } from "@/components/onboarding";
import {
  useGetCustomer,
  getGetCustomerQueryKey,
  useUpdateCustomer,
  useGrantPortalAccess,
  useDeleteCustomer,
  type KycStatus,
  type CustomerDetail as CustomerDetailData,
} from "@workspace/api-client-react";
import {
  Panel,
  LoadingBlock,
  ErrorState,
  EmptyState,
  StatusPill,
  AnimatedNumber,
  useRefreshAll,
  Bone,
} from "@/components/kit";
import {
  CustomerDialog,
  VehicleDialog,
  LoanDialog,
  PaymentDialog,
} from "@/components/dialogs";
import { VehicleCard, LoanTable, PaymentTable } from "@/components/rows";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { useToast } from "@/hooks/use-toast";
import { kes, fmtDate, ago, initials, KYC_STATUS } from "@/lib/format";
import { errMsg, useAuth } from "@/lib/auth";
import { PaymentActions, ReasonDialog } from "@/components/actions";
import { evaluateBorrower, getDecisionTier } from "@/lib/scoring";
import { StaffChat } from "@/components/chat";
import { useScrollToHash } from "@/components/standing";
import { VerdictPill, VERDICT, RepaymentPanel, ApplicationProgressPanel } from "@/components/standing";
import { cn } from "@/lib/utils";

const SCORE_PRESETS = [
  { label: "Prime", score: 790, cls: "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100" },
  { label: "Standard", score: 715, cls: "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100" },
  { label: "Caution", score: 635, cls: "bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100" },
  { label: "High risk", score: 520, cls: "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100" },
];

export default function CustomerDetail() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const [, setLocation] = useLocation();
  const { data, isLoading, isError, refetch } = useGetCustomer(id, {
    query: { enabled: !!id, queryKey: getGetCustomerQueryKey(id) },
  });
  const update = useUpdateCustomer();
  const { can } = useAuth();
  const isApprover = can("kyc.verify");
  useScrollToHash(!!data);
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const [edit, setEdit] = useState(false);
  const [veh, setVeh] = useState(false);
  const [loan, setLoan] = useState(false);
  const [pay, setPay] = useState(false);
  const [draftScore, setDraftScore] = useState<number>(700);

  useEffect(() => {
    if (data?.customer) {
      setDraftScore(data.customer.creditScore);
    }
  }, [data?.customer.id, data?.customer.creditScore]);

  const scorecard = useMemo(() => {
    if (!data) return null;
    return evaluateBorrower(
      data.customer,
      data.vehicles,
      data.loans,
      data.payments,
    );
  }, [data]);

  if (isError)
    return (
      <Panel>
        <ErrorState
          onRetry={() => refetch()}
          message="This borrower could not be loaded. They may have been removed."
        />
      </Panel>
    );
  if (isLoading || !data || !scorecard)
    return (
      <div className="space-y-4">
        <Bone className="h-40" />
        <Bone className="h-64" />
      </div>
    );

  const c = data.customer;
  const outstanding = data.loans.reduce(
    (a, l) =>
      a + (l.status === "active" || l.status === "overdue" || l.status === "written_off" ? l.remainingBalance : 0),
    0,
  );
  const paid = data.payments
    .filter((p) => p.status === "completed")
    .reduce((a, p) => a + p.amount, 0);

  const idReady = !data.missingDocuments.includes("national_id_front") && !data.missingDocuments.includes("national_id_back");
  const unconfirmed = data.vehicles.filter((v) => !v.valuationConfirmed);
  const isNew = data.repayment.verdict === "no_history";
  const review = c.kycStatus !== "verified" || unconfirmed.length > 0 || data.loans.some((l) => l.status === "pending_approval");
  const previewTier = getDecisionTier(draftScore);
  const scoreDirty = draftScore !== c.creditScore;
  const previewLimit = Math.max(
    0,
    Math.round(scorecard.totalValuation * (previewTier.maxLtv / 100) - outstanding),
  );

  const setKyc = (k: KycStatus) =>
    update.mutate(
      { id, data: { kycStatus: k } },
      {
        onSuccess: () => {
          refresh();
          toast({
            title: "KYC status updated",
            description: `${c.fullName} is now ${KYC_STATUS[k].label.toLowerCase()}`,
          });
        },
        onError: (e) =>
          toast({ title: "Not changed", description: errMsg(e), variant: "destructive" }),
      },
    );

  const saveScore = (nextScore: number) => {
    const clamped = Math.max(300, Math.min(850, Math.round(nextScore)));
    const nextTier = getDecisionTier(clamped);
    update.mutate(
      { id, data: { creditScore: clamped } },
      {
        onSuccess: () => {
          setDraftScore(clamped);
          refresh();
          toast({
            title: "Borrower decision score saved",
            description: `${c.fullName} rated ${clamped} (${nextTier.grade} · ${nextTier.label})`,
          });
        },
        onError: (e) =>
          toast({ title: "Could not save score", description: errMsg(e), variant: "destructive" }),
      },
    );
  };

  return (
    <div className="space-y-5">
      <Link
        href="/customers"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        data-testid="link-back"
      >
        <ArrowLeft className="h-4 w-4" />
        Borrowers
      </Link>

      <Panel className="overflow-hidden">
        <div className="grid lg:grid-cols-[1fr_auto]">
          <div className="p-6 flex flex-col sm:flex-row gap-5">
            <div className="h-20 w-20 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white grid place-items-center font-display text-3xl shrink-0 shadow-md shadow-blue-600/20">
              {initials(c.fullName)}
            </div>
            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1
                  className="font-display text-3xl font-bold"
                  data-testid="text-customer-name"
                >
                  {c.fullName}
                </h1>
                <StatusPill map={KYC_STATUS} value={c.kycStatus} />
                {isNew ? (
                  <span data-testid="badge-application" className="inline-flex items-center rounded-full bg-violet-50 px-2.5 py-0.5 text-[11px] font-bold text-violet-700 ring-1 ring-inset ring-violet-600/25">Application {data.application.percent}% complete</span>
                ) : (
                  <>
                    <VerdictPill verdict={data.repayment.verdict} testId="badge-verdict" />
                    <span
                      data-testid="badge-decision-grade"
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ring-inset",
                        scorecard.tier.badgeCls,
                      )}
                    >
                      Credit grade {scorecard.tier.grade}
                    </span>
                  </>
                )}
              </div>
              <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5 mt-3 text-sm text-muted-foreground">
                <span className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5" />
                  <span className="font-num">{c.phone}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Mail className="h-3.5 w-3.5" />
                  {c.email}
                </span>
                <span className="flex items-center gap-2">
                  <IdCard className="h-3.5 w-3.5" />
                  <span className="font-num">ID {c.nationalId}</span>
                </span>
                <span className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5" />
                  {c.location} · since {fmtDate(c.createdAt, "MMM yyyy")}
                </span>
                {c.occupation && <span className="flex items-center gap-2"><Briefcase className="h-3.5 w-3.5" />{c.occupation}</span>}
                {c.monthlyIncome != null && <span className="flex items-center gap-2"><Banknote className="h-3.5 w-3.5" />Declares <span className="font-num">{kes(c.monthlyIncome)}</span> / month</span>}
                {c.kraPin && <span className="flex items-center gap-2"><FileText className="h-3.5 w-3.5" /><span className="font-num">KRA {c.kraPin}</span></span>}
              </div>
              {c.source === "self_signup" && (
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-700 ring-1 ring-violet-600/15" data-testid="badge-self-signup">
                  <Globe className="h-3 w-3" />Signed up online {ago(c.createdAt)}
                </div>
              )}
              <div id="kyc" className="mt-4 flex flex-wrap items-center gap-2 scroll-mt-28 rounded-xl">
                <span className="text-[11px] uppercase tracking-widest text-muted-foreground mr-1">
                  KYC
                </span>
                {(["verified", "pending", "flagged"] as const).map((k) => (
                  <button
                    key={k}
                    data-testid={`button-kyc-${k}`}
                    title={!isApprover && k !== "flagged" && c.kycStatus !== k ? "A manager signs off KYC" : k === "verified" && !idReady ? "Accept both sides of the national ID first" : undefined}
                    disabled={update.isPending || c.kycStatus === k || (!isApprover && (k === "verified" || c.kycStatus === "flagged")) || (k === "verified" && !idReady)}
                    onClick={() => setKyc(k)}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-semibold border transition disabled:cursor-not-allowed",
                      c.kycStatus === k
                        ? "bg-primary text-primary-foreground border-primary"
                        : "hover:border-blue-300 hover:bg-blue-50/50 disabled:opacity-40 disabled:hover:bg-transparent",
                    )}
                  >
                    {KYC_STATUS[k].label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="hero-vault text-white p-6 grid grid-cols-3 lg:grid-cols-1 gap-4 lg:min-w-[260px]">
            {isNew ? (
              <Stat
                label="Application"
                v={<span className="inline-flex items-baseline gap-2"><AnimatedNumber value={data.application.percent} format={(n) => `${Math.round(n)}%`} className="text-violet-300" /><span className="text-xs font-semibold text-slate-300">complete</span></span>}
              />
            ) : (
            <Stat
              label="Repayment score"
              v={<span className="inline-flex items-baseline gap-2"><AnimatedNumber value={data.repayment.score ?? 0} format={(n) => Math.round(n).toString()} className="text-sky-300" /><span className="text-xs font-semibold text-slate-300">/ 100 · {VERDICT[data.repayment.verdict].label}</span></span>}
            />
            )}
            {!isNew && <Stat
              label="Credit score"
              v={
                <span className="inline-flex items-baseline gap-2">
                  <AnimatedNumber
                    value={c.creditScore}
                    format={(n) => Math.round(n).toString()}
                    className="text-sky-300"
                  />
                  <span className="text-xs font-semibold text-slate-300">
                    / 850 ({scorecard.tier.grade})
                  </span>
                </span>
              }
            />}
            <Stat
              label="Outstanding"
              v={<AnimatedNumber value={outstanding} format={(n) => kes(n)} />}
            />
            <Stat
              label="Repaid to date"
              v={<AnimatedNumber value={paid} format={(n) => kes(n)} />}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2 px-6 py-4 border-t bg-slate-50/80">
          {can("borrowers.manage") && <Button
            size="sm"
            variant="outline"
            data-testid="button-edit-customer"
            onClick={() => setEdit(true)}
          >
            <Pencil className="h-3.5 w-3.5 mr-1.5" />
            Edit profile
          </Button>}
          {can("borrowers.manage") && <Button
            size="sm"
            variant="outline"
            data-testid="button-add-vehicle"
            onClick={() => setVeh(true)}
          >
            <Car className="h-3.5 w-3.5 mr-1.5" />
            Register vehicle
          </Button>}
          {can("loans.capture") && <Button
            size="sm"
            variant="outline"
            data-testid="button-new-loan"
            onClick={() => setLoan(true)}
          >
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            New loan
          </Button>}
          {can("payments.record") && <Button
            size="sm"
            data-testid="button-record-payment"
            onClick={() => setPay(true)}
          >
            <Wallet className="h-3.5 w-3.5 mr-1.5" />
            Record repayment
          </Button>}
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto text-blue-600 hover:text-blue-700 hover:bg-blue-50"
            data-testid="button-view-portal"
            onClick={() => setLocation(`/customers/${c.id}/portal`)}
          >
            <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
            View as borrower
          </Button>
        </div>
      </Panel>

      {review && (
        <Panel className="p-5" testId="panel-review">
          <div className="flex items-center gap-2 mb-4"><ListChecks className="h-4 w-4 text-brass" /><h2 className="font-display text-lg">Before this borrower can be approved</h2></div>
          <ApplicationProgressPanel application={data.application} canVerify={isApprover} canDecide={can("loans.approve")} pendingLoan={data.loans.find((l) => l.status === "pending_approval") ?? null} />
        </Panel>
      )}

      <div id="documents" className="scroll-mt-24">
        <Panel title={<span className="flex items-center gap-2"><FileText className="h-4 w-4 text-brass" />Documents</span>}>
          <div className="px-5 pb-5"><DocumentsPanel documents={data.documents} mode="staff" customerId={c.id} vehicles={data.vehicles} /></div>
        </Panel>
      </div>

      <div id="chat" className="grid gap-5 xl:grid-cols-2 scroll-mt-24">
        <Panel title={<span className="flex items-center gap-2"><MessagesSquare className="h-4 w-4 text-brass" />Chat with {c.fullName.split(" ")[0]}</span>} testId="panel-staff-chat">
          <div className="border-t overflow-hidden rounded-b-2xl"><StaffChat customerId={c.id} hasPortalLogin={data.portalAccess.hasLogin} firstName={c.fullName.split(" ")[0]} /></div>
        </Panel>
        <Panel title={<span className="flex items-center gap-2"><PhoneCall className="h-4 w-4 text-brass" />Calls, visits and notes</span>}>
          <ContactLog customer={c} contacts={data.contacts.filter((x) => x.kind !== "message")} hasPortalLogin={data.portalAccess.hasLogin} />
        </Panel>
      </div>

      {!isNew && (
        <Panel title={<span className="flex items-center gap-2"><Activity className="h-4 w-4 text-brass" />How they repay</span>} testId="panel-repayment-wrap">
          <div className="px-5 pb-5"><RepaymentPanel repayment={data.repayment} /></div>
        </Panel>
      )}

      {/* Borrower Decision Scorecard */}
      {!isNew && <Panel className="overflow-hidden">
        <div className="px-6 py-4 border-b bg-gradient-to-r from-slate-50 via-blue-50/40 to-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="h-8 w-8 rounded-lg bg-blue-600 text-white grid place-items-center shadow-sm shadow-blue-600/20">
              <Gauge className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Credit score
              </h2>
              <p className="text-xs text-slate-500">
                One score per borrower, 300 to 850, set by a manager. The suggestion on the right is worked out from their record; the score only guides decisions, the lending policy still sets the hard limits.
              </p>
            </div>
          </div>
          {isApprover && <Button
            size="sm"
            variant="outline"
            data-testid="button-apply-suggested-score"
            disabled={update.isPending}
            onClick={() => saveScore(scorecard.suggestedScore)}
            className="border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-600 hover:text-white hover:border-indigo-600"
          >
            <Sparkles className="h-3.5 w-3.5 mr-1.5" />
            Use suggested score ({scorecard.suggestedScore})
          </Button>}
        </div>

        <div className="p-6 grid lg:grid-cols-[1.15fr_1fr] gap-6">
          {/* Left: Interactive officer scoring + live decision guidance */}
          <div className="space-y-5">
            <div
              className={cn(
                "rounded-2xl border bg-gradient-to-br p-5",
                previewTier.bannerCls,
              )}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-[10px] uppercase tracking-[0.2em] font-semibold text-slate-500">
                    What this score means
                  </div>
                  <div className="font-display text-xl font-bold text-slate-900 mt-1">
                    {previewTier.label}
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    {previewTier.verdict}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-num text-3xl font-bold text-slate-900 leading-none">
                    {draftScore}
                  </div>
                  <span
                    className={cn(
                      "inline-block mt-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ring-inset",
                      previewTier.badgeCls,
                    )}
                  >
                    Grade {previewTier.grade}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-slate-200/70">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                    Max LTV cap
                  </div>
                  <div className="font-num text-base font-bold text-slate-900 mt-0.5">
                    {previewTier.maxLtv}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                    Target rate
                  </div>
                  <div className="font-num text-base font-bold text-slate-900 mt-0.5">
                    {previewTier.suggestedRate.toFixed(1)}%/mo
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                    Available limit
                  </div>
                  <div className="font-num text-base font-bold text-slate-900 mt-0.5">
                    {kes(previewLimit, true)}
                  </div>
                </div>
              </div>
            </div>

            {!isApprover ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-600 flex items-center gap-2">
                <Lock className="h-3.5 w-3.5" />Credit score {c.creditScore}, suggested {scorecard.suggestedScore}. Only a manager can change it.
              </div>
            ) : (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Change the credit score
                </span>
                <span className="text-xs text-slate-500 font-num">
                  Current: <strong className="text-slate-800">{c.creditScore}</strong> · Suggested:{" "}
                  <strong className="text-indigo-700">{scorecard.suggestedScore}</strong>
                </span>
              </div>
              <Slider
                data-testid="slider-decision-score"
                min={300}
                max={850}
                step={5}
                value={[draftScore]}
                onValueChange={([v]) => setDraftScore(v)}
              />
              <div className="flex justify-between text-[10px] font-num text-slate-400">
                <span>300 · High Risk</span>
                <span>600 · Review</span>
                <span>680 · Standard</span>
                <span>760+ · Prime</span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-1.5">
                  {SCORE_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      data-testid={`button-preset-${p.label.toLowerCase().replace(/\s/g, "-")}`}
                      onClick={() => setDraftScore(p.score)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-[11px] font-semibold transition",
                        p.cls,
                      )}
                    >
                      {p.label} ({p.score})
                    </button>
                  ))}
                </div>
                <Button
                  size="sm"
                  data-testid="button-save-score"
                  disabled={!scoreDirty || update.isPending}
                  onClick={() => saveScore(draftScore)}
                  className="shadow-sm shadow-blue-600/20"
                >
                  <Check className="h-3.5 w-3.5 mr-1" />
                  {update.isPending ? "Saving..." : "Save score"}
                </Button>
              </div>
            </div>
            )}
          </div>

          {/* Right: 4 live scoring factors */}
          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Live risk breakdown
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" /> How the suggested score is worked out
              </span>
            </div>
            <div className="space-y-3">
              {scorecard.factors.map((f) => {
                const barTone =
                  f.tone === "ok"
                    ? "bg-emerald-500"
                    : f.tone === "info"
                      ? "bg-blue-600"
                      : f.tone === "warn"
                        ? "bg-amber-500"
                        : "bg-rose-500";
                const textTone =
                  f.tone === "ok"
                    ? "text-emerald-700"
                    : f.tone === "info"
                      ? "text-blue-700"
                      : f.tone === "warn"
                        ? "text-amber-700"
                        : "text-rose-700";
                return (
                  <div
                    key={f.name}
                    className="rounded-xl border border-slate-200/80 bg-white p-3.5"
                  >
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold text-slate-800">{f.name}</span>
                      <span className={cn("font-num font-bold text-xs", textTone)}>
                        {f.score} / 100
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden mt-2">
                      <div
                        className={cn("h-full rounded-full transition-all duration-500", barTone)}
                        style={{ width: `${f.score}%` }}
                      />
                    </div>
                    <div className="text-xs text-slate-500 mt-1.5">{f.detail}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </Panel>}

      <PortalAccessCard data={data} />

      <div>
        <h2 id="vehicles" className="font-display text-xl mb-3 scroll-mt-24">Vehicles & logbooks</h2>
        {data.vehicles.length === 0 ? (
          <Panel>
            <EmptyState
              icon={<Car className="h-6 w-6" />}
              title="No collateral yet"
              body="Register a vehicle to begin logbook verification."
              action={
                <Button onClick={() => setVeh(true)}>Register vehicle</Button>
              }
            />
          </Panel>
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
            {data.vehicles.map((v, i) => (
              <VehicleCard key={v.id} v={v} i={i} />
            ))}
          </div>
        )}
      </div>

      <div id="loans" className="scroll-mt-24" />
      <Panel title="Loans">
        {data.loans.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-6 w-6" />}
            title="No loans"
            body="This borrower has not taken a logbook loan yet."
          />
        ) : (
          <LoanTable loans={data.loans} showCustomer={false} />
        )}
      </Panel>
      <Panel title="Repayment history">
        {data.payments.length === 0 ? (
          <EmptyState
            icon={<Wallet className="h-6 w-6" />}
            title="No repayments"
            body="Payments will appear here as they're received."
          />
        ) : (
          <PaymentTable payments={data.payments} showCustomer={false} actions={(p) => <PaymentActions p={p} />} />
        )}
      </Panel>
      {isLoading && <LoadingBlock />}

      {can("borrowers.delete") && data.loans.length === 0 && <DeleteBorrower id={c.id} name={c.fullName} />}

      <CustomerDialog open={edit} onOpenChange={setEdit} customer={c} />
      <VehicleDialog open={veh} onOpenChange={setVeh} customerId={id} />
      <LoanDialog open={loan} onOpenChange={setLoan} customerId={id} />
      <PaymentDialog open={pay} onOpenChange={setPay} customerId={id} />
    </div>
  );
}

function Stat({ label, v }: { label: string; v: React.ReactNode }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-[0.2em] text-slate-300">
        {label}
      </div>
      <div className="text-xl font-semibold mt-1 text-white">{v}</div>
    </div>
  );
}

/** Readable temporary password: letters and digits, no look-alike characters. */
function tempPassword(): string {
  const letters = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const r = new Uint32Array(8);
  crypto.getRandomValues(r);
  const pick = (set: string, n: number) => set[n % set.length];
  return "Dv" + Array.from(r.slice(0, 5), (n) => pick(letters, n)).join("") + Array.from(r.slice(5), (n) => pick(digits, n)).join("");
}

function PortalAccessCard({ data }: { data: CustomerDetailData }) {
  const { toast } = useToast();
  const refresh = useRefreshAll();
  const grant = useGrantPortalAccess();
  const [issued, setIssued] = useState<{ email: string; password: string } | null>(null);
  const c = data.customer;
  const a = data.portalAccess;
  const issue = () => {
    const password = tempPassword();
    grant.mutate(
      { id: c.id, data: { password } },
      {
        onSuccess: (u) => { refresh(); setIssued({ email: u.email, password }); },
        onError: (e) => toast({ title: "Could not set up login", description: errMsg(e), variant: "destructive" }),
      },
    );
  };
  return (
    <Panel className="p-5" >
      <div className="flex flex-col md:flex-row md:items-center gap-4">
        <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-600 grid place-items-center shrink-0"><KeyRound className="h-5 w-5" /></div>
        <div className="flex-1 text-sm">
          <div className="font-semibold">Borrower portal login</div>
          {a.hasLogin ? (
            <div className="text-muted-foreground" data-testid="text-portal-access">
              {a.email} · {a.active ? "active" : "disabled"} · {a.lastLoginAt ? `last signed in ${ago(a.lastLoginAt)}` : "has not signed in yet"}
            </div>
          ) : (
            <div className="text-muted-foreground" data-testid="text-portal-access">No login yet. Give {c.fullName.split(" ")[0]} a login to check balances and report M-Pesa payments online.</div>
          )}
        </div>
        <Button size="sm" variant={a.hasLogin ? "outline" : "default"} data-testid="button-portal-access" disabled={grant.isPending || c.kycStatus === "flagged"} onClick={issue}>
          {a.hasLogin ? "Reset password" : "Create login"}
        </Button>
      </div>
      {c.kycStatus === "flagged" && <p className="text-xs text-rose-700 mt-2">Flagged borrowers cannot be given portal access.</p>}
      {issued && (
        <div className="mt-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 p-4 text-sm" data-testid="panel-temp-password">
          <div className="font-semibold text-amber-900">Give these to the borrower in person or by SMS. They are shown only once.</div>
          <div className="mt-2 grid sm:grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-num">
            <span className="text-muted-foreground font-sans">Email</span><span>{issued.email}</span>
            <span className="text-muted-foreground font-sans">Temporary password</span>
            <span className="flex items-center gap-2"><span data-testid="text-temp-password">{issued.password}</span>
              <button className="text-blue-600 hover:text-blue-800" onClick={() => { navigator.clipboard?.writeText(issued.password).then(() => toast({ title: "Copied" }), () => toast({ title: "Could not copy", description: "Select the password and copy it by hand." })); }}><Copy className="h-3.5 w-3.5" /></button>
            </span>
          </div>
          <div className="text-xs text-amber-800 mt-2">They will be asked to choose their own password the first time they sign in.</div>
        </div>
      )}
    </Panel>
  );
}

function DeleteBorrower({ id, name }: { id: number; name: string }) {
  const [open, setOpen] = useState(false);
  const del = useDeleteCustomer();
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  return (
    <div className="flex justify-end">
      <Button variant="ghost" size="sm" className="text-rose-600 hover:text-rose-700 hover:bg-rose-50" data-testid="button-delete-customer" onClick={() => setOpen(true)}>
        <Trash2 className="h-3.5 w-3.5 mr-1.5" />Delete borrower
      </Button>
      <ReasonDialog
        open={open} onOpenChange={setOpen} needReason={false} danger pending={del.isPending}
        title={`Delete ${name}?`} body="This removes the borrower, their vehicles and their portal login. It is only possible because they have no loan history. This cannot be undone."
        confirmLabel="Delete permanently"
        onConfirm={() => del.mutate({ id }, {
          onSuccess: () => { qc.invalidateQueries(); toast({ title: "Borrower deleted", description: name }); setLocation("/customers"); },
          onError: (e) => toast({ title: "Not deleted", description: errMsg(e), variant: "destructive" }),
        })}
      />
    </div>
  );
}

function Check2({ ok, label, hint }: { ok: boolean; label: string; hint: string }) {
  return (
    <div className={cn("flex items-start gap-2.5 rounded-xl border p-3", ok ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/60")}>
      <span className={cn("mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full", ok ? "bg-emerald-500 text-white" : "bg-amber-400 text-white")}>{ok ? <CheckIcon className="h-3 w-3" /> : <CircleDot className="h-3 w-3" />}</span>
      <div><div className="text-sm font-semibold text-ink">{label}</div><div className="text-[11px] text-slate-600">{hint}</div></div>
    </div>
  );
}
