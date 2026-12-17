import { useEffect, useState } from "react";
import { CheckCircle2, Copy, KeyRound, Link2, Loader2, PlugZap, RadioTower, ShieldCheck, TriangleAlert } from "lucide-react";
import { useGetGateway, useUpdateGateway, useTestGateway, useRegisterGatewayCallbacks, getGetGatewayQueryKey, type Gateway, type GatewayInput } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Panel, LoadingBlock, ErrorState, Field, NativeSelect, inputCls } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { errMsg } from "@/lib/auth";
import { ago } from "@/lib/format";
import { cn } from "@/lib/utils";

const MODE: Record<Gateway["environment"], { label: string; help: string }> = {
  demo: { label: "Demo (no real money)", help: "Prompts are simulated and \"paid\" after a few seconds. Use this to try the flow." },
  sandbox: { label: "Safaricom sandbox", help: "Safaricom's test system with test phone numbers. No real money moves." },
  production: { label: "Live", help: "Real prompts to real phones. Money lands in your paybill or till." },
};

/** Owner-only: the Daraja connection behind "Pay with M-Pesa". */
export function MpesaConnectionPanel() {
  const { data, isLoading, isError, refetch } = useGetGateway();
  const qc = useQueryClient();
  const { toast } = useToast();
  const update = useUpdateGateway();
  const test = useTestGateway();
  const register = useRegisterGatewayCallbacks();
  const [f, setF] = useState<Required<Omit<GatewayInput, "stkEnabled">> & { stkEnabled: boolean } | null>(null);

  useEffect(() => {
    if (data && !f) setF(fromGateway(data));
  }, [data, f]);

  if (isError) return <Panel title="M-Pesa payments (Daraja)"><ErrorState onRetry={() => refetch()} /></Panel>;
  if (isLoading || !data || !f) return <Panel title="M-Pesa payments (Daraja)"><LoadingBlock /></Panel>;

  const set = (k: keyof typeof f) => (v: string | boolean) => setF({ ...f, [k]: v });
  const base = fromGateway(data);
  const dirty = (Object.keys(f) as (keyof typeof f)[]).some((k) => (["consumerKey", "consumerSecret", "passkey"].includes(k) ? !!f[k] : f[k] !== base[k]));
  const store = (g: Gateway) => {
    qc.setQueryData(getGetGatewayQueryKey(), g);
    setF(fromGateway(g));
  };
  const save = () =>
    update.mutate(
      { data: { ...f, consumerKey: f.consumerKey || undefined, consumerSecret: f.consumerSecret || undefined, passkey: f.passkey || undefined } },
      { onSuccess: (g) => { store(g); toast({ title: "M-Pesa connection saved", description: g.ready ? "Ready to take payments." : g.problems[0] }); }, onError: (e) => toast({ title: "Not saved", description: errMsg(e), variant: "destructive" }) },
    );
  const action = (m: typeof test, title: string) =>
    m.mutate(undefined, {
      onSuccess: (r) => { qc.setQueryData(getGetGatewayQueryKey(), r.gateway); toast({ title: r.ok ? title : `${title} failed`, description: r.message, variant: r.ok ? undefined : "destructive" }); },
      onError: (e) => toast({ title: `${title} failed`, description: errMsg(e), variant: "destructive" }),
    });
  const copy = (s: string) => navigator.clipboard?.writeText(s).then(() => toast({ title: "Copied" }));
  const live = f.environment !== "demo";

  return (
    <Panel
      testId="panel-mpesa"
      title={<span className="flex items-center gap-2"><RadioTower className="h-5 w-5 text-emerald-600" />M-Pesa payments (Daraja)</span>}
      action={<StatusPill g={data} />}
    >
      <p className="px-5 -mt-1 mb-4 text-xs text-muted-foreground max-w-3xl">
        Lets borrowers pay with one tap: they get an "enter your M-Pesa PIN" prompt on their phone, and the payment posts to their loan by itself. Paybill payments made the usual way post automatically too once the callback addresses are registered.
        Keys are stored encrypted and are never shown again after saving. Only the owner sees this section.
      </p>

      <div className="grid md:grid-cols-3 gap-4 px-5">
        <Field label="Mode" hint={MODE[f.environment].help}>
          <NativeSelect testId="select-gateway-env" value={f.environment} onChange={(v) => set("environment")(v)}>
            {(Object.keys(MODE) as Gateway["environment"][]).map((k) => <option key={k} value={k}>{MODE[k].label}</option>)}
          </NativeSelect>
        </Field>
        <Field label="Account type">
          <NativeSelect testId="select-gateway-type" value={f.shortcodeType} onChange={(v) => set("shortcodeType")(v)}>
            <option value="paybill">Paybill</option>
            <option value="till">Till (Buy Goods)</option>
          </NativeSelect>
        </Field>
        <div className="flex items-center justify-between gap-3 rounded-xl border bg-slate-50/60 px-4 self-end h-10">
          <span id="label-stk-enabled" className="text-sm font-medium">Borrowers can pay by prompt</span>
          <button type="button" role="switch" aria-labelledby="label-stk-enabled" aria-checked={f.stkEnabled} data-testid="switch-stk" onClick={() => set("stkEnabled")(!f.stkEnabled)} className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors", f.stkEnabled ? "bg-emerald-500" : "bg-slate-300")}>
            <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all", f.stkEnabled ? "left-[22px]" : "left-0.5")} />
          </button>
        </div>
        <Field label={f.shortcodeType === "till" ? "Store number" : "Paybill number"} hint={f.shortcodeType === "till" ? "The head office (store) number Safaricom gave you." : "Borrowers use their loan number as the account."}>
          <input data-testid="input-gateway-shortcode" className={cn(inputCls, "font-num")} value={f.shortcode} onChange={(e) => set("shortcode")(e.target.value.replace(/\D/g, ""))} placeholder={f.environment === "sandbox" ? "174379" : ""} />
        </Field>
        {f.shortcodeType === "till" && (
          <Field label="Till number"><input data-testid="input-gateway-till" className={cn(inputCls, "font-num")} value={f.tillNumber} onChange={(e) => set("tillNumber")(e.target.value.replace(/\D/g, ""))} /></Field>
        )}
        <Field label="Public address of this system" hint="Where Safaricom sends results, e.g. https://loans.yourcompany.co.ke. Must be reachable from the internet over https.">
          <input data-testid="input-gateway-url" className={inputCls} value={f.publicBaseUrl} onChange={(e) => set("publicBaseUrl")(e.target.value.trim())} placeholder="https://" />
        </Field>
      </div>

      {live && (
        <div className="mx-5 mt-4 rounded-2xl border border-dashed p-4">
          <div className="flex items-center gap-2 text-sm font-semibold"><KeyRound className="h-4 w-4 text-primary" />Daraja keys</div>
          <p className="text-xs text-muted-foreground mt-0.5 mb-3">From your app on developer.safaricom.co.ke (sandbox) or the go-live email (live). Leave a box empty to keep what is saved.</p>
          <div className="grid md:grid-cols-3 gap-4">
            <Secret label="Consumer key" saved={data.hasConsumerKey} hint={data.consumerKeyHint ? `Saved, ends in …${data.consumerKeyHint}` : undefined} value={f.consumerKey} onChange={set("consumerKey")} testId="input-gateway-key" />
            <Secret label="Consumer secret" saved={data.hasConsumerSecret} value={f.consumerSecret} onChange={set("consumerSecret")} testId="input-gateway-secret" />
            <Secret label="Lipa na M-Pesa passkey" saved={data.hasPasskey} value={f.passkey} onChange={set("passkey")} testId="input-gateway-passkey" />
          </div>
        </div>
      )}

      {data.problems.length > 0 && !dirty && (
        <div className="mx-5 mt-4 rounded-xl bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-sm text-amber-900" data-testid="gateway-problems">
          <div className="flex items-center gap-2 font-semibold"><TriangleAlert className="h-4 w-4" />Not ready yet</div>
          <ul className="mt-1 list-disc pl-6 text-xs space-y-0.5">{data.problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 px-5 py-4">
        <Button data-testid="button-save-gateway" disabled={!dirty || update.isPending} onClick={save}>{update.isPending && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}Save connection</Button>
        <Button variant="outline" data-testid="button-test-gateway" disabled={dirty || test.isPending} onClick={() => action(test, "Connection test")}>{test.isPending ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <PlugZap className="h-4 w-4 mr-1.5" />}Test connection</Button>
        <Button variant="outline" data-testid="button-register-callbacks" disabled={dirty || register.isPending || !data.publicBaseUrl} onClick={() => action(register, "Callback registration")}>{register.isPending ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Link2 className="h-4 w-4 mr-1.5" />}Register callback addresses</Button>
        {dirty && <span className="text-xs text-muted-foreground">Save first, then test or register.</span>}
      </div>

      <div className="grid md:grid-cols-2 gap-3 px-5 pb-5 text-xs">
        <div className="rounded-xl bg-slate-50 ring-1 ring-slate-200 p-3">
          <div className="font-semibold text-slate-700 mb-1">Last connection test</div>
          <div className="text-slate-600" data-testid="gateway-last-test">{data.lastTestResult ? <>{data.lastTestResult} <span className="text-slate-400">· {ago(data.lastTestAt!)}</span></> : "Not tested yet"}</div>
        </div>
        <div className="rounded-xl bg-slate-50 ring-1 ring-slate-200 p-3">
          <div className="font-semibold text-slate-700 mb-1">Paybill callbacks</div>
          <div className="text-slate-600" data-testid="gateway-register-result">
            {data.c2bRegisterResult ? <>{data.c2bRegisterResult}{data.c2bRegisteredAt && <span className="text-slate-400"> · {ago(data.c2bRegisteredAt)}</span>}</> : "Not registered yet"}
            {data.c2bNeedsRegistering && data.c2bRegisteredAt === null && data.environment !== "demo" && <div className="text-amber-700 mt-1">Register them so paybill payments post automatically.</div>}
          </div>
        </div>
        {data.callbackUrls && (
          <div className="md:col-span-2 rounded-xl bg-slate-50 ring-1 ring-slate-200 p-3">
            <div className="font-semibold text-slate-700 mb-1 flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />Addresses Safaricom will call</div>
            <p className="text-slate-500 mb-2">They contain a private code, so only Safaricom (who is told the address) can post results. None of them contain the word "mpesa", which Safaricom refuses.</p>
            {([["Payment prompt results", data.callbackUrls.stk], ["Paybill confirmation", data.callbackUrls.confirmation], ["Paybill validation", data.callbackUrls.validation]] as const).map(([l, u]) => (
              <div key={l} className="flex items-center gap-2 py-0.5">
                <span className="w-44 shrink-0 text-slate-500">{l}</span>
                <code className="flex-1 truncate font-num text-[11px] text-slate-700">{u}</code>
                <button onClick={() => copy(u)} className="p-1 rounded hover:bg-slate-200" title="Copy"><Copy className="h-3 w-3" /></button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}

function fromGateway(g: Gateway) {
  return {
    environment: g.environment,
    shortcodeType: g.shortcodeType,
    shortcode: g.shortcode ?? "",
    tillNumber: g.tillNumber ?? "",
    publicBaseUrl: g.publicBaseUrl ?? "",
    stkEnabled: g.stkEnabled,
    consumerKey: "",
    consumerSecret: "",
    passkey: "",
  };
}

function StatusPill({ g }: { g: Gateway }) {
  const on = g.stkAvailable;
  return (
    <span data-testid="gateway-status" className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1", on ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-amber-50 text-amber-700 ring-amber-200")}>
      {on ? <CheckCircle2 className="h-3.5 w-3.5" /> : <TriangleAlert className="h-3.5 w-3.5" />}
      {on ? (g.environment === "demo" ? "Demo mode on" : g.environment === "sandbox" ? "Sandbox ready" : "Live") : g.stkEnabled ? "Needs setup" : "Prompts off"}
    </span>
  );
}

function Secret({ label, saved, hint, value, onChange, testId }: { label: string; saved: boolean; hint?: string; value: string; onChange: (v: string) => void; testId: string }) {
  return (
    <Field label={label} hint={value ? "Will replace the saved one" : saved ? (hint ?? "Saved") : "Not saved yet"}>
      <input data-testid={testId} type="password" autoComplete="new-password" className={cn(inputCls, "font-num")} value={value} placeholder={saved ? "•••••••• saved" : ""} onChange={(e) => onChange(e.target.value.trim())} />
    </Field>
  );
}
