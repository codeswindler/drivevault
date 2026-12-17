import { useEffect, useState } from "react";
import { Loader2, Save, Settings2, Car } from "lucide-react";
import { estimate, kes } from "@/lib/format";
import { useGetSettings, useUpdateSettings, type Settings } from "@workspace/api-client-react";
import { PageHeader, Panel, LoadingBlock, ErrorState, Field, inputCls, useRefreshAll } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { MpesaConnectionPanel } from "@/components/mpesa-settings";

type Num = Exclude<keyof Settings, "paybillNumber" | "branchName" | "supportPhone" | "selfSignupEnabled">;

export default function SettingsPage() {
  const { data, isLoading, isError, refetch } = useGetSettings();
  const update = useUpdateSettings();
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const [f, setF] = useState<Record<keyof Settings, string> | null>(null);
  useEffect(() => { if (data) setF(Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])) as Record<keyof Settings, string>); }, [data]);

  if (isError) return <Panel><ErrorState onRetry={() => refetch()} /></Panel>;
  if (isLoading || !data || !f) return <Panel><LoadingBlock /></Panel>;

  const n = (k: Num) => Number(f[k]);
  const problems: string[] = [];
  if (!(n("maxLtvPercent") >= 10 && n("maxLtvPercent") <= 100)) problems.push("Maximum LTV must be between 10% and 100%.");
  if (n("minInterestRateMonthly") > n("maxInterestRateMonthly")) problems.push("Minimum rate is above the maximum rate.");
  if (n("defaultInterestRateMonthly") < n("minInterestRateMonthly") || n("defaultInterestRateMonthly") > n("maxInterestRateMonthly")) problems.push("Default rate must sit between the minimum and maximum.");
  if (n("minPrincipal") > n("maxPrincipal")) problems.push("Minimum loan is above the maximum loan.");
  if (n("minTermMonths") > n("maxTermMonths")) problems.push("Shortest term is longer than the longest term.");
  if (!(n("graceDays") >= 0 && n("graceDays") <= 60)) problems.push("Grace days must be 0 to 60.");
  const changed = (Object.keys(f) as (keyof Settings)[]).filter((k) => f[k] !== String(data[k]));

  const save = () => {
    const body: Record<string, string | number | boolean> = {};
    for (const k of changed) body[k] = typeof data[k] === "number" ? Number(f[k]) : typeof data[k] === "boolean" ? f[k] === "true" : f[k].trim();
    update.mutate({ data: body }, {
      onSuccess: () => { refresh(); toast({ title: "Lending policy saved", description: "Applies to new applications from now on. Existing loans keep their terms." }); },
      onError: (e) => toast({ title: "Not saved", description: errMsg(e), variant: "destructive" }),
    });
  };
  const num = (k: Num, label: string, hint: string, step = "1") => (
    <Field label={label} hint={hint}><input data-testid={`input-setting-${k}`} type="number" step={step} className={cn(inputCls, "font-num", f[k] !== String(data[k]) && "border-brass")} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
  );
  const text = (k: "paybillNumber" | "branchName" | "supportPhone", label: string, hint: string) => (
    <Field label={label} hint={hint}><input data-testid={`input-setting-${k}`} className={cn(inputCls, f[k] !== data[k] && "border-brass")} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
  );

  return (
    <div>
      <PageHeader icon={<Settings2 />} eyebrow="Administration" title="Lending policy" sub="The limits every application is checked against, on screen and on the server. Changes are recorded in the audit trail and do not alter loans already on the book."
        actions={<Button data-testid="button-save-settings" disabled={!changed.length || problems.length > 0 || update.isPending} onClick={save}>{update.isPending ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}Save {changed.length ? `${changed.length} change${changed.length === 1 ? "" : "s"}` : ""}</Button>} />
      {problems.length > 0 && <div className="mb-4 rounded-xl bg-rose-50 ring-1 ring-rose-200 px-4 py-3 text-sm text-rose-800">{problems.map((p) => <div key={p}>{p}</div>)}</div>}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-5">
        <Panel title="Online sign-up">
          <div className="mx-5 mb-5 flex items-center justify-between gap-4 rounded-xl border bg-slate-50/60 p-4">
            <span>
              <span id="label-self-signup" className="block text-sm font-semibold text-ink">Let new borrowers apply online</span>
              <span className="block text-xs text-slate-500">They create an account, enter their vehicle, upload ID and logbook and state the amount. Staff still verify everything before a loan is approved.</span>
            </span>
            <button type="button" role="switch" aria-labelledby="label-self-signup" aria-checked={f.selfSignupEnabled === "true"} data-testid="switch-self-signup" onClick={() => setF({ ...f, selfSignupEnabled: f.selfSignupEnabled === "true" ? "false" : "true" })} className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", f.selfSignupEnabled === "true" ? "bg-emerald-500" : "bg-slate-300")}>
              <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", f.selfSignupEnabled === "true" ? "left-[22px]" : "left-0.5")} />
            </button>
          </div>
        </Panel>
        <Panel title="Risk limits">
          <div className="grid md:grid-cols-3 gap-4 px-5 pb-5">
            {num("maxLtvPercent", "Maximum LTV (%)", "Largest loan as a share of the vehicle's valuation.")}
            {num("minPrincipal", "Smallest loan (KES)", "Applications below this are refused.")}
            {num("maxPrincipal", "Largest loan (KES)", "Hard cap regardless of vehicle value.")}
          </div>
        </Panel>
        <Panel title="Pricing and terms">
          <div className="grid md:grid-cols-3 gap-4 px-5 pb-5">
            {num("defaultInterestRateMonthly", "Default rate (% per month)", "Used for online applications.", "0.1")}
            {num("minInterestRateMonthly", "Lowest rate (% per month)", "Officers cannot price below this.", "0.1")}
            {num("maxInterestRateMonthly", "Highest rate (% per month)", "Officers cannot price above this.", "0.1")}
            {num("minTermMonths", "Shortest term (months)", "")}
            {num("maxTermMonths", "Longest term (months)", "")}
            {num("graceDays", "Grace days", "Days after a due date before a loan counts as overdue.")}
          </div>
        </Panel>
        <Panel title="Branch details shown to borrowers">
          <div className="grid md:grid-cols-3 gap-4 px-5 pb-5">
            {text("paybillNumber", "M-Pesa Paybill", "Borrowers pay here using their loan number as the account.")}
            {text("branchName", "Branch name", "")}
            {text("supportPhone", "Support phone", "")}
          </div>
        </Panel>
        <MpesaConnectionPanel />
      </div>
      <aside className="xl:sticky xl:top-24 self-start"><PolicyPreview ltv={n("maxLtvPercent")} rate={n("defaultInterestRateMonthly")} minP={n("minPrincipal")} maxP={n("maxPrincipal")} maxT={n("maxTermMonths")} /></aside>
      </div>
    </div>
  );
}

/** What the policy means for a typical car, so the owner sees the effect of a change before saving. */
function PolicyPreview({ ltv, rate, minP, maxP, maxT }: { ltv: number; rate: number; minP: number; maxP: number; maxT: number }) {
  const cars = [800_000, 1_500_000, 3_000_000];
  const term = Math.min(12, maxT || 12);
  return (
    <div className="rounded-3xl hero-vault text-white p-5 shadow-lg shadow-slate-900/15">
      <div className="text-[10px] uppercase tracking-[0.2em] text-slate-400 font-semibold">What this policy means</div>
      <div className="font-display text-lg mt-1">Most we would lend, over {term} months</div>
      <div className="mt-4 space-y-3">
        {cars.map((v) => {
          const amt = Math.max(0, Math.min(maxP || 0, Math.floor((v * (ltv || 0)) / 100)));
          const ok = amt >= (minP || 0);
          const q = ok && rate >= 0 ? estimate(amt, rate, term) : null;
          return (
            <div key={v} className="rounded-2xl bg-white/5 ring-1 ring-white/10 p-3">
              <div className="flex items-center justify-between text-xs text-slate-300"><span className="flex items-center gap-1.5"><Car className="h-3.5 w-3.5" />Car worth {kes(v, true)}</span><span className="font-num">{ltv || 0}% LTV</span></div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="font-num text-lg font-semibold text-emerald-300">{ok ? kes(amt) : "Below minimum"}</span>
                {q && <span className="font-num text-xs text-slate-300">{kes(q.installment)} / mo</span>}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-[11px] text-slate-400">At the default rate of {rate || 0}% a month, reducing balance. Updates as you type.</p>
    </div>
  );
}
