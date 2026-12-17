import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Download, History, Search } from "lucide-react";
import { Gavel, Wallet, ShieldAlert } from "lucide-react";
import { useListAuditEvents, getListAuditEventsQueryKey, type AuditEvent } from "@workspace/api-client-react";
import { StatTile, PageHeader, Panel, Chips, LoadingBlock, ErrorState, EmptyState, inputCls } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { kes, fmtDate, downloadCsv } from "@/lib/format";

type Kind = "all" | "loan" | "payment" | "customer" | "vehicle" | "user" | "session" | "settings";

const LINK: Record<string, (id: number) => string> = {
  loan: (id) => `/loans/${id}`,
  customer: (id) => `/customers/${id}`,
};

function target(e: AuditEvent) {
  if (e.entityId == null) return null;
  const f = LINK[e.entityType];
  return f ? f(e.entityId) : null;
}

export default function Audit() {
  const [kind, setKind] = useState<Kind>("all");
  const [q, setQ] = useState("");
  const params = { limit: 1000, ...(kind === "all" ? {} : { entityType: kind }) };
  const { data, isLoading, isError, refetch } = useListAuditEvents(params, { query: { queryKey: getListAuditEventsQueryKey(params) } });
  const events = data ?? [];
  const todayKey = new Date().toISOString().slice(0, 10);
  const today = events.filter((e) => e.createdAt.slice(0, 10) === todayKey);
  const count = (actions: string[]) => events.filter((e) => actions.includes(e.action)).length;
  const perDay = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.now() - (13 - i) * 86_400_000).toISOString().slice(0, 10);
    return events.filter((e) => e.createdAt.slice(0, 10) === d).length;
  });
  const rows = useMemo(() => (data ?? []).filter((e) => !q || `${e.summary} ${e.actorName} ${e.action}`.toLowerCase().includes(q.toLowerCase())), [data, q]);

  return (
    <div>
      <PageHeader
        icon={<History />}
        eyebrow="Controls"
        title="Audit trail"
        sub="Every approval, payment, reversal, custody move, sign-in and setting change, with who did it and when. Entries cannot be edited or deleted."
        actions={<Button variant="outline" disabled={!rows.length} onClick={() => downloadCsv(`audit-${new Date().toISOString().slice(0, 10)}.csv`, ["When", "Who", "Action", "Record", "Summary", "Amount"], rows.map((e) => [e.createdAt, e.actorName, e.action, `${e.entityType}${e.entityId != null ? ` #${e.entityId}` : ""}`, e.summary, e.amount]))}><Download className="h-4 w-4 mr-1.5" />Export (CSV)</Button>}
      />
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-6">
        <StatTile label="Events today" value={String(today.length)} sub={`${(data ?? []).length} in this view`} icon={<History />} tone="info" spark={perDay} />
        <StatTile label="Credit decisions" value={String(count(["loan_approved", "loan_declined", "loan_written_off"]))} sub="Approvals, declines and write-offs" icon={<Gavel />} tone="brass" delay={0.05} />
        <StatTile label="Money movements" value={String(count(["payment_posted", "payment_confirmed", "payment_rejected", "payment_reversed"]))} sub={`${count(["payment_reversed"])} reversal${count(["payment_reversed"]) === 1 ? "" : "s"}`} icon={<Wallet />} tone="ok" delay={0.1} />
        <StatTile label="Failed sign-ins" value={String(count(["login_failed"]))} sub={count(["login_failed"]) ? "Check for unknown addresses" : "None recorded"} icon={<ShieldAlert />} tone={count(["login_failed"]) ? "bad" : "ok"} delay={0.15} />
      </div>
      <Panel>
        <div className="flex flex-col xl:flex-row gap-3 xl:items-center justify-between p-4 border-b">
          <div className="relative md:w-80"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><input data-testid="input-search-audit" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names, loan numbers, actions" className={`${inputCls} pl-9`} /></div>
          <Chips testPrefix="filter-audit" value={kind} onChange={setKind} options={[{ value: "all", label: "All" }, { value: "loan", label: "Loans" }, { value: "payment", label: "Payments" }, { value: "customer", label: "Borrowers" }, { value: "vehicle", label: "Vault" }, { value: "user", label: "Staff" }, { value: "session", label: "Sign-ins" }, { value: "settings", label: "Policy" }]} />
        </div>
        {isError ? <ErrorState onRetry={() => refetch()} /> : isLoading ? <LoadingBlock rows={8} /> : rows.length === 0 ? (
          <EmptyState icon={<History className="h-6 w-6" />} title="Nothing recorded" body="No events match this filter." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[11px] uppercase tracking-[0.12em] text-muted-foreground bg-slate-50/80 border-b">
                <th className="px-5 py-3">When</th><th className="px-3 py-3">Who</th><th className="px-3 py-3">What happened</th><th className="px-5 py-3 text-right">Amount</th>
              </tr></thead>
              <tbody>
                {rows.map((e) => {
                  const href = target(e);
                  return (
                    <tr key={e.id} className="border-t align-top" data-testid={`row-audit-${e.id}`}>
                      <td className="px-5 py-2.5 font-num text-xs whitespace-nowrap">{fmtDate(e.createdAt, "d MMM yyyy, HH:mm")}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{e.actorName}</td>
                      <td className="px-3 py-2.5">{href ? <Link href={href} className="hover:text-primary hover:underline">{e.summary}</Link> : e.summary}<div className="text-[11px] text-muted-foreground font-num">{e.action}</div></td>
                      <td className="px-5 py-2.5 text-right font-num whitespace-nowrap">{e.amount != null ? kes(e.amount) : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
