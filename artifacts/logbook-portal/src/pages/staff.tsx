import { useState } from "react";
import { UserCog, Plus, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { Link } from "wouter";
import { UserCog as UserCogIcon } from "lucide-react";
import { useListUsers, useCreateUser, useUpdateUser, useResetUserPassword, type User, type StaffRole } from "@workspace/api-client-react";
import { PageHeader, Panel, LoadingBlock, ErrorState, Field, NativeSelect, inputCls, useRefreshAll } from "@/components/kit";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { errMsg, useAuth, ROLE_LABEL } from "@/lib/auth";
import { ago, initials, isEmail } from "@/lib/format";
import { cn } from "@/lib/utils";

const ROLE_HELP: Record<StaffRole, string> = {
  admin: "Everything, including staff logins and lending policy.",
  manager: "Starts with the credit manager defaults. Change them for this person from the shield icon on their row.",
  officer: "Starts with the loan officer defaults. Change them for this person from the shield icon on their row.",
};

function passwordProblem(p: string): string | null {
  if (p.length < 8) return "At least 8 characters";
  if (!/[a-z]/i.test(p) || !/\d/.test(p)) return "Use letters and numbers";
  return null;
}

export default function Staff() {
  const { user: me } = useAuth();
  const { data, isLoading, isError, refetch } = useListUsers();
  const [adding, setAdding] = useState(false);
  const [resetFor, setResetFor] = useState<User | null>(null);
  const staff = (data ?? []).filter((u) => u.role !== "borrower");
  const borrowers = (data ?? []).filter((u) => u.role === "borrower");

  return (
    <div>
      <PageHeader icon={<UserCogIcon />} eyebrow="Administration" title="Staff & permissions" sub="Who can sign in, and exactly what each person may do. Disabling a login signs that person out everywhere at once." actions={<Button data-testid="button-add-user" onClick={() => setAdding(true)}><Plus className="h-4 w-4 mr-1.5" />Add staff member</Button>} />
      <Panel title="Staff">
        {isError ? <ErrorState onRetry={() => refetch()} /> : isLoading ? <LoadingBlock /> : (
          <div className="divide-y">
            {staff.map((u) => <UserRow key={u.id} u={u} self={u.id === me?.id} onReset={() => setResetFor(u)} />)}
          </div>
        )}
      </Panel>
      {borrowers.length > 0 && (
        <Panel title="Borrower portal logins" className="mt-5">
          <p className="px-5 -mt-1 mb-2 text-xs text-muted-foreground">Borrower logins are created from each borrower's page. You can disable one here.</p>
          <div className="divide-y">{borrowers.map((u) => <UserRow key={u.id} u={u} self={false} onReset={() => setResetFor(u)} />)}</div>
        </Panel>
      )}
      <AddUserDialog open={adding} onOpenChange={setAdding} />
      <ResetDialog user={resetFor} onClose={() => setResetFor(null)} />
    </div>
  );
}

function UserRow({ u, self, onReset }: { u: User; self: boolean; onReset: () => void }) {
  const update = useUpdateUser();
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const patch = (data: { role?: StaffRole; active?: boolean }, msg: string) =>
    update.mutate({ id: u.id, data }, {
      onSuccess: () => { refresh(); toast({ title: msg, description: u.fullName }); },
      onError: (e) => toast({ title: "Not changed", description: errMsg(e), variant: "destructive" }),
    });
  return (
    <div className={cn("flex flex-col md:flex-row md:items-center gap-3 px-5 py-3.5", !u.active && "opacity-60")} data-testid={`row-user-${u.id}`}>
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <div className="h-9 w-9 rounded-full bg-primary/10 text-primary grid place-items-center text-xs font-semibold shrink-0">{initials(u.fullName)}</div>
        <div className="min-w-0">
          <div className="font-semibold truncate">{u.fullName}{self && <span className="text-xs text-muted-foreground font-normal"> (you)</span>}</div>
          <div className="text-xs text-muted-foreground truncate">{u.email} · {u.lastLoginAt ? `last in ${ago(u.lastLoginAt)}` : "never signed in"}{u.mustChangePassword ? " · must set password" : ""}</div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {u.role === "borrower" ? <span className="text-xs text-muted-foreground w-40">Borrower</span> : (
          <NativeSelect testId={`select-role-${u.id}`} className="h-9 text-xs w-40" value={u.role} onChange={(v) => !self && patch({ role: v as StaffRole }, "Role changed")}>
            {(["admin", "manager", "officer"] as const).map((r) => <option key={r} value={r} disabled={self}>{ROLE_LABEL[r]}</option>)}
          </NativeSelect>
        )}
        {u.role !== "borrower" && (
          <Button asChild size="sm" variant="outline" className="h-9 w-9 p-0" title={`Permissions for ${u.fullName}`}>
            <Link href={`/staff/${u.id}/permissions`} data-testid={`link-permissions-${u.id}`} aria-label={`Permissions for ${u.fullName}`}>
              <ShieldCheck className="h-4 w-4" />
            </Link>
          </Button>
        )}
        <Button size="sm" variant="outline" data-testid={`button-reset-${u.id}`} onClick={onReset} disabled={self} title={self ? "Use Change password for your own account" : undefined}><KeyRound className="h-3.5 w-3.5 mr-1" />Reset</Button>
        <Button size="sm" variant={u.active ? "ghost" : "outline"} data-testid={`button-toggle-${u.id}`} disabled={self || update.isPending} onClick={() => patch({ active: !u.active }, u.active ? "Login disabled" : "Login enabled")} className={u.active ? "text-rose-600 hover:text-rose-700 hover:bg-rose-50" : ""}>
          {u.active ? "Disable" : "Enable"}
        </Button>
      </div>
    </div>
  );
}

function AddUserDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const create = useCreateUser();
  const refresh = useRefreshAll();
  const { toast } = useToast();
  const [f, setF] = useState({ fullName: "", email: "", role: "officer" as StaffRole, password: "" });
  const pErr = f.password ? passwordProblem(f.password) : null;
  const valid = f.fullName.trim().length >= 2 && isEmail(f.email.trim()) && !passwordProblem(f.password);
  const submit = () => create.mutate({ data: { ...f, fullName: f.fullName.trim(), email: f.email.trim() } }, {
    onSuccess: (u) => { refresh(); toast({ title: "Staff login created", description: `${u.fullName} must set their own password on first sign-in.` }); setF({ fullName: "", email: "", role: "officer", password: "" }); onOpenChange(false); },
    onError: (e) => toast({ title: "Could not add", description: errMsg(e), variant: "destructive" }),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle className="font-display text-xl">Add a staff member</DialogTitle><DialogDescription>They sign in with this temporary password and are made to choose their own.</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <Field label="Full name"><input data-testid="input-user-name" className={inputCls} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <Field label="Work email"><input data-testid="input-user-email" type="email" className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Role" hint={ROLE_HELP[f.role]}>
            <NativeSelect testId="select-user-role" value={f.role} onChange={(v) => setF({ ...f, role: v as StaffRole })}>
              <option value="officer">Loan officer</option><option value="manager">Credit manager</option><option value="admin">Owner / admin</option>
            </NativeSelect>
          </Field>
          <Field label="Temporary password" hint={pErr ?? "At least 8 characters with letters and numbers."}><input data-testid="input-user-password" className={cn(inputCls, "font-num")} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="off" /></Field>
        </div>
        <div className="flex justify-end gap-2 mt-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button data-testid="button-save-user" disabled={!valid || create.isPending} onClick={submit}>{create.isPending && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}Create login</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ResetDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const reset = useResetUserPassword();
  const { toast } = useToast();
  const [password, setPassword] = useState("");
  const err = password ? passwordProblem(password) : null;
  const submit = () => user && reset.mutate({ id: user.id, data: { password } }, {
    onSuccess: () => { toast({ title: "Password reset", description: `${user.fullName} is signed out and must choose a new password at next sign-in.` }); setPassword(""); onClose(); },
    onError: (e) => toast({ title: "Not reset", description: errMsg(e), variant: "destructive" }),
  });
  return (
    <Dialog open={!!user} onOpenChange={(o) => { if (!o) { setPassword(""); onClose(); } }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle className="font-display text-xl">Reset password for {user?.fullName}</DialogTitle><DialogDescription>Give them this temporary password. They will be signed out now and asked to choose a new one.</DialogDescription></DialogHeader>
        <Field label="Temporary password" hint={err ?? "At least 8 characters with letters and numbers."}><input data-testid="input-reset-password" className={cn(inputCls, "font-num")} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" /></Field>
        <div className="flex justify-end gap-2 mt-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button data-testid="button-confirm-reset" disabled={!password || !!err || reset.isPending} onClick={submit}><UserCog className="h-4 w-4 mr-1.5" />Reset password</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
