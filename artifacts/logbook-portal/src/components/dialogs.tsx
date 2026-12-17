import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, ArrowRight, Banknote, Building2, Check, Clock, CreditCard, Smartphone } from "lucide-react";
import {
  useCreateCustomer,
  useUpdateCustomer,
  useCreateVehicle,
  useCreateLoan,
  useCreatePayment,
  useApplyForLoan,
  useReportMyPayment,
  useListCustomers,
  useListVehicles,
  useListLoans,
  useGetSettings,
  getListVehiclesQueryKey,
  getListLoansQueryKey,
  type Customer,
  type KycStatus,
  type CustodyStatus,
  type TrackerStatus,
  type PaymentMethod,
  type Vehicle,
  type LoanWithDetails,
  type Settings,
} from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { Field, NativeSelect, inputCls, useRefreshAll, AnimatedNumber, Plate } from "@/components/kit";
import { kes, estimate, nairobiToday, METHOD_LABEL } from "@/lib/format";
import { errMsg, useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

export function Shell({ open, onOpenChange, eyebrow, title, desc, children, wide }: { open: boolean; onOpenChange: (o: boolean) => void; eyebrow: string; title: string; desc?: string; children: ReactNode; wide?: boolean }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("bg-slate-50 border-slate-200/90 rounded-2xl p-0 overflow-hidden max-h-[92dvh] overflow-y-auto shadow-2xl [&>button]:text-white/80 [&>button:hover]:text-white [&>button]:bg-white/10 [&>button]:hover:bg-white/20 [&>button]:rounded-full [&>button]:p-1.5 [&>button]:top-4 [&>button]:right-4", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        <div className="px-6 py-5 bg-gradient-to-r from-[#0F172A] via-[#17284E] to-[#1D4ED8] text-white relative overflow-hidden">
          <div className="absolute -right-12 -top-12 h-36 w-36 rounded-full bg-sky-400/20 blur-2xl pointer-events-none" />
          <DialogHeader className="relative text-left">
            <div className="text-[10px] uppercase tracking-[0.22em] text-sky-300 font-semibold">{eyebrow}</div>
            <DialogTitle className="font-display text-2xl font-bold text-white mt-0.5">{title}</DialogTitle>
            {desc && <DialogDescription className="text-slate-300 text-xs mt-1">{desc}</DialogDescription>}
          </DialogHeader>
        </div>
        <div className="p-6">{children}</div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Customer ---------------- */
export function CustomerDialog({ open, onOpenChange, customer }: { open: boolean; onOpenChange: (o: boolean) => void; customer?: Customer | null }) {
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const create = useCreateCustomer();
  const update = useUpdateCustomer();
  const { can } = useAuth();
  const isApprover = can("kyc.verify");
  const blank = { fullName: "", email: "", phone: "+254 7", nationalId: "", location: "Nairobi", kycStatus: "pending" as KycStatus, creditScore: "650" };
  const [f, setF] = useState(blank);
  useEffect(() => {
    if (open) {
      setF(customer ? { fullName: customer.fullName, email: customer.email, phone: customer.phone, nationalId: customer.nationalId, location: customer.location, kycStatus: customer.kycStatus, creditScore: String(customer.creditScore) } : blank);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, customer?.id]);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const scoreOk = !isApprover || (Number(f.creditScore) >= 300 && Number(f.creditScore) <= 850);
  const valid = f.fullName.trim().length >= 2 && /^\S+@\S+\.\S+$/.test(f.email.trim()) && f.phone.replace(/\D/g, "").length >= 9 && f.nationalId.trim().length >= 5 && f.location.trim().length >= 2 && scoreOk;
  const pending = create.isPending || update.isPending;

  const submit = () => {
    const score = Number(f.creditScore) || 0;
    // Officers can't set scores or sign off KYC; only send what changed so the server rules apply cleanly.
    const data = {
      fullName: f.fullName, email: f.email, phone: f.phone, nationalId: f.nationalId, location: f.location,
      ...(customer ? (f.kycStatus !== customer.kycStatus ? { kycStatus: f.kycStatus } : {}) : { kycStatus: f.kycStatus }),
      ...(isApprover && (!customer || score !== customer.creditScore) ? { creditScore: score } : {}),
    };
    const done = (msg: string) => { refresh(); toast({ title: msg, description: data.fullName }); onOpenChange(false); };
    const fail = (e: unknown) => toast({ title: "Could not save", description: errMsg(e), variant: "destructive" });
    if (customer) update.mutate({ id: customer.id, data }, { onSuccess: () => done("Borrower updated"), onError: fail });
    else create.mutate({ data }, { onSuccess: () => done("Borrower onboarded"), onError: fail });
  };

  return (
    <Shell open={open} onOpenChange={onOpenChange} eyebrow={customer ? "Edit profile" : "New borrower"} title={customer ? customer.fullName : "Onboard a borrower"} desc="Identity and contact details used for KYC and M-Pesa reconciliation.">
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2"><Field label="Full name"><input data-testid="input-fullname" className={inputCls} value={f.fullName} onChange={(e) => set("fullName")(e.target.value)} placeholder="Wanjiku Kamau" /></Field></div>
        <Field label="Email"><input data-testid="input-email" className={inputCls} value={f.email} onChange={(e) => set("email")(e.target.value)} placeholder="name@mail.co.ke" /></Field>
        <Field label="Phone"><input data-testid="input-phone" className={inputCls} value={f.phone} onChange={(e) => set("phone")(e.target.value)} /></Field>
        <Field label="National ID"><input data-testid="input-nationalid" className={cn(inputCls, "font-num")} value={f.nationalId} onChange={(e) => set("nationalId")(e.target.value)} placeholder="29384756" /></Field>
        <Field label="Location"><input data-testid="input-location" className={inputCls} value={f.location} onChange={(e) => set("location")(e.target.value)} /></Field>
        <Field label="KYC status">
          <NativeSelect testId="select-kyc" value={f.kycStatus} onChange={set("kycStatus")}>
            {customer && (isApprover || customer.kycStatus === "verified") && <option value="verified">Verified</option>}
            {(isApprover || customer?.kycStatus !== "flagged") && <option value="pending">Pending</option>}
            <option value="flagged">Flagged</option>
          </NativeSelect>
        </Field>
        <Field label="Credit score" hint={isApprover ? "300 to 850" : "Set by a manager"}><input data-testid="input-creditscore" type="number" min={300} max={850} disabled={!isApprover} className={cn(inputCls, "font-num disabled:opacity-60")} value={f.creditScore} onChange={(e) => set("creditScore")(e.target.value)} /></Field>
        {!isApprover && <p className="col-span-2 text-[11px] text-muted-foreground -mt-2">A manager signs off KYC once ID and documents are checked. You can flag a borrower if something looks wrong.</p>}
      </div>
      <div className="flex justify-end gap-2 mt-6">
        <Button variant="ghost" onClick={() => onOpenChange(false)} data-testid="button-cancel">Cancel</Button>
        <Button data-testid="button-save-customer" disabled={!valid || pending} onClick={submit}>{pending ? "Saving..." : customer ? "Save changes" : "Create borrower"}</Button>
      </div>
    </Shell>
  );
}

/* ---------------- Vehicle ---------------- */
export function VehicleDialog({ open, onOpenChange, customerId }: { open: boolean; onOpenChange: (o: boolean) => void; customerId?: number }) {
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const create = useCreateVehicle();
  const { can } = useAuth();
  const isApprover = can("vault.manage");
  const { data: customers } = useListCustomers();
  const blank = { customerId: customerId ? String(customerId) : "", registrationNumber: "", make: "Toyota", model: "", year: "2016", color: "", chassisNumber: "", logbookNumber: "", valuationAmount: "1500000", logbookCustodyStatus: "pending_verification" as CustodyStatus, trackerStatus: "not_installed" as TrackerStatus };
  const [f, setF] = useState(blank);
  useEffect(() => { if (open) setF({ ...blank, customerId: customerId ? String(customerId) : "" }); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, customerId]);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const thisYear = new Date().getFullYear();
  const valid = !!f.customerId && f.registrationNumber.trim().length >= 5 && f.make.trim().length >= 2 && !!f.model.trim() && f.color.trim().length >= 2 && f.chassisNumber.trim().length >= 5 && f.logbookNumber.trim().length >= 4 && Number(f.valuationAmount) >= 10000 && Number(f.year) >= 1980 && Number(f.year) <= thisYear + 1;

  const submit = () => {
    create.mutate(
      { data: { ...f, customerId: Number(f.customerId), year: Number(f.year), valuationAmount: Number(f.valuationAmount), registrationNumber: f.registrationNumber.toUpperCase() } },
      {
        onSuccess: (v) => { refresh(); toast({ title: "Vehicle registered", description: v.logbookCustodyStatus === "pending_verification" ? `${v.registrationNumber} added. Check the logbook into the vault once it has been verified.` : `${v.registrationNumber} added to the vault register` }); onOpenChange(false); },
        onError: (e) => toast({ title: "Could not register", description: errMsg(e), variant: "destructive" }),
      },
    );
  };

  return (
    <Shell open={open} onOpenChange={onOpenChange} eyebrow="Collateral intake" title="Register a vehicle" desc="Capture the logbook details exactly as printed by NTSA.">
      <div className="mb-5 rounded-xl bg-ink text-parchment p-4 flex items-center justify-between">
        <div>
          <div className="text-[10px] uppercase tracking-widest opacity-60">Plate preview</div>
          <div className="mt-1"><Plate reg={f.registrationNumber.toUpperCase() || "KDA 000A"} /></div>
        </div>
        <div className="text-right">
          <div className="text-[10px] uppercase tracking-widest opacity-60">Valuation</div>
          <div className="font-num text-lg text-sky-300 font-semibold">{kes(Number(f.valuationAmount))}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="col-span-2"><Field label="Owner">
          <NativeSelect testId="select-owner" value={f.customerId} onChange={set("customerId")}>
            <option value="">Select borrower</option>
            {customers?.map((c) => <option key={c.id} value={c.id}>{c.fullName}</option>)}
          </NativeSelect>
        </Field></div>
        <Field label="Registration"><input data-testid="input-reg" className={cn(inputCls, "font-num uppercase")} value={f.registrationNumber} onChange={(e) => set("registrationNumber")(e.target.value)} placeholder="KDG 412M" /></Field>
        <Field label="Year"><input data-testid="input-year" type="number" className={cn(inputCls, "font-num")} value={f.year} onChange={(e) => set("year")(e.target.value)} /></Field>
        <Field label="Make"><input data-testid="input-make" className={inputCls} value={f.make} onChange={(e) => set("make")(e.target.value)} /></Field>
        <Field label="Model"><input data-testid="input-model" className={inputCls} value={f.model} onChange={(e) => set("model")(e.target.value)} placeholder="Fielder" /></Field>
        <Field label="Color"><input data-testid="input-color" className={inputCls} value={f.color} onChange={(e) => set("color")(e.target.value)} placeholder="Silver" /></Field>
        <Field label="Valuation (KES)"><input data-testid="input-valuation" type="number" className={cn(inputCls, "font-num")} value={f.valuationAmount} onChange={(e) => set("valuationAmount")(e.target.value)} /></Field>
        <Field label="Chassis no."><input data-testid="input-chassis" className={cn(inputCls, "font-num")} value={f.chassisNumber} onChange={(e) => set("chassisNumber")(e.target.value)} /></Field>
        <Field label="Logbook no."><input data-testid="input-logbook" className={cn(inputCls, "font-num")} value={f.logbookNumber} onChange={(e) => set("logbookNumber")(e.target.value)} /></Field>
        <Field label="Logbook custody">
          <NativeSelect testId="select-custody" value={f.logbookCustodyStatus} onChange={set("logbookCustodyStatus")}>
            <option value="pending_verification">Pending verification</option>
            {isApprover && <option value="in_vault">Checked into vault</option>}
          </NativeSelect>
        </Field>
        <Field label="GPS tracker">
          <NativeSelect testId="select-tracker" value={f.trackerStatus} onChange={set("trackerStatus")}>
            <option value="not_installed">Not installed</option><option value="active">Active</option><option value="offline">Offline</option>
          </NativeSelect>
        </Field>
      </div>
      <div className="flex justify-end gap-2 mt-6">
        <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button data-testid="button-save-vehicle" disabled={!valid || create.isPending} onClick={submit}>{create.isPending ? "Registering..." : "Register vehicle"}</Button>
      </div>
    </Shell>
  );
}

/* ---------------- Loan origination / application ---------------- */
const TERMS = [3, 6, 9, 12, 18, 24, 36];
const roundDown = (n: number, step: number) => Math.floor(n / step) * step;

/** Staff originate a loan; a borrower (portalVehicles given) applies against one of their own vehicles. */
export function LoanDialog({ open, onOpenChange, customerId, portalVehicles }: { open: boolean; onOpenChange: (o: boolean) => void; customerId?: number; portalVehicles?: Vehicle[] }) {
  const portal = !!portalVehicles;
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const { isAdmin, can } = useAuth();
  const isApprover = can("loans.approve");
  const { data: settings } = useGetSettings();
  const createLoan = useCreateLoan();
  const apply = useApplyForLoan();
  const { data: customers } = useListCustomers(undefined, { query: { enabled: open && !portal } as never });
  const [cid, setCid] = useState(customerId ? String(customerId) : "");
  const [vid, setVid] = useState("");
  const [principal, setPrincipal] = useState(300000);
  const [term, setTerm] = useState(12);
  const [rate, setRate] = useState(4);
  const [purpose, setPurpose] = useState("");
  const [approveNow, setApproveNow] = useState(false);
  const [done, setDone] = useState<LoanWithDetails | null>(null);
  const staffVehicles = useListVehicles(
    { customerId: cid ? Number(cid) : undefined },
    { query: { enabled: open && !portal && !!cid, queryKey: getListVehiclesQueryKey({ customerId: Number(cid) }) } },
  );
  const vehicles = portal ? portalVehicles : staffVehicles.data;
  const available = (v: Vehicle) => !v.openLoanId;

  useEffect(() => {
    if (open) { setCid(customerId ? String(customerId) : ""); setVid(""); setDone(null); setPurpose(""); setApproveNow(false); }
  }, [open, customerId]);
  useEffect(() => { if (open && settings) setRate(settings.defaultInterestRateMonthly); }, [open, settings]);
  useEffect(() => {
    if (vehicles && !vehicles.find((v) => String(v.id) === vid && available(v))) {
      const first = vehicles.find(available);
      setVid(first ? String(first.id) : "");
    }
  }, [vehicles, vid]);

  const s: Settings | undefined = settings;
  const vehicle = vehicles?.find((v) => String(v.id) === vid);
  const valuation = vehicle?.valuationAmount ?? 0;
  const minP = s?.minPrincipal ?? 50000;
  const ltvCap = s?.maxLtvPercent ?? 70;
  const maxP = s ? Math.min(s.maxPrincipal, valuation ? roundDown((valuation * ltvCap) / 100, 10000) : s.maxPrincipal) : 0;
  const canBorrow = !!vehicle && maxP >= minP;
  const terms = TERMS.filter((t) => !s || (t >= s.minTermMonths && t <= s.maxTermMonths));
  useEffect(() => { if (canBorrow && (principal > maxP || principal < minP)) setPrincipal(Math.max(minP, Math.min(maxP, roundDown(maxP / 2, 10000)))); }, [canBorrow, maxP, minP, principal]);
  useEffect(() => { if (terms.length && !terms.includes(term)) setTerm(terms[Math.min(terms.length - 1, 3)]); }, [terms, term]);

  const ltv = valuation ? (principal / valuation) * 100 : 0;
  const est = useMemo(() => estimate(principal, rate, term), [principal, rate, term]);
  const ltvTone = ltv > ltvCap ? "bg-bad" : ltv > ltvCap * 0.8 ? "bg-brass" : "bg-ok";
  const pending = createLoan.isPending || apply.isPending;

  const submit = () => {
    const onSuccess = (l: LoanWithDetails) => {
      refresh();
      setDone(l);
      toast({ title: portal ? "Application submitted" : l.status === "pending_approval" ? "Application captured" : "Loan approved and disbursed", description: `${l.loanNumber} · ${kes(l.principalAmount)}` });
    };
    const onError = (e: unknown) => toast({ title: "Could not submit", description: errMsg(e), variant: "destructive" });
    if (portal) {
      apply.mutate({ data: { vehicleId: Number(vid), principalAmount: principal, termMonths: term, purpose: purpose.trim() || undefined } }, { onSuccess, onError });
    } else {
      createLoan.mutate(
        { data: { customerId: Number(cid), vehicleId: Number(vid), principalAmount: principal, interestRateMonthly: rate, termMonths: term, purpose: purpose.trim() || undefined, approveNow: isAdmin && approveNow } },
        { onSuccess, onError },
      );
    }
  };

  return (
    <Shell wide open={open} onOpenChange={onOpenChange} eyebrow={portal ? "Logbook loan application" : "Loan origination"} title={portal ? "Borrow against your car" : "Capture a loan application"} desc={portal ? "Move the sliders to see your repayments. Nothing is final until our credit team approves it." : "Installments use a reducing balance. A manager approves before any money goes out."}>
      <AnimatePresence mode="wait">
        {done ? (
          <motion.div key="done" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="py-10 text-center">
            <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 260, damping: 16 }} className="mx-auto h-16 w-16 rounded-full bg-primary grid place-items-center text-white shadow-lg shadow-blue-600/30"><Check className="h-8 w-8" strokeWidth={3} /></motion.div>
            <div className="font-display text-2xl mt-5">{portal ? "Application received" : done.status === "pending_approval" ? "Sent for approval" : "Loan on the book"}</div>
            <p className="text-muted-foreground text-sm mt-1 max-w-md mx-auto">
              Reference <span className="font-num text-foreground">{done.loanNumber}</span>.{" "}
              {portal
                ? "Our credit team will call you within one business day. Bring your original logbook to the branch if it is not already with us."
                : done.status === "pending_approval"
                  ? approveNow && isAdmin
                    ? "It could not be approved yet. Open the loan to see what is missing."
                    : isApprover ? "Another manager must approve it, because you captured it." : "It is now in the managers' decision queue."
                  : `First installment of ${kes(done.monthlyInstallment)} is due ${done.firstDueDate ?? ""}.`}
            </p>
            <Button className="mt-6" data-testid="button-done" onClick={() => onOpenChange(false)}>Done</Button>
          </motion.div>
        ) : (
          <motion.div key="form" className="grid md:grid-cols-[1fr_280px] gap-6">
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-4">
                {!portal && (
                  <Field label="Borrower">
                    <NativeSelect testId="select-loan-customer" value={cid} onChange={(v) => { setCid(v); setVid(""); }}>
                      <option value="">Select borrower</option>
                      {customers?.map((c) => <option key={c.id} value={c.id} disabled={c.kycStatus === "flagged"}>{c.fullName}{c.kycStatus === "flagged" ? " (flagged)" : ""}</option>)}
                    </NativeSelect>
                  </Field>
                )}
                <div className={portal ? "col-span-2" : ""}>
                  <Field label="Collateral vehicle">
                    <NativeSelect testId="select-loan-vehicle" value={vid} onChange={setVid}>
                      {!vehicles?.some(available) && <option value="">{portal || cid ? "No free vehicle on file" : "Choose borrower first"}</option>}
                      {vehicles?.map((v) => (
                        <option key={v.id} value={v.id} disabled={!available(v)}>
                          {v.registrationNumber} · {v.year} {v.make} {v.model}{v.openLoanNumber ? ` (secures ${v.openLoanNumber})` : ""}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                </div>
              </div>
              {vehicle && !canBorrow && (
                <p className="text-xs rounded-lg bg-amber-50 text-amber-800 ring-1 ring-amber-200 px-3 py-2">At {ltvCap}% of a {kes(valuation)} valuation, this vehicle supports less than our minimum loan of {kes(minP)}.</p>
              )}
              <div className={cn(!canBorrow && "opacity-50 pointer-events-none")}>
                <div className="flex justify-between items-baseline mb-3"><span className="text-[11px] uppercase tracking-[0.14em] font-semibold text-muted-foreground">Amount</span><span className="font-num text-lg font-semibold" data-testid="text-principal">{kes(principal)}</span></div>
                <Slider data-testid="slider-principal" min={minP} max={Math.max(minP + 10000, maxP)} step={10000} value={[principal]} onValueChange={([v]) => setPrincipal(v)} />
                <div className="flex justify-between text-[11px] text-muted-foreground mt-1 font-num"><span>{kes(minP)}</span><span>max {kes(maxP)}</span></div>
              </div>
              <div>
                <div className="flex justify-between items-baseline mb-3"><span className="text-[11px] uppercase tracking-[0.14em] font-semibold text-muted-foreground">Term</span><span className="font-num text-lg font-semibold">{term} months</span></div>
                <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.max(1, terms.length)}, minmax(0, 1fr))` }}>
                  {terms.map((t) => (
                    <button key={t} type="button" data-testid={`button-term-${t}`} onClick={() => setTerm(t)} className={cn("rounded-lg py-2 text-sm font-num border transition-all", term === t ? "bg-primary text-primary-foreground border-primary scale-[1.03]" : "hover:border-brass")}>{t}</button>
                  ))}
                </div>
              </div>
              {!portal && s && (
                <div>
                  <div className="flex justify-between items-baseline mb-3"><span className="text-[11px] uppercase tracking-[0.14em] font-semibold text-muted-foreground">Interest rate</span><span className="font-num text-lg font-semibold">{rate.toFixed(1)}% / mo</span></div>
                  <Slider data-testid="slider-rate" min={s.minInterestRateMonthly} max={s.maxInterestRateMonthly} step={0.1} value={[rate]} onValueChange={([v]) => setRate(Math.round(v * 10) / 10)} />
                  <div className="flex justify-between text-[11px] text-muted-foreground mt-1 font-num"><span>{s.minInterestRateMonthly}%</span><span>policy default {s.defaultInterestRateMonthly}%</span><span>{s.maxInterestRateMonthly}%</span></div>
                </div>
              )}
              {portal && s && <p className="text-xs text-muted-foreground">Rate: {s.defaultInterestRateMonthly}% per month on the reducing balance. The credit team confirms the final terms.</p>}
              <Field label="Purpose"><input data-testid="input-purpose" maxLength={200} className={inputCls} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="School fees, stock, working capital..." /></Field>
              {!portal && isAdmin && (
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input data-testid="checkbox-approve-now" type="checkbox" checked={approveNow} onChange={(e) => setApproveNow(e.target.checked)} className="accent-[hsl(var(--brass))] h-4 w-4" />
                  Approve and disburse today (owner override)
                </label>
              )}
            </div>
            <div className="rounded-2xl hero-vault text-white p-5 flex flex-col">
              <div className="text-[10px] uppercase tracking-[0.2em] text-slate-300">Monthly installment</div>
              <AnimatedNumber value={est.installment} format={(n) => kes(n)} className="text-3xl font-bold text-white mt-1 block" />
              <div className="mt-5 space-y-2.5 text-sm">
                <Row k="Total payable" v={kes(est.total)} />
                <Row k="Total interest" v={kes(est.interest)} />
                <Row k="Vehicle value" v={valuation ? kes(valuation) : "-"} />
              </div>
              <div className="mt-5">
                <div className="flex justify-between text-xs mb-1.5"><span className="opacity-70">Loan-to-value</span><span className="font-num">{ltv.toFixed(1)}%</span></div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden relative">
                  <motion.div className={cn("h-full rounded-full", ltvTone)} animate={{ width: `${Math.min(100, ltv)}%` }} transition={{ type: "spring", stiffness: 120, damping: 20 }} />
                  <div className="absolute top-0 bottom-0 w-px bg-parchment/60" style={{ left: `${ltvCap}%` }} />
                </div>
                <div className="text-[10px] opacity-60 mt-1">Policy ceiling {ltvCap}%</div>
              </div>
              <Button data-testid="button-submit-loan" className="w-full bg-primary text-white hover:bg-primary/90 mt-6 shadow-md shadow-blue-600/25" disabled={!cid && !portal || !vid || !canBorrow || pending || ltv > ltvCap} onClick={submit}>
                {pending ? "Submitting..." : portal ? "Submit application" : approveNow && isAdmin ? "Create and approve" : "Send for approval"}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Shell>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between"><span className="opacity-60">{k}</span><span className="font-num">{v}</span></div>;
}

/* ---------------- Payment ---------------- */
const METHODS: { v: PaymentMethod; icon: ReactNode; activeCls: string; iconActiveCls: string }[] = [
  { v: "mpesa", icon: <Smartphone className="h-4 w-4" />, activeCls: "border-emerald-500 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-500/20 shadow-sm", iconActiveCls: "bg-emerald-600 text-white" },
  { v: "bank_transfer", icon: <Building2 className="h-4 w-4" />, activeCls: "border-blue-500 bg-blue-50 text-blue-900 ring-1 ring-blue-500/20 shadow-sm", iconActiveCls: "bg-blue-600 text-white" },
  { v: "card", icon: <CreditCard className="h-4 w-4" />, activeCls: "border-indigo-500 bg-indigo-50 text-indigo-900 ring-1 ring-indigo-500/20 shadow-sm", iconActiveCls: "bg-indigo-600 text-white" },
  { v: "cash", icon: <Banknote className="h-4 w-4" />, activeCls: "border-amber-500 bg-amber-50 text-amber-900 ring-1 ring-amber-500/20 shadow-sm", iconActiveCls: "bg-amber-500 text-white" },
];
const PAYABLE = new Set(["active", "overdue", "written_off"]);

function referenceProblem(method: PaymentMethod, ref: string): string | null {
  const r = ref.trim().toUpperCase();
  if (method === "cash") return null;
  if (!r) return method === "mpesa" ? "Enter the M-Pesa confirmation code" : "Enter the transaction reference";
  if (method === "mpesa" && !/^[A-Z0-9]{10}$/.test(r)) return "M-Pesa codes are 10 letters and numbers, like SLK4P9QW2E";
  if (r.length < 6) return "Reference looks too short";
  return null;
}

/** Staff post a received payment; a borrower (portalLoans given) reports one for the branch to confirm. */
export function PaymentDialog({ open, onOpenChange, loanId, customerId, portalLoans }: { open: boolean; onOpenChange: (o: boolean) => void; loanId?: number; customerId?: number; portalLoans?: LoanWithDetails[] }) {
  const portal = !!portalLoans;
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const { data: settings } = useGetSettings();
  const create = useCreatePayment();
  const report = useReportMyPayment();
  const params = customerId ? { customerId } : undefined;
  const staffLoans = useListLoans(params, { query: { enabled: open && !portal, queryKey: getListLoansQueryKey(params) } });
  const loans = portal ? portalLoans : staffLoans.data;
  const payable = useMemo(() => (loans ?? []).filter((l) => PAYABLE.has(l.status) && l.remainingBalance > 0), [loans]);
  const [lid, setLid] = useState(loanId ? String(loanId) : "");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("mpesa");
  const [ref, setRef] = useState("");
  const [paidOn, setPaidOn] = useState(nairobiToday());
  const [notes, setNotes] = useState("");
  const [done, setDone] = useState<{ amount: number; ref: string; pending: boolean } | null>(null);

  useEffect(() => {
    if (open) { setLid(loanId ? String(loanId) : ""); setDone(null); setRef(""); setNotes(""); setAmount(""); setMethod("mpesa"); setPaidOn(nairobiToday()); }
  }, [open, loanId]);
  useEffect(() => { if (open && payable.length && !payable.some((l) => String(l.id) === lid)) setLid(String(payable[0].id)); }, [open, payable, lid]);
  const loan = payable.find((l) => String(l.id) === lid);
  const suggested = loan ? Math.min(loan.remainingBalance, loan.arrearsAmount > 0 ? loan.arrearsAmount : (loan.nextInstallmentAmount ?? loan.monthlyInstallment)) : 0;
  useEffect(() => { if (loan && !amount) setAmount(String(Math.round(suggested))); }, [loan, amount, suggested]);

  const methods = portal ? METHODS.filter((m) => m.v === "mpesa" || m.v === "bank_transfer") : METHODS;
  const amt = Math.round(Number(amount) || 0);
  const after = loan ? Math.max(0, loan.remainingBalance - amt) : 0;
  const refErr = referenceProblem(method, ref);
  const amountErr = !loan ? null : amt <= 0 ? "Enter an amount" : amt > loan.remainingBalance ? `More than the balance of ${kes(loan.remainingBalance)}` : null;
  const dateErr = !portal && (!paidOn || paidOn > nairobiToday()) ? "Date cannot be in the future" : null;
  const pending = create.isPending || report.isPending;

  const submit = () => {
    const onError = (e: unknown) => toast({ title: portal ? "Could not send" : "Payment not posted", description: errMsg(e), variant: "destructive" });
    const reference = ref.trim().toUpperCase() || undefined;
    if (portal) {
      report.mutate(
        { data: { loanId: Number(lid), amount: amt, paymentMethod: method as "mpesa" | "bank_transfer", referenceCode: reference ?? "" } },
        { onSuccess: (p) => { refresh(); setDone({ amount: p.amount, ref: p.referenceCode, pending: true }); }, onError },
      );
    } else {
      create.mutate(
        { data: { loanId: Number(lid), amount: amt, paymentMethod: method, referenceCode: reference, paidOn, notes: notes.trim() || undefined } },
        {
          onSuccess: (p) => { refresh(); setDone({ amount: p.amount, ref: p.referenceCode, pending: false }); toast({ title: "Repayment posted", description: `${kes(p.amount)} via ${METHOD_LABEL[p.paymentMethod]} · ${p.referenceCode}` }); },
          onError,
        },
      );
    }
  };

  return (
    <Shell open={open} onOpenChange={onOpenChange} eyebrow={portal ? "Tell us about a payment" : "Record repayment"} title={portal ? "I've made a payment" : "Post a repayment"} desc={portal ? "Pay first through M-Pesa or your bank, then enter the code here so we can match it." : undefined}>
      <AnimatePresence mode="wait">
        {done ? (
          <motion.div key="ok" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="py-8 text-center">
            <motion.div initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 260, damping: 14 }} className={cn("mx-auto h-20 w-20 rounded-full grid place-items-center text-white", done.pending ? "bg-amber-500" : "bg-ok")}>
              {done.pending ? <Clock className="h-9 w-9" /> : <Check className="h-9 w-9" strokeWidth={3} />}
            </motion.div>
            <div className="font-display text-2xl mt-6">{done.pending ? "Payment reported" : `${kes(done.amount)} posted`}</div>
            <p className="text-sm text-muted-foreground mt-1 max-w-sm mx-auto">
              {done.pending
                ? `We'll match ${kes(done.amount)} (ref ${done.ref}) against our statement, usually the same business day. Your balance updates once it's confirmed.`
                : <>Reference <span className="font-num text-foreground">{done.ref}</span></>}
            </p>
            <Button className="mt-6" data-testid="button-payment-done" onClick={() => onOpenChange(false)}>Close</Button>
          </motion.div>
        ) : (
          <motion.div key="form" className="space-y-5">
            {portal && settings && (
              <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200/80 rounded-xl px-3.5 py-2.5">
                M-Pesa: Lipa na M-Pesa, Paybill <span className="font-num font-semibold">{settings.paybillNumber}</span>, account number = your loan number{loan ? <> (<span className="font-num font-semibold">{loan.loanNumber}</span>)</> : null}.
              </div>
            )}
            <Field label="Loan">
              <NativeSelect testId="select-payment-loan" value={lid} onChange={(v) => { setLid(v); setAmount(""); }} className="bg-white border-slate-200 shadow-2xs">
                {!payable.length && <option value="">No loan with a balance</option>}
                {payable.map((l) => <option key={l.id} value={l.id}>{l.loanNumber} · {l.vehicleReg} · {portal ? "" : `${l.customerName} · `}balance {kes(l.remainingBalance)}</option>)}
              </NativeSelect>
            </Field>
            {loan && loan.arrearsAmount > 0 && (
              <div className="flex items-start gap-2 text-xs text-rose-800 bg-rose-50 ring-1 ring-rose-200 rounded-lg px-3 py-2"><AlertTriangle className="h-4 w-4 shrink-0" />{kes(loan.arrearsAmount)} is overdue{loan.daysPastDue ? `, ${loan.daysPastDue} days late` : ""}. Payments clear the oldest installment first.</div>
            )}
            <div>
              <span className="text-[11px] uppercase tracking-[0.14em] font-semibold text-muted-foreground">Payment method</span>
              <div className={cn("grid gap-2 mt-1.5", methods.length === 4 ? "grid-cols-4" : "grid-cols-2")}>
                {methods.map((m) => {
                  const selected = method === m.v;
                  return (
                    <button key={m.v} type="button" data-testid={`button-method-${m.v}`} onClick={() => setMethod(m.v)} className={cn("rounded-xl border p-2.5 flex flex-col items-center gap-1.5 text-xs font-semibold transition-all", selected ? m.activeCls : "bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50")}>
                      <span className={cn("h-8 w-8 rounded-lg grid place-items-center transition-colors", selected ? m.iconActiveCls : "bg-slate-100 text-slate-500")}>{m.icon}</span>
                      <span>{METHOD_LABEL[m.v]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <Field label="Amount (KES)" hint={amountErr ?? undefined}>
              <input data-testid="input-amount" type="number" min={1} inputMode="numeric" className={cn(inputCls, "font-num text-xl font-semibold h-12 bg-white border-slate-200 shadow-2xs", amountErr && amount && "border-rose-400")} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            {loan && (
              <div className="flex flex-wrap gap-2 -mt-2">
                {([
                  ...(loan.arrearsAmount > 0 ? [["Overdue amount", loan.arrearsAmount]] : []),
                  ["Next installment", loan.nextInstallmentAmount ?? loan.monthlyInstallment],
                  ["Clear balance", loan.remainingBalance],
                ] as [string, number][]).map(([l, v]) => {
                  const target = String(Math.round(Math.min(v, loan.remainingBalance)));
                  const active = amount === target;
                  return (
                    <button key={l} type="button" data-testid={`button-quick-${l.toLowerCase().replace(/\s/g, "-")}`} onClick={() => setAmount(target)} className={cn("rounded-full border px-3.5 py-1 text-xs font-semibold transition-all", active ? "bg-blue-600 text-white border-blue-600 shadow-sm shadow-blue-600/20" : "bg-blue-50/70 border-blue-200 text-blue-700 hover:bg-blue-100")}>{l} · {kes(Number(target), true)}</button>
                  );
                })}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              {method !== "cash" ? (
                <Field label={method === "mpesa" ? "M-Pesa code" : "Transaction reference"} hint={ref ? (refErr ?? undefined) : undefined}>
                  <input data-testid="input-reference" maxLength={40} className={cn(inputCls, "font-num uppercase bg-white border-slate-200", ref && refErr && "border-rose-400")} value={ref} onChange={(e) => setRef(e.target.value)} placeholder={method === "mpesa" ? "SLK4P9QW2E" : "FT24123XYZ"} />
                </Field>
              ) : (
                <Field label="Receipt"><div className="h-10 flex items-center text-xs text-muted-foreground">A cash receipt number is issued automatically.</div></Field>
              )}
              {!portal ? (
                <Field label="Date received" hint={dateErr ?? undefined}>
                  <input data-testid="input-paid-on" type="date" max={nairobiToday()} className={cn(inputCls, "font-num bg-white border-slate-200")} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
                </Field>
              ) : <div />}
              {!portal && (
                <div className="col-span-2"><Field label="Notes"><input data-testid="input-notes" maxLength={300} className={cn(inputCls, "bg-white border-slate-200")} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional note..." /></Field></div>
              )}
            </div>
            {loan && (() => {
              const curPct = loan.totalPayable ? Math.min(100, (loan.amountPaid / loan.totalPayable) * 100) : 0;
              const nextPct = loan.totalPayable ? Math.min(100, ((loan.amountPaid + amt) / loan.totalPayable) * 100) : 0;
              return (
                <div className="rounded-2xl hero-vault text-white p-4 shadow-md">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <div>
                      <div className="text-slate-300 text-[11px] uppercase tracking-wider font-medium">Balance now</div>
                      <div className="font-num font-semibold text-base mt-0.5">{kes(loan.remainingBalance)}</div>
                    </div>
                    <div className="h-8 w-8 rounded-full bg-white/10 grid place-items-center text-sky-300 shrink-0"><ArrowRight className="h-4 w-4" /></div>
                    <div className="text-right">
                      <div className="text-slate-300 text-[11px] uppercase tracking-wider font-medium">{portal ? "Once confirmed" : "After payment"}</div>
                      <AnimatedNumber value={after} format={(n) => kes(n)} className="font-bold text-base text-emerald-300 mt-0.5 block" />
                    </div>
                  </div>
                  <div className="mt-3">
                    <div className="flex justify-between text-[11px] text-slate-300 font-num mb-1">
                      <span>Repayment progress</span>
                      <span className="text-emerald-300 font-semibold">{curPct.toFixed(0)}% → {nextPct.toFixed(0)}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden relative">
                      <div className="absolute inset-y-0 left-0 bg-emerald-400/90 rounded-full transition-all duration-300" style={{ width: `${nextPct}%` }} />
                      <div className="absolute inset-y-0 left-0 bg-sky-400 rounded-full" style={{ width: `${curPct}%` }} />
                    </div>
                  </div>
                </div>
              );
            })()}
            <Button data-testid="button-submit-payment" className="w-full h-12 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-semibold shadow-lg shadow-blue-600/25" disabled={!loan || !!amountErr || !!refErr || !!dateErr || pending} onClick={submit}>
              {pending ? "Sending..." : portal ? `Report payment · ${kes(amt)}` : `Post payment · ${kes(amt)}`}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </Shell>
  );
}
