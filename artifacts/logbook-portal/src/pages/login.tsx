import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Link } from "wouter";
import { ArrowRight, Lock, Loader2, ShieldCheck } from "lucide-react";
import { useLogin, getGetMeQueryKey } from "@workspace/api-client-react";
import { Field, inputCls } from "@/components/kit";
import { errMsg, forgetOtherQueries } from "@/lib/auth";

export default function Login() {
  const qc = useQueryClient();
  const login = useLogin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    login.mutate(
      { data: { email: email.trim(), password } },
      {
        onSuccess: (user) => {
          forgetOtherQueries(qc);
          qc.setQueryData(getGetMeQueryKey(), user);
        },
        onError: (err) => setError(errMsg(err)),
      },
    );
  };

  return (
    <div className="min-h-[100dvh] grid lg:grid-cols-2">
      <div className="hidden lg:flex flex-col justify-between hero-vault text-parchment p-12">
        <div className="flex items-center gap-2.5">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 grid place-items-center text-white shadow-md shadow-blue-600/25">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="font-display text-xl font-bold">DriveVault</div>
        </div>
        <div>
          <h1 className="font-display text-4xl leading-tight font-medium max-w-md">Logbook finance, kept to the shilling.</h1>
          <p className="text-parchment/60 mt-4 max-w-md text-sm leading-relaxed">
            Staff sign in to run the loan book. Borrowers sign in to see their balance, schedule and receipts, and to report M-Pesa payments.
          </p>
          <div className="mt-10 grid grid-cols-3 gap-3 max-w-md">
            {[["Same-week", "decisions"], ["Keep", "driving"], ["M-Pesa", "repayments"]].map(([a, b]) => (
              <div key={a} className="rounded-2xl bg-white/5 ring-1 ring-white/10 p-4">
                <div className="font-display text-lg text-white">{a}</div>
                <div className="text-xs text-parchment/50">{b}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="text-xs text-parchment/40">Sessions are encrypted and expire automatically. Five wrong passwords lock the account for 15 minutes.</div>
      </div>
      <div className="flex items-center justify-center p-6">
        <motion.form
          onSubmit={submit}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-sm space-y-5"
          data-testid="form-login"
        >
          <div>
            <div className="text-[11px] uppercase tracking-[0.22em] text-brass font-semibold mb-2">Sign in</div>
            <h2 className="font-display text-3xl font-medium text-ink">Welcome back</h2>
            <p className="text-sm text-muted-foreground mt-1">Use the email and password your branch gave you.</p>
          </div>
          <Field label="Email">
            <input data-testid="input-email" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Password">
            <input data-testid="input-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
          </Field>
          {error && <div data-testid="text-login-error" role="alert" className="rounded-lg bg-rose-50 text-rose-700 text-sm px-3 py-2 ring-1 ring-rose-200">{error}</div>}
          <button data-testid="button-login" type="submit" disabled={login.isPending} className="w-full h-11 rounded-lg bg-primary text-primary-foreground font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60">
            {login.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />} Sign in
          </button>
          <p className="text-xs text-muted-foreground">Forgot your password? Ask your branch to reset it.</p>
          <Link href="/signup" data-testid="link-signup" className="flex items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50 p-4 hover:border-blue-400 transition-colors">
            <span>
              <span className="block text-sm font-semibold text-ink">New borrower? Apply online</span>
              <span className="block text-xs text-slate-600">Borrow against your car's logbook. Takes about 5 minutes.</span>
            </span>
            <ArrowRight className="h-4 w-4 text-primary shrink-0" />
          </Link>
        </motion.form>
      </div>
    </div>
  );
}
