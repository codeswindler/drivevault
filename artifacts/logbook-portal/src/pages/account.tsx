import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { KeyRound, Loader2 } from "lucide-react";
import { KeyRound as KeyRoundIcon } from "lucide-react";
import { useChangePassword, getGetMeQueryKey } from "@workspace/api-client-react";
import { Field, PageHeader, Panel, inputCls } from "@/components/kit";
import { errMsg, useAuth } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";

/** Change password. Also shown on its own when the account must set a new password. */
export default function Account({ forced }: { forced?: boolean }) {
  const qc = useQueryClient();
  const { user, signOut } = useAuth();
  const { toast } = useToast();
  const change = useChangePassword();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (next !== confirm) return setError("The new passwords don't match.");
    if (next.length < 8 || !/[a-z]/i.test(next) || !/\d/.test(next)) return setError("Use at least 8 characters with letters and numbers.");
    change.mutate(
      { data: { currentPassword: current, newPassword: next } },
      {
        onSuccess: () => {
          setCurrent(""); setNext(""); setConfirm("");
          toast({ title: "Password changed", description: "Other devices have been signed out." });
          qc.invalidateQueries({ queryKey: getGetMeQueryKey() });
        },
        onError: (err) => setError(errMsg(err)),
      },
    );
  };

  const form = (
    <form onSubmit={submit} className="space-y-4 p-5" data-testid="form-change-password">
      <Field label={forced ? "Temporary password" : "Current password"}>
        <input data-testid="input-current-password" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} className={inputCls} />
      </Field>
      <Field label="New password" hint="At least 8 characters, with letters and numbers.">
        <input data-testid="input-new-password" type="password" autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} className={inputCls} />
      </Field>
      <Field label="Confirm new password">
        <input data-testid="input-confirm-password" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputCls} />
      </Field>
      {error && <div role="alert" data-testid="text-password-error" className="rounded-lg bg-rose-50 text-rose-700 text-sm px-3 py-2 ring-1 ring-rose-200">{error}</div>}
      <div className="flex gap-2">
        <button data-testid="button-change-password" type="submit" disabled={change.isPending} className="h-10 px-5 rounded-lg bg-primary text-primary-foreground font-semibold inline-flex items-center gap-2 disabled:opacity-60">
          {change.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Save new password
        </button>
        {forced && <button type="button" onClick={signOut} className="h-10 px-4 rounded-lg border text-sm">Sign out</button>}
      </div>
    </form>
  );

  if (forced) {
    return (
      <div className="min-h-[100dvh] grid place-items-center p-6 bg-[radial-gradient(ellipse_at_top,hsl(217_91%_95%),hsl(var(--background))_56%)]">
        <div className="w-full max-w-md">
          <div className="mb-5">
            <div className="text-[11px] uppercase tracking-[0.22em] text-brass font-semibold mb-2">One more step</div>
            <h1 className="font-display text-3xl font-medium text-ink">Set your own password</h1>
            <p className="text-sm text-muted-foreground mt-1">Hi {user?.fullName.split(" ")[0]}, you signed in with a temporary password. Choose a new one to continue.</p>
          </div>
          <Panel>{form}</Panel>
        </div>
      </div>
    );
  }
  return (
    <div className="max-w-xl">
      <PageHeader icon={<KeyRoundIcon />} eyebrow="Your account" title="Change password" sub={`Signed in as ${user?.email}. Changing your password signs out your other devices.`} />
      <Panel>{form}</Panel>
    </div>
  );
}
