import { Fragment, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Lock, Minus, RotateCcw, ShieldCheck } from "lucide-react";
import {
  getGetMeQueryKey,
  getGetPermissionsQueryKey,
  useGetPermissions,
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
 * One person's permissions. Rows are actions, grouped, each with a switch that
 * changes only this person. Anything that differs from what their role starts
 * with is marked in amber. The owner always has everything.
 */
export function UserPermissions({ user: u }: { user: User }) {
  const { data, isLoading, isError, refetch } = useGetPermissions();
  const qc = useQueryClient();
  const { toast } = useToast();
  const setUser = useSetUserPermissions();
  const [busy, setBusy] = useState<string | null>(null);

  const apply = (fresh: PermissionsOverview, title: string, description: string) => {
    qc.setQueryData(getGetPermissionsQueryKey(), fresh);
    qc.invalidateQueries({ queryKey: getGetMeQueryKey() });
    toast({ title, description });
  };
  const fail = (e: unknown) => toast({ title: "Not changed", description: errMsg(e), variant: "destructive" });

  const title = <span className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" />What {u.fullName.split(" ")[0]} can do</span>;
  if (isError) return <Panel title={title}><ErrorState onRetry={() => refetch()} /></Panel>;
  if (isLoading || !data) return <Panel title={title}><LoadingBlock /></Panel>;

  const p = data.users.find((x) => x.userId === u.id);
  const owner = u.role === "admin";
  const label = (k: string) => data.catalog.find((c) => c.key === k)?.label ?? k;
  const groups = [...new Set(data.catalog.map((c) => c.group))];
  const current = p?.permissions ?? [];
  const custom = (p?.added.length ?? 0) + (p?.removed.length ?? 0);

  const toggle = (key: string) => {
    const has = current.includes(key);
    const next = has ? current.filter((k) => k !== key) : [...current, key];
    setBusy(key);
    setUser.mutate({ id: u.id, data: { permissions: next } }, {
      onSuccess: (fresh) => apply(fresh, has ? "Permission removed" : "Permission given", `${u.fullName} ${has ? "can no longer" : "can now"}: ${label(key)}`),
      onError: fail,
      onSettled: () => setBusy(null),
    });
  };
  const reset = () =>
    setUser.mutate({ id: u.id, data: { permissions: null } }, {
      onSuccess: (fresh) => apply(fresh, "Back to role defaults", u.fullName),
      onError: fail,
    });

  return (
    <Panel title={title} testId="panel-permissions">
      <div className="px-5 -mt-1 mb-3 flex flex-wrap items-start justify-between gap-3">
        <p className="text-xs text-muted-foreground max-w-2xl">
          {owner
            ? "The owner always has every permission."
            : <>Tick a box to allow an action for {u.fullName} only. Anything that differs from what a {ROLE_LABEL[u.role].toLowerCase()} starts with is marked in amber.</>}
          {" "}Safety rules still apply on top: nobody approves a loan they captured or accepts a document they uploaded.
        </p>
        <div className="flex items-center gap-2 text-xs">
          <span className="font-num text-muted-foreground" data-testid="text-perm-count">{current.length}/{data.catalog.length} allowed</span>
          {custom > 0 && (
            <Button size="sm" variant="outline" data-testid={`button-reset-perms-${u.id}`} onClick={reset} disabled={setUser.isPending} className="text-amber-700 border-amber-200 hover:bg-amber-50" title="Go back to what their role allows">
              <RotateCcw className="h-3.5 w-3.5 mr-1" />Reset {custom} custom
            </Button>
          )}
        </div>
      </div>
      <div className="pb-2" data-testid="table-permissions">
        {groups.map((g) => (
          <Fragment key={g}>
            <div className="px-5 pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-primary">{g}</div>
            {data.catalog.filter((c) => c.group === g).map((perm) => {
              const on = current.includes(perm.key);
              const differs = !!p && (p.added.includes(perm.key) || p.removed.includes(perm.key));
              const locked = owner || perm.ownerOnly;
              return (
                <div key={perm.key} className="flex items-center gap-4 px-5 py-2 border-b border-slate-100 hover:bg-slate-50/60" data-testid={`row-perm-${perm.key}`}>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-sm">{perm.label}</div>
                    <div className="text-[11px] text-muted-foreground leading-snug">{perm.description}</div>
                  </div>
                  <Box
                    state={owner ? "locked" : perm.ownerOnly ? "owner" : on ? "on" : "off"}
                    custom={differs}
                    busy={busy === perm.key}
                    testId={`toggle-user-${u.id}-${perm.key}`}
                    onClick={locked || !p ? undefined : () => toggle(perm.key)}
                  />
                </div>
              );
            })}
          </Fragment>
        ))}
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
