import { useAuth } from "@/lib/auth";
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { Plus, Car, Search, Vault, ShieldCheck, Hourglass, Satellite, ChevronRight, LayoutGrid, Rows3, BookLock, Gauge, WifiOff, Unlock } from "lucide-react";
import { useListVehicles, type VehicleWithOwner } from "@workspace/api-client-react";
import { PageHeader, Panel, ErrorState, EmptyState, Bone, StatTile, SplitBar, Plate, StatusPill, inputCls } from "@/components/kit";
import { VehicleDialog } from "@/components/dialogs";
import { VehicleCard } from "@/components/rows";
import { Button } from "@/components/ui/button";
import { kes, CUSTODY_STATUS, TRACKER_STATUS } from "@/lib/format";
import { cn } from "@/lib/utils";

type F = "all" | "pending_verification" | "in_vault" | "under_lien" | "released";

const STAGES: { key: Exclude<F, "all">; label: string; hint: string; icon: typeof Vault; color: string; ring: string }[] = [
  { key: "pending_verification", label: "Pending check", hint: "Logbook not yet verified", icon: Hourglass, color: "from-amber-400 to-orange-500", ring: "ring-amber-400" },
  { key: "in_vault", label: "In the vault", hint: "Verified, no loan yet", icon: Vault, color: "from-emerald-500 to-teal-500", ring: "ring-emerald-500" },
  { key: "under_lien", label: "Under lien", hint: "Securing an open loan", icon: BookLock, color: "from-blue-600 to-indigo-600", ring: "ring-blue-500" },
  { key: "released", label: "Released", hint: "Handed back to owner", icon: Unlock, color: "from-slate-500 to-slate-700", ring: "ring-slate-400" },
];

export default function Vehicles() {
  const { can } = useAuth();
  const [custody, setCustody] = useState<F>("all");
  const [q, setQ] = useState("");
  const [view, setView] = useState<"cards" | "table">("cards");
  const { data: all, isLoading, isError, refetch } = useListVehicles();
  const [open, setOpen] = useState(false);
  const filtered = useMemo(
    () =>
      (all ?? [])
        .filter((v) => custody === "all" || v.logbookCustodyStatus === custody)
        .filter((v) => !q || `${v.registrationNumber} ${v.make} ${v.model} ${v.customerName} ${v.logbookNumber}`.toLowerCase().includes(q.toLowerCase())),
    [all, custody, q],
  );
  const list = all ?? [];
  const by = (s: string) => list.filter((v) => v.logbookCustodyStatus === s);
  const totalVal = list.reduce((a, v) => a + v.valuationAmount, 0);
  const held = by("in_vault").length + by("under_lien").length;
  const liened = by("under_lien").reduce((a, v) => a + v.valuationAmount, 0);
  const gpsLive = list.filter((v) => v.trackerStatus === "active").length;
  const offline = list.filter((v) => v.trackerStatus === "offline");
  const unvalued = list.filter((v) => !v.valuationConfirmed);
  const pending = by("pending_verification");
  const tasks: { v: VehicleWithOwner; text: string; icon: typeof Gauge; tone: string }[] = [
    ...unvalued.map((v) => ({ v, text: "Inspect and confirm value", icon: Gauge, tone: "text-amber-600 bg-amber-50" })),
    ...pending.filter((v) => v.valuationConfirmed).map((v) => ({ v, text: "Verify logbook and lodge", icon: Hourglass, tone: "text-amber-600 bg-amber-50" })),
    ...offline.map((v) => ({ v, text: "Tracker offline", icon: WifiOff, tone: "text-rose-600 bg-rose-50" })),
  ];

  return (
    <div>
      <PageHeader
        icon={<Vault />}
        eyebrow="Collateral & logbook vault"
        title="The vault"
        sub="Every pledged vehicle, where its logbook is, and whether we can see the car. Click a stage to filter."
        actions={can("borrowers.manage") && <Button data-testid="button-add-vehicle" onClick={() => setOpen(true)} className="shadow-md shadow-blue-600/25"><Plus className="h-4 w-4 mr-1.5" />Register vehicle</Button>}
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {STAGES.map((s, i) => {
            const items = by(s.key);
            const active = custody === s.key;
            return (
              <button
                key={s.key}
                data-testid={`stage-${s.key}`}
                onClick={() => setCustody(active ? "all" : s.key)}
                className={cn("group relative overflow-hidden rounded-2xl bg-white/80 backdrop-blur p-4 text-left ring-1 transition-all hover:-translate-y-0.5 hover:shadow-md", active ? `ring-2 ${s.ring} shadow-md` : "ring-slate-200")}
              >
                <div className="flex items-center justify-between">
                  <span className={cn("grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br text-white shadow-sm", s.color)}><s.icon className="h-4 w-4" /></span>
                  {i < STAGES.length - 1 && <ChevronRight className="hidden lg:block h-4 w-4 text-slate-300" />}
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="font-num text-2xl font-semibold text-ink">{items.length}</span>
                  <span className="text-xs text-slate-500 font-num">{kes(items.reduce((a, v) => a + v.valuationAmount, 0), true)}</span>
                </div>
                <div className="text-sm font-semibold text-ink">{s.label}</div>
                <div className="text-[11px] text-slate-500">{s.hint}</div>
              </button>
            );
          })}
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-6">
        <StatTile label="Collateral on file" value={kes(totalVal, true)} sub={`${list.length} vehicles · average ${kes(list.length ? totalVal / list.length : 0, true)}`} icon={<Car />} tone="info" />
        <StatTile label="Logbooks in our hands" value={`${held} / ${list.length}`} meter={list.length ? (held / list.length) * 100 : 0} sub={`${kes(liened, true)} securing open loans`} icon={<ShieldCheck />} tone="ok" delay={0.05} />
        <StatTile label="Waiting on staff" value={String(new Set(tasks.filter((t) => t.icon !== WifiOff).map((t) => t.v.id)).size)} sub={`${unvalued.length} to value · ${pending.length} logbook${pending.length === 1 ? "" : "s"} to verify`} icon={<Hourglass />} tone={tasks.length ? "warn" : "ok"} delay={0.1} />
        <StatTile label="Tracker coverage" value={`${gpsLive} live`} meter={list.length ? (gpsLive / list.length) * 100 : 0} sub={offline.length ? `${offline.length} offline: check today` : "No offline trackers"} icon={<Satellite />} tone={offline.length ? "bad" : "ok"} delay={0.15} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between mb-4">
            <div className="relative sm:w-80"><Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" /><input data-testid="input-search-vehicles" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Plate, make, owner, logbook no." className={`${inputCls} pl-9 bg-white`} /></div>
            <div className="flex items-center gap-2">
              {custody !== "all" && (
                <button onClick={() => setCustody("all")} className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 ring-1 ring-blue-600/20 hover:bg-blue-100" data-testid="button-clear-filter">
                  {STAGES.find((s) => s.key === custody)?.label} · clear
                </button>
              )}
              <div className="flex rounded-lg bg-white ring-1 ring-slate-200 p-0.5">
                {([["cards", LayoutGrid], ["table", Rows3]] as const).map(([k, I]) => (
                  <button key={k} aria-label={`${k} view`} data-testid={`view-${k}`} onClick={() => setView(k)} className={cn("rounded-md p-1.5", view === k ? "bg-primary text-white" : "text-slate-500 hover:text-ink")}><I className="h-4 w-4" /></button>
                ))}
              </div>
            </div>
          </div>
          {isError ? <Panel><ErrorState onRetry={() => refetch()} /></Panel> : isLoading ? (
            <div className="grid md:grid-cols-2 gap-4">{Array.from({ length: 4 }).map((_, i) => <Bone key={i} className="h-72" />)}</div>
          ) : filtered.length === 0 ? (
            <Panel><EmptyState icon={<Car className="h-6 w-6" />} title={q ? "No match" : "Nothing at this stage"} body={q ? "Try a plate, owner or logbook number." : "No vehicles are at this custody stage right now."} action={<Button variant="outline" onClick={() => { setCustody("all"); setQ(""); }}>Show all vehicles</Button>} /></Panel>
          ) : view === "cards" ? (
            <div className="grid gap-4 md:grid-cols-2">{filtered.map((v, i) => <VehicleCard key={v.id} v={v} i={i} owner={{ id: v.customerId, name: v.customerName }} />)}</div>
          ) : (
            <VaultTable vehicles={filtered} />
          )}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-24 self-start">
          <Panel title="Where the logbooks are">
            <div className="px-5 pb-5">
              <SplitBar
                stacked
                format={(n) => String(n)}
                parts={STAGES.map((s) => ({ label: s.label, value: by(s.key).length, color: `bg-gradient-to-r ${s.color}`, onClick: () => setCustody(s.key) }))}
              />
            </div>
          </Panel>
          <Panel title={<span className="flex items-center gap-2">Needs attention {tasks.length > 0 && <span className="rounded-full bg-amber-400 px-2 text-[11px] font-bold text-slate-900">{tasks.length}</span>}</span>}>
            {tasks.length === 0 ? (
              <div className="px-5 pb-5 text-sm text-muted-foreground flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-emerald-500" />Every vehicle is valued, verified and visible.</div>
            ) : (
              <ul className="px-3 pb-3">
                {tasks.map((t, i) => (
                  <motion.li key={`${t.v.id}-${t.text}`} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }}>
                    <Link href={`/customers/${t.v.customerId}`} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-slate-50">
                      <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", t.tone)}><t.icon className="h-4 w-4" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-ink truncate">{t.text}</span>
                        <span className="block text-[11px] text-slate-500 truncate">{t.v.registrationNumber} · {t.v.customerName}</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-slate-300" />
                    </Link>
                  </motion.li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Trackers">
            <div className="px-5 pb-5">
              <SplitBar
                stacked
                format={(n) => String(n)}
                parts={[
                  { label: "Live", value: gpsLive, color: "bg-emerald-500" },
                  { label: "Offline", value: offline.length, color: "bg-rose-500" },
                  { label: "None fitted", value: list.filter((v) => v.trackerStatus === "not_installed").length, color: "bg-slate-300" },
                ]}
              />
            </div>
          </Panel>
        </aside>
      </div>
      <VehicleDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}

function VaultTable({ vehicles }: { vehicles: VehicleWithOwner[] }) {
  return (
    <Panel className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50/80 text-[10.5px] uppercase tracking-[0.14em] text-slate-500">
            <tr>{["Vehicle", "Owner", "Logbook", "Value", "Custody", "Tracker", "Loan"].map((h) => <th key={h} className="px-4 py-3 text-left font-semibold whitespace-nowrap">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y">
            {vehicles.map((v) => (
              <tr key={v.id} className="hover:bg-blue-50/40" data-testid={`row-vehicle-${v.id}`}>
                <td className="px-4 py-3"><div className="flex items-center gap-2"><Plate reg={v.registrationNumber} /><span className="font-medium whitespace-nowrap">{v.year} {v.make} {v.model}</span></div></td>
                <td className="px-4 py-3"><Link href={`/customers/${v.customerId}`} className="hover:text-primary whitespace-nowrap">{v.customerName}</Link></td>
                <td className="px-4 py-3 font-num text-xs">{v.logbookNumber}</td>
                <td className="px-4 py-3 font-num whitespace-nowrap">{kes(v.valuationAmount)}{!v.valuationConfirmed && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">estimate</span>}</td>
                <td className="px-4 py-3"><StatusPill map={CUSTODY_STATUS} value={v.logbookCustodyStatus} /></td>
                <td className="px-4 py-3"><StatusPill map={TRACKER_STATUS} value={v.trackerStatus} /></td>
                <td className="px-4 py-3">{v.openLoanId ? <Link href={`/loans/${v.openLoanId}`} className="font-num text-xs font-semibold text-primary hover:underline">{v.openLoanNumber}</Link> : <span className="text-slate-400">–</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
