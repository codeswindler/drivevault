import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Car, Check, FileCheck2, Loader2, ShieldCheck, Target, UserRound, KeyRound } from "lucide-react";
import { useRegister, useGetSignupInfo, getGetMeQueryKey } from "@workspace/api-client-react";
import { Field, inputCls } from "@/components/kit";
import { errMsg, forgetOtherQueries } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { estimate, kes } from "@/lib/format";

const STEPS = [
  { key: "you", label: "About you", icon: UserRound },
  { key: "vehicle", label: "Your vehicle", icon: Car },
  { key: "need", label: "What you need", icon: Target },
  { key: "login", label: "Your login", icon: KeyRound },
] as const;

const digits = (s: string) => Number(s.replace(/[^\d]/g, "")) || 0;
const withCommas = (s: string) => {
  const n = digits(s);
  return n ? n.toLocaleString("en-KE") : "";
};

export default function Signup() {
  const qc = useQueryClient();
  const info = useGetSignupInfo();
  const register = useRegister();
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({
    fullName: "", phone: "", email: "", nationalId: "", location: "", occupation: "", monthlyIncome: "", kraPin: "",
    registrationNumber: "", make: "", model: "", year: "", color: "", chassisNumber: "", logbookNumber: "", estimatedValue: "",
    principalAmount: "", termMonths: "12", purpose: "",
    password: "", confirm: "", acceptTerms: false,
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const setMoney = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: withCommas(e.target.value) }));

  const limits = info.data;
  const value = digits(f.estimatedValue);
  const amount = digits(f.principalAmount);
  const term = Number(f.termMonths) || 0;
  const rate = limits?.defaultInterestRateMonthly ?? 4;
  const maxByValue = limits ? Math.floor((value * limits.maxLtvPercent) / 100) : 0;
  const quote = useMemo(() => (amount > 0 && term > 0 ? estimate(amount, rate, term) : null), [amount, term, rate]);

  /** Returns the first problem on the current step, or null. */
  const problem = (i: number): string | null => {
    if (i === 0) {
      if (f.fullName.trim().split(/\s+/).length < 2) return "Enter your full name as it appears on your ID";
      if (digits(f.phone).toString().length < 9) return "Enter your mobile number, e.g. 0712 345 678";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return "Enter a valid email address";
      if (!/^[A-Za-z0-9]{5,12}$/.test(f.nationalId.replace(/\s/g, ""))) return "National ID should be 5 to 12 letters or digits";
      if (f.location.trim().length < 2) return "Enter where you live or work";
      if (f.kraPin.trim() && !/^[A-Za-z]\d{9}[A-Za-z]$/.test(f.kraPin.trim())) return "KRA PIN looks wrong, e.g. A012345678Z";
    }
    if (i === 1) {
      if (!f.registrationNumber.trim() || !f.make.trim() || !f.model.trim() || !f.color.trim()) return "Fill in the plate, make, model and colour";
      const y = Number(f.year);
      if (!y || y < 1980 || y > new Date().getFullYear() + 1) return "Check the year of manufacture";
      if (f.chassisNumber.replace(/\s/g, "").length < 5) return "Enter the chassis number from your logbook";
      if (f.logbookNumber.trim().length < 4) return "Enter the logbook number";
      if (value < 100_000) return "Enter roughly what the vehicle is worth today";
    }
    if (i === 2 && limits) {
      if (amount < limits.minPrincipal || amount > limits.maxPrincipal) return `Loans range from ${kes(limits.minPrincipal)} to ${kes(limits.maxPrincipal)}`;
      if (term < limits.minTermMonths || term > limits.maxTermMonths) return `Choose ${limits.minTermMonths} to ${limits.maxTermMonths} months`;
      if (amount > maxByValue) return `Against a vehicle worth ${kes(value)} we can lend up to ${kes(maxByValue)} (${limits.maxLtvPercent}% of its value)`;
    }
    if (i === 3) {
      if (f.password.length < 8 || !/\d/.test(f.password) || !/[A-Za-z]/.test(f.password)) return "Password needs at least 8 characters, with letters and numbers";
      if (f.password !== f.confirm) return "The two passwords do not match";
      if (!f.acceptTerms) return "Please agree before continuing";
    }
    return null;
  };

  const next = (e: FormEvent) => {
    e.preventDefault();
    const p = problem(step);
    setError(p);
    if (p) return;
    if (step < STEPS.length - 1) {
      setStep(step + 1);
      return;
    }
    register.mutate(
      {
        data: {
          fullName: f.fullName.trim(), email: f.email.trim(), phone: f.phone, nationalId: f.nationalId, location: f.location.trim(),
          occupation: f.occupation.trim() || undefined, monthlyIncome: f.monthlyIncome ? digits(f.monthlyIncome) : undefined, kraPin: f.kraPin.trim() || undefined,
          password: f.password, acceptTerms: f.acceptTerms,
          vehicle: {
            registrationNumber: f.registrationNumber, make: f.make, model: f.model, year: Number(f.year), color: f.color,
            chassisNumber: f.chassisNumber, logbookNumber: f.logbookNumber, estimatedValue: value,
          },
          need: { principalAmount: amount, termMonths: term, purpose: f.purpose.trim() || undefined },
        },
      },
      {
        onSuccess: (user) => {
          forgetOtherQueries(qc);
          qc.setQueryData(getGetMeQueryKey(), user);
          window.history.replaceState(null, "", import.meta.env.BASE_URL || "/");
        },
        onError: (err) => setError(errMsg(err)),
      },
    );
  };

  if (info.data && !info.data.enabled) {
    return (
      <Frame>
        <div className="space-y-3">
          <h2 className="font-display text-3xl text-ink">Online sign-up is paused</h2>
          <p className="text-sm text-muted-foreground">Visit {info.data.branchName} or call {info.data.supportPhone} and we will open your application at the branch.</p>
          <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-primary"><ArrowLeft className="h-4 w-4" /> Back to sign in</Link>
        </div>
      </Frame>
    );
  }

  return (
    <Frame>
      <form onSubmit={next} className="space-y-6" data-testid="form-signup" noValidate>
        <div>
          <div className="text-[11px] uppercase tracking-[0.22em] text-brass font-semibold mb-2">Apply online · step {step + 1} of {STEPS.length}</div>
          <h2 className="font-display text-3xl font-semibold text-ink">{["Tell us about you", "The vehicle you will pledge", "How much do you need?", "Create your login"][step]}</h2>
          <p className="text-sm text-muted-foreground mt-1">
            {[
              "Use the details on your national ID. We check them before any money moves.",
              "Copy these from your logbook. Keep driving the car; we hold only the logbook.",
              "This is a request. We confirm the amount after inspecting the vehicle.",
              "You will use this to upload documents, follow your application and pay.",
            ][step]}
          </p>
        </div>

        <Stepper step={step} onPick={(i) => i < step && setStep(i)} />

        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.2 }} className="grid gap-4 sm:grid-cols-2">
            {step === 0 && (
              <>
                <Wide><Field label="Full name"><input data-testid="input-full-name" autoComplete="name" value={f.fullName} onChange={set("fullName")} className={inputCls} autoFocus /></Field></Wide>
                <Field label="Mobile number"><input data-testid="input-phone" inputMode="tel" autoComplete="tel" placeholder="0712 345 678" value={f.phone} onChange={set("phone")} className={inputCls} /></Field>
                <Field label="Email"><input data-testid="input-email" type="email" autoComplete="email" value={f.email} onChange={set("email")} className={inputCls} /></Field>
                <Field label="National ID number"><input data-testid="input-national-id" value={f.nationalId} onChange={set("nationalId")} className={inputCls} /></Field>
                <Field label="Where you live or work"><input data-testid="input-location" placeholder="e.g. Kasarani, Nairobi" value={f.location} onChange={set("location")} className={inputCls} /></Field>
                <Field label="Occupation or business" hint="Optional"><input data-testid="input-occupation" value={f.occupation} onChange={set("occupation")} className={inputCls} /></Field>
                <Field label="Monthly income (KES)" hint="Optional, helps us size the loan"><input data-testid="input-income" inputMode="numeric" value={f.monthlyIncome} onChange={setMoney("monthlyIncome")} className={cn(inputCls, "font-num")} /></Field>
                <Field label="KRA PIN" hint="Optional"><input data-testid="input-kra" placeholder="A012345678Z" value={f.kraPin} onChange={set("kraPin")} className={cn(inputCls, "uppercase")} /></Field>
              </>
            )}
            {step === 1 && (
              <>
                <Field label="Number plate"><input data-testid="input-plate" placeholder="KDB 774Q" value={f.registrationNumber} onChange={set("registrationNumber")} className={cn(inputCls, "uppercase font-num")} autoFocus /></Field>
                <Field label="Year of manufacture"><input data-testid="input-year" inputMode="numeric" placeholder="2018" value={f.year} onChange={set("year")} className={cn(inputCls, "font-num")} /></Field>
                <Field label="Make"><input data-testid="input-make" placeholder="Toyota" value={f.make} onChange={set("make")} className={inputCls} /></Field>
                <Field label="Model"><input data-testid="input-model" placeholder="Fielder" value={f.model} onChange={set("model")} className={inputCls} /></Field>
                <Field label="Colour"><input data-testid="input-color" value={f.color} onChange={set("color")} className={inputCls} /></Field>
                <Field label="Estimated value today (KES)" hint="Your best guess. Our valuer confirms it."><input data-testid="input-value" inputMode="numeric" value={f.estimatedValue} onChange={setMoney("estimatedValue")} className={cn(inputCls, "font-num")} /></Field>
                <Field label="Chassis number"><input data-testid="input-chassis" value={f.chassisNumber} onChange={set("chassisNumber")} className={cn(inputCls, "uppercase font-num")} /></Field>
                <Field label="Logbook number"><input data-testid="input-logbook" value={f.logbookNumber} onChange={set("logbookNumber")} className={cn(inputCls, "uppercase font-num")} /></Field>
              </>
            )}
            {step === 2 && (
              <>
                <Field label="Amount (KES)" hint={limits ? `Up to ${kes(Math.min(maxByValue, limits.maxPrincipal))} against this vehicle` : undefined}>
                  <input data-testid="input-amount" inputMode="numeric" value={f.principalAmount} onChange={setMoney("principalAmount")} className={cn(inputCls, "font-num text-base")} autoFocus />
                </Field>
                <Field label="Repay over (months)">
                  <select data-testid="select-term" value={f.termMonths} onChange={set("termMonths")} className={cn(inputCls, "cursor-pointer")}>
                    {[3, 6, 9, 12, 18, 24, 36].filter((m) => !limits || (m >= limits.minTermMonths && m <= limits.maxTermMonths)).map((m) => <option key={m} value={m}>{m} months</option>)}
                  </select>
                </Field>
                <Wide><Field label="What is it for?" hint="Optional"><input data-testid="input-purpose" placeholder="e.g. Stock for my shop" value={f.purpose} onChange={set("purpose")} className={inputCls} /></Field></Wide>
                <Wide>
                  <div className="rounded-2xl hero-vault text-white p-5 grid grid-cols-3 gap-4">
                    <Quote label="Monthly installment" value={quote ? kes(quote.installment) : "–"} big />
                    <Quote label="Total to repay" value={quote ? kes(quote.total) : "–"} />
                    <Quote label={`Rate`} value={`${rate}% / month`} />
                    <div className="col-span-3">
                      <div className="flex justify-between text-[11px] text-white/60 mb-1"><span>Share of vehicle value</span><span className="font-num">{value ? Math.round((amount / value) * 100) : 0}% of {limits?.maxLtvPercent ?? 70}% max</span></div>
                      <div className="h-1.5 rounded-full bg-white/15 overflow-hidden">
                        <div className={cn("h-full rounded-full transition-all", amount > maxByValue ? "bg-rose-400" : "bg-emerald-400")} style={{ width: `${Math.min(100, value ? (amount / value) * 100 / ((limits?.maxLtvPercent ?? 70) / 100) : 0)}%` }} />
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-2">Indicative, reducing balance. The final offer follows inspection and approval.</p>
                </Wide>
              </>
            )}
            {step === 3 && (
              <>
                <Wide><Field label="Login email"><input value={f.email} disabled className={cn(inputCls, "opacity-70")} /></Field></Wide>
                <Field label="Password" hint="At least 8 characters, with letters and numbers"><input data-testid="input-password" type="password" autoComplete="new-password" value={f.password} onChange={set("password")} className={inputCls} autoFocus /></Field>
                <Field label="Confirm password"><input data-testid="input-confirm" type="password" autoComplete="new-password" value={f.confirm} onChange={set("confirm")} className={inputCls} /></Field>
                <Wide>
                  <label className="flex items-start gap-3 rounded-xl border border-border bg-white p-3 text-sm cursor-pointer">
                    <input data-testid="checkbox-terms" type="checkbox" checked={f.acceptTerms} onChange={(e) => setF((x) => ({ ...x, acceptTerms: e.target.checked }))} className="mt-0.5 h-4 w-4 accent-blue-600" />
                    <span className="text-slate-700">I confirm these details are true, and I agree that DriveVault may verify my ID, check the logbook with NTSA, and contact me about this application.</span>
                  </label>
                </Wide>
                <Wide>
                  <div className="rounded-xl bg-blue-50 ring-1 ring-blue-600/15 p-3 text-xs text-blue-900 flex gap-2">
                    <FileCheck2 className="h-4 w-4 shrink-0" />
                    Next you will upload a photo of both sides of your ID and your logbook. Keep them handy.
                  </div>
                </Wide>
              </>
            )}
          </motion.div>
        </AnimatePresence>

        {error && <div data-testid="text-signup-error" role="alert" className="rounded-lg bg-rose-50 text-rose-700 text-sm px-3 py-2 ring-1 ring-rose-200">{error}</div>}

        <div className="flex items-center justify-between gap-3">
          {step > 0 ? (
            <button type="button" onClick={() => { setError(null); setStep(step - 1); }} className="inline-flex items-center gap-2 h-11 rounded-lg px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100"><ArrowLeft className="h-4 w-4" /> Back</button>
          ) : (
            <Link href="/" className="text-sm text-muted-foreground hover:text-primary">Already have an account? <span className="font-semibold text-primary">Sign in</span></Link>
          )}
          <button data-testid="button-signup-next" type="submit" disabled={register.isPending || !limits} className="inline-flex items-center gap-2 h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-md shadow-blue-600/25 disabled:opacity-60">
            {register.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : step === STEPS.length - 1 ? <Check className="h-4 w-4" /> : null}
            {step === STEPS.length - 1 ? "Create account and apply" : "Continue"}
            {step < STEPS.length - 1 && <ArrowRight className="h-4 w-4" />}
          </button>
        </div>
      </form>
    </Frame>
  );
}

function Wide({ children }: { children: ReactNode }) {
  return <div className="sm:col-span-2">{children}</div>;
}

function Quote({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-[0.16em] text-white/55">{label}</div>
      <div className={cn("font-num font-semibold mt-1", big ? "text-xl text-emerald-300" : "text-sm")}>{value}</div>
    </div>
  );
}

function Stepper({ step, onPick }: { step: number; onPick: (i: number) => void }) {
  return (
    <ol className="grid grid-cols-4 gap-2">
      {STEPS.map((s, i) => (
        <li key={s.key}>
          <button type="button" onClick={() => onPick(i)} className="w-full text-left">
            <div className={cn("h-1.5 rounded-full transition-colors", i <= step ? "bg-primary" : "bg-slate-200")} />
            <div className={cn("mt-2 flex items-center gap-1.5 text-[11px] font-semibold", i === step ? "text-ink" : i < step ? "text-primary" : "text-slate-400")}>
              {i < step ? <Check className="h-3.5 w-3.5" /> : <s.icon className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{s.label}</span>
            </div>
          </button>
        </li>
      ))}
    </ol>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-[100dvh] grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="hidden lg:flex flex-col justify-between hero-vault text-parchment p-12">
        <div className="flex items-center gap-2.5">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 grid place-items-center text-white shadow-md shadow-blue-600/25"><ShieldCheck className="h-5 w-5" /></div>
          <div className="font-display text-xl font-bold">DriveVault</div>
        </div>
        <div>
          <h1 className="font-display text-4xl leading-tight font-semibold max-w-md">Borrow against your car. Keep driving it.</h1>
          <ul className="mt-8 space-y-4 text-sm text-parchment/80 max-w-sm">
            {[
              ["Apply in minutes", "Your details, your vehicle and the amount you need."],
              ["Upload from your phone", "A photo of your ID and logbook is enough to start."],
              ["We call you", "A loan officer books an inspection and confirms the offer."],
              ["Money and receipts in one place", "Pay by M-Pesa and see every shilling in your portal."],
            ].map(([t, b], i) => (
              <li key={t} className="flex gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 font-num text-xs text-blue-300">{i + 1}</span>
                <span><span className="block font-semibold text-white">{t}</span>{b}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="text-xs text-parchment/40">Your documents are stored privately and only our credit staff can open them.</div>
      </div>
      <div className="flex items-start lg:items-center justify-center p-6 sm:p-10">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-xl">{children}</motion.div>
      </div>
    </div>
  );
}
