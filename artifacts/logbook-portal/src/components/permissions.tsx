import { Fragment, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Lock, Minus, RotateCcw, ShieldCheck } from "lucide-react";
import {
  getGetMeQueryKey,
  getGetPermissionsQueryKey,
  useGetPermissions,
  useSetRolePermissions,
  useSetUserPermissions,
  type PermissionsOverview,
  type User,
} from "@workspace/api-client-react";
import { Panel, LoadingBlock, ErrorState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { errMsg, ROLE_LABEL } from "@/lib/auth";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Who can do what. Rows are actions, grouped. The first two columns are the
 * defaults for each role; the rest are the actual people, where a click adds
 * or removes one permission for that person only. The owner always has all.
 */
export function PermissionsMatrix({ staff }: { staff: User[] }) {
  const { data, isLoading, isError, refetch } = useGetPermissions();
  const qc = useQueryClient();
  const { toast } = useToast();
  const setRole = useSetRolePermissions();
  const setUser = useSetUserPermissions();
  const [busy, setBusy] = useState<string | null>(null);

  const apply = (fresh: PermissionsOverview, title: string, description: string) => {
    qc.setQueryData(getGetPermissionsQueryKey(), fresh);
    qc.invalidateQueries({ queryKey: getGetMeQueryKey() });
    toast({ title, description });
  };
  const fail = (e: unknown) => toast({ title: "Not changed", description: errMsg(e), variant: "destructive" });

  if (isError) return <Panel title="Who can do what"><ErrorState onRetry={() => refetch()} /></Panel>;
  if (isLoading || !data) return <Panel title="Who can do what"><LoadingBlock /></Panel>;

  const label = (k: string) => data.catalog.find((p) => p.key === k)?.label ?? k;
  const people = staff.filter((u) => u.active).map((u) => ({ u, p: data.users.find((x) => x.userId === u.id) })).filter((x) => x.p);
  const groups = [...new Set(data.catalog.map((p) => p.group))];

  const toggleRole = (role: "manager" | "officer", key: string) => {
    const has = data.roles[role].includes(key);
    const next = has ? data.roles[role].filter((k) => k !== key) : [...data.roles[role], key];
    setBusy(`${role}:${key}`);
    setRole.mutate({ role, data: { permissions: next } }, {
      onSuccess: (fresh) => apply(fresh, has ? "Removed from role" : "Added to role", `${ROLE_LABEL[role]}s ${has ? "can no longer" : "can now"}: ${label(key)}`),
      onError: fail,
      onSettled: () => setBusy(null),
    });
  };
  const toggleUser = (u: User, current: string[], key: string) => {
    const has = current.includes(key);
    const next = has ? current.filter((k) => k !== key) : [...current, key];
    setBusy(`${u.id}:${key}`);
    setUser.mutate({ id: u.id, data: { permissions: next } }, {
      onSuccess: (fresh) => apply(fresh, has ? "Permission removed" : "Permission given", `${u.fullName} ${has ? "can no longer" : "can now"}: ${label(key)}`),
      onError: fail,
      onSettled: () => setBusy(null),
    });
  };
  const resetUser = (u: User) =>
    setUser.mutate({ id: u.id, data: { permissions: null } }, {
      onSuccess: (fresh) => apply(fresh, "Back to role defaults", u.fullName),
      onError: fail,
    });

  const cell = "px-2 py-2 text-center";
  return (
    <Panel
      title={<span className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" />Who can do what</span>}
      testId="panel-permissions"
    >
      <p className="px-5 -mt-1 mb-3 text-xs text-muted-foreground max-w-3xl">
        Tick a box to allow an action. Role columns set the starting point for everyone in that role. A person's column changes only them, and anything that differs from their role is marked in amber.
        The owner always has every permission. Safety rules still apply on top: nobody approves a loan they captured or accepts a document they uploaded.
      </p>
      <div className="overflow-x-auto pb-2">
        <table className="w-full min-w-[760px] text-sm" data-testid="table-permissions">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-muted-foreground">
              <th className="text-left font-semibold px-5 py-2 w-[34%]">Action</th>
              <th className={cn(cell, "font-semibold")} colSpan={3}>Role defaults</th>
              <th className="w-3" />
              <th className={cn(cell, "font-semibold text-left")} colSpan={people.length}>People</th>
            </tr>
            <tr className="border-b align-bottom">
              <th />
              {(["admin", "manager", "officer"] as const).map((r) => (
                <th key={r} className={cn(cell, "text-xs font-semibold w-24")}>{ROLE_LABEL[r]}</th>
              ))}
              <th />
              {people.map(({ u, p }) => {
                const custom = p!.added.length + p!.removed.length;
                return (
                  <th key={u.id} className={cn(cell, "w-28 font-normal")} data-testid={`col-user-${u.id}`}>
                    <div className="flex flex-col items-center gap-1">
                      <span className="h-8 w-8 rounded-full bg-primary/10 text-primary grid place-items-center text-[11px] font-semibold">{initials(u.fullName)}</span>
                      <span className="text-xs font-semibold leading-tight">{u.fullName.split(" ")[0]}</span>
                      <span className="text-[10px] text-muted-foreground leading-tight">{ROLE_LABEL[u.role]}</span>
                      <span className="text-[10px] font-num text-muted-foreground">{p!.permissions.length}/{data.catalog.length}</span>
                      {custom > 0 && (
                        <button data-testid={`button-reset-perms-${u.id}`} onClick={() => resetUser(u)} className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200 hover:bg-amber-100" title="Go back to what their role allows">
                          <RotateCcw className="h-2.5 w-2.5" />{custom} custom
                        </button>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g}>
                <tr><td colSpan={5 + people.length} className="px-5 pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-primary">{g}</td></tr>
                {data.catalog.filter((p) => p.group === g).map((perm) => (
                  <tr key={perm.key} className="border-b border-slate-100 hover:bg-slate-50/60" data-testid={`row-perm-${perm.key}`}>
                    <td className="px-5 py-2">
                      <div className="font-medium">{perm.label}</div>
                      <div className="text-[11px] text-muted-foreground leading-snug">{perm.description}</div>
                    </td>
                    <td className={cell}><Box state="locked" /></td>
                    {(["manager", "officer"] as const).map((r) => (
                      <td key={r} className={cell}>
                        <Box
                          state={perm.ownerOnly ? "owner" : data.roles[r].includes(perm.key) ? "on" : "off"}
                          busy={busy === `${r}:${perm.key}`}
                          testId={`toggle-role-${r}-${perm.key}`}
                          onClick={perm.ownerOnly ? undefined : () => toggleRole(r, perm.key)}
                        />
                      </td>
                    ))}
                    <td />
                    {people.map(({ u, p }) => {
                      const on = p!.permissions.includes(perm.key);
                      const custom = p!.added.includes(perm.key) || p!.removed.includes(perm.key);
                      return (
                        <td key={u.id} className={cell}>
                          <Box
                            state={u.role === "admin" ? "locked" : perm.ownerOnly ? "owner" : on ? "on" : "off"}
                            custom={custom}
                            busy={busy === `${u.id}:${perm.key}`}
                            testId={`toggle-user-${u.id}-${perm.key}`}
                            onClick={u.role === "admin" || perm.ownerOnly ? undefined : () => toggleUser(u, p!.permissions, perm.key)}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-4 px-5 py-3 border-t text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><Box state="on" small />Allowed</span>
        <span className="inline-flex items-center gap-1.5"><Box state="off" small />Not allowed</span>
        <span className="inline-flex items-center gap-1.5"><Box state="on" custom small />Differs from their role</span>
        <span className="inline-flex items-center gap-1.5"><Box state="locked" small />Owner, always allowed</span>
        <span className="inline-flex items-center gap-1.5"><Box state="owner" small />Owner only</span>
        <span className="ml-auto">Every change is recorded in the audit trail.</span>
      </div>
    </Panel>
  );
}

function Box({ state, custom, busy, onClick, testId, small }: { state: "on" | "off" | "locked" | "owner"; custom?: boolean; busy?: boolean; onClick?: () => void; testId?: string; small?: boolean }) {
  const size = small ? "h-4 w-4" : "h-7 w-7";
  const icon = small ? "h-2.5 w-2.5" : "h-4 w-4";
  const cls = cn(
    "inline-grid place-items-center rounded-lg transition",
    size,
    state === "on" && "bg-emerald-500 text-white shadow-sm",
    state === "off" && "bg-white text-slate-300 ring-1 ring-inset ring-slate-200",
    state === "locked" && "bg-slate-800 text-white",
    state === "owner" && "bg-slate-100 text-slate-400",
    custom && "ring-2 ring-amber-400 ring-offset-1",
    onClick && "hover:scale-110 cursor-pointer",
    busy && "animate-pulse opacity-60",
  );
  const content = state === "on" ? <Check className={icon} strokeWidth={3} /> : state === "locked" || state === "owner" ? <Lock className={icon} /> : <Minus className={icon} />;
  if (!onClick) return <span className={cls} data-testid={testId} data-state={state} title={state === "owner" ? "Stays with the owner" : state === "locked" ? "The owner always has every permission" : undefined}>{content}</span>;
  return (
    <button type="button" className={cls} data-testid={testId} data-state={state} aria-pressed={state === "on"} disabled={busy} onClick={onClick}>
      {content}
    </button>
  );
}
