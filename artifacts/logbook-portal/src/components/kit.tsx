import { useEffect, useRef, useState, type ReactNode } from "react";
import { animate, motion } from "framer-motion";
import { AlertTriangle, RotateCw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/format";

/** Re-fetch every loaded query except the signed-in user. */
export function useRefreshAll() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "") !== "/api/auth/me" });
  };
}

export function AnimatedNumber({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  const [display, setDisplay] = useState(0);
  const prev = useRef(0);
  const fmtRef = useRef(format);
  fmtRef.current = format;
  useEffect(() => {
    const c = animate(prev.current, value, {
      duration: 1.1,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => setDisplay(v),
    });
    prev.current = value;
    return () => c.stop();
  }, [value]);
  return <span className={cn("font-num", className)}>{fmtRef.current(display)}</span>;
}

const toneCls: Record<Tone, string> = {
  ok: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  warn: "bg-amber-50 text-amber-700 ring-amber-600/25",
  bad: "bg-rose-50 text-rose-700 ring-rose-600/20",
  info: "bg-blue-50 text-blue-700 ring-blue-600/20",
  muted: "bg-slate-100 text-slate-600 ring-slate-300/60",
  brass: "bg-indigo-50 text-indigo-700 ring-indigo-600/20",
};
const dotCls: Record<Tone, string> = {
  ok: "bg-emerald-500", warn: "bg-amber-500", bad: "bg-rose-500", info: "bg-blue-500", muted: "bg-slate-400", brass: "bg-indigo-500",
};

export function Pill({ tone, children, pulse, testId }: { tone: Tone; children: ReactNode; pulse?: boolean; testId?: string }) {
  return (
    <span data-testid={testId} className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset whitespace-nowrap", toneCls[tone])}>
      <span className="relative flex h-1.5 w-1.5">
        {pulse && <span className={cn("absolute inline-flex h-full w-full animate-ping rounded-full opacity-60", dotCls[tone])} />}
        <span className={cn("relative inline-flex h-1.5 w-1.5 rounded-full", dotCls[tone])} />
      </span>
      {children}
    </span>
  );
}

export function StatusPill({ map, value, testId }: { map: Record<string, { label: string; tone: Tone }>; value: string; testId?: string }) {
  const m = map[value] ?? { label: value, tone: "muted" as Tone };
  return <Pill tone={m.tone} pulse={m.tone === "bad" || value === "pending_approval"} testId={testId}>{m.label}</Pill>;
}

export function PageHeader({ eyebrow, title, sub, actions, icon, children }: { eyebrow: string; title: ReactNode; sub?: ReactNode; actions?: ReactNode; icon?: ReactNode; children?: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className="page-hero relative overflow-hidden rounded-3xl border border-card-border mb-8 px-6 py-6 md:px-8 md:py-7"
    >
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-blue-400/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute right-40 -bottom-24 h-56 w-56 rounded-full bg-indigo-400/10 blur-3xl" />
      <div className="relative flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div className="flex items-start gap-4 min-w-0">
          {icon && (
            <div className="hidden sm:grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-600/25 [&>svg]:h-5 [&>svg]:w-5">
              {icon}
            </div>
          )}
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-[0.22em] text-brass font-semibold mb-1.5">{eyebrow}</div>
            <h1 className="font-display text-3xl md:text-[2.4rem] leading-[1.05] font-semibold tracking-tight text-ink">{title}</h1>
            {sub && <p className="text-slate-600 mt-2 max-w-2xl text-sm">{sub}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2 shrink-0">{actions}</div>}
      </div>
      {children && <div className="relative mt-6">{children}</div>}
    </motion.div>
  );
}

const tileTone = {
  info: { chip: "bg-blue-600 text-white shadow-blue-600/30", bar: "bg-blue-500", glow: "from-blue-500/10" },
  ok: { chip: "bg-emerald-600 text-white shadow-emerald-600/30", bar: "bg-emerald-500", glow: "from-emerald-500/10" },
  warn: { chip: "bg-amber-500 text-white shadow-amber-500/30", bar: "bg-amber-500", glow: "from-amber-500/10" },
  bad: { chip: "bg-rose-600 text-white shadow-rose-600/30", bar: "bg-rose-500", glow: "from-rose-500/10" },
  brass: { chip: "bg-indigo-600 text-white shadow-indigo-600/30", bar: "bg-indigo-500", glow: "from-indigo-500/10" },
  muted: { chip: "bg-slate-700 text-white shadow-slate-700/20", bar: "bg-slate-400", glow: "from-slate-500/10" },
} as const;

/** A headline number with an icon, a one-line explanation and an optional meter or sparkline. */
export function StatTile({
  label, value, sub, icon, tone = "info", meter, spark, testId, delay = 0, onClick, active,
}: {
  label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: keyof typeof tileTone;
  meter?: number; spark?: number[]; testId?: string; delay?: number; onClick?: () => void; active?: boolean;
}) {
  const t = tileTone[tone];
  const Comp = onClick ? motion.button : motion.div;
  return (
    <Comp
      data-testid={testId}
      onClick={onClick}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        "group relative overflow-hidden rounded-2xl border bg-card p-4 text-left shadow-sm transition-all",
        onClick && "hover:-translate-y-0.5 hover:shadow-md cursor-pointer",
        active ? "border-blue-500 ring-2 ring-blue-500/20" : "border-card-border",
      )}
    >
      <div aria-hidden className={cn("pointer-events-none absolute inset-0 bg-gradient-to-br to-transparent opacity-80", t.glow)} />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10.5px] uppercase tracking-[0.16em] font-semibold text-slate-500">{label}</div>
          <div className="mt-1.5 font-num text-2xl font-semibold text-ink truncate">{value}</div>
        </div>
        {icon && <div className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl shadow-md [&>svg]:h-4 [&>svg]:w-4", t.chip)}>{icon}</div>}
      </div>
      {spark && spark.length > 1 && <Sparkline values={spark} className={cn("relative mt-2 h-8 w-full", tone === "bad" ? "text-rose-500" : tone === "ok" ? "text-emerald-500" : tone === "warn" ? "text-amber-500" : "text-blue-500")} />}
      {meter !== undefined && (
        <div className="relative mt-3 h-1.5 w-full rounded-full bg-slate-200/70 overflow-hidden">
          <motion.div className={cn("h-full rounded-full origin-left", t.bar)} style={{ width: "100%" }} initial={{ scaleX: 0 }} animate={{ scaleX: Math.max(0, Math.min(100, meter)) / 100 }} transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }} />
        </div>
      )}
      {sub && <div className="relative mt-2 text-xs text-slate-500">{sub}</div>}
    </Comp>
  );
}

export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const w = 120, h = 32;
  const max = Math.max(...values, 1), min = Math.min(...values, 0);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 2 - ((v - min) / (max - min || 1)) * (h - 4)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const id = `spark-${Math.round(values.reduce((a, b) => a + b, 0)) % 100000}-${values.length}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity={0.25} />
          <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={`${line} L${w},${h} L0,${h} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

/** A horizontal stacked bar with a legend: how a total splits into parts. */
export function SplitBar({ parts, format, stacked }: { parts: { label: string; value: number; color: string; onClick?: () => void }[]; format?: (n: number) => string; stacked?: boolean }) {
  const total = parts.reduce((s, p) => s + p.value, 0) || 1;
  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200/70">
        {parts.map((p, i) => (
          <motion.div key={p.label} className={p.color} initial={{ width: 0 }} animate={{ width: `${(p.value / total) * 100}%` }} transition={{ duration: 0.9, delay: i * 0.05, ease: [0.16, 1, 0.3, 1] }} />
        ))}
      </div>
      <div className={cn("mt-3 grid gap-x-4 gap-y-2", stacked ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-4")}>
        {parts.map((p) => (
          <button key={p.label} type="button" onClick={p.onClick} disabled={!p.onClick} className="flex items-center gap-2 text-left text-xs disabled:cursor-default">
            <span className={cn("h-2.5 w-2.5 shrink-0 rounded-sm", p.color)} />
            <span className="text-slate-600 truncate">{p.label}</span>
            <span className="ml-auto font-num font-semibold text-slate-900">{format ? format(p.value) : p.value}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function Panel({ children, className, title, action, delay = 0, testId }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode; delay?: number; testId?: string }) {
  return (
    <motion.section
      data-testid={testId}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] }}
      className={cn("rounded-2xl border border-card-border bg-card shadow-sm", className)}
    >
      {title && (
        <header className="flex items-center justify-between gap-3 px-5 pt-5 pb-3">
          <h2 className="font-display text-lg font-medium">{title}</h2>
          {action}
        </header>
      )}
      {children}
    </motion.section>
  );
}

export function Bone({ className }: { className?: string }) {
  return <div className={cn("rounded-lg bg-muted relative overflow-hidden shine", className)} />;
}

export function LoadingBlock({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-3 p-5">
      {Array.from({ length: rows }).map((_, i) => <Bone key={i} className="h-12" />)}
    </div>
  );
}

export function ErrorState({ onRetry, message }: { onRetry?: () => void; message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-6">
      <div className="h-12 w-12 rounded-full bg-bad/10 grid place-items-center text-bad mb-4"><AlertTriangle className="h-5 w-5" /></div>
      <div className="font-display text-lg">The vault didn't answer</div>
      <p className="text-sm text-muted-foreground mt-1 max-w-sm">{message ?? "We couldn't load this data. Check your connection and try again."}</p>
      {onRetry && (
        <button data-testid="button-retry" onClick={onRetry} className="mt-4 inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm hover:bg-muted transition-colors">
          <RotateCw className="h-3.5 w-3.5" /> Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-6">
      <div className="h-14 w-14 rounded-2xl vault-grid border border-dashed border-brass/50 grid place-items-center text-brass mb-4">{icon}</div>
      <div className="font-display text-lg">{title}</div>
      <p className="text-sm text-muted-foreground mt-1 max-w-sm">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Plate({ reg, testId }: { reg: string; testId?: string }) {
  return <span data-testid={testId} className="plate">{reg}</span>;
}

export function Ring({ value, size = 120, stroke = 10, label, sub }: { value: number; size?: number; stroke?: number; label?: ReactNode; sub?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="currentColor" strokeOpacity={0.14} strokeWidth={stroke} fill="none" />
        <motion.circle
          cx={size / 2} cy={size / 2} r={r} stroke="hsl(var(--brass))" strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c - (v / 100) * c }}
          transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1] }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="font-num text-xl font-semibold">{label ?? `${v.toFixed(0)}%`}</div>
          {sub && <div className="text-[10px] uppercase tracking-widest opacity-60">{sub}</div>}
        </div>
      </div>
    </div>
  );
}

export function Bar({ value, tone = "brass" }: { value: number; tone?: "brass" | "petrol" | "bad" }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
      <motion.div
        className={cn("h-full rounded-full origin-left", tone === "brass" ? "bg-brass" : tone === "bad" ? "bg-bad" : "bg-petrol")}
        style={{ width: "100%" }}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: v / 100 }}
        transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
      />
    </div>
  );
}

export function CreditScore({ score }: { score: number }) {
  const grade = score >= 760 ? "A+" : score >= 680 ? "A" : score >= 600 ? "B" : "C";
  const badgeCls =
    score >= 760
      ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20"
      : score >= 680
        ? "bg-blue-50 text-blue-700 ring-blue-600/20"
        : score >= 600
          ? "bg-amber-50 text-amber-800 ring-amber-600/25"
          : "bg-rose-50 text-rose-700 ring-rose-600/20";
  const barCls =
    score >= 760
      ? "bg-emerald-500"
      : score >= 680
        ? "bg-blue-600"
        : score >= 600
          ? "bg-amber-500"
          : "bg-rose-500";
  const w = Math.max(0, Math.min(100, ((score - 300) / 550) * 100));
  return (
    <div className="flex items-center gap-2 min-w-[126px]">
      <span className={cn("inline-flex items-center justify-center rounded-md px-1.5 py-0.5 text-[10px] font-bold ring-1 ring-inset w-7 shrink-0", badgeCls)}>{grade}</span>
      <span className="font-num font-semibold text-sm text-slate-900 w-8">{score}</span>
      <div className="h-1.5 flex-1 rounded-full bg-slate-200/80 overflow-hidden">
        <div className={cn("h-full rounded-full", barCls)} style={{ width: `${w}%` }} />
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="text-[11px] uppercase tracking-[0.14em] font-semibold text-muted-foreground">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint && <div className="text-[11px] text-muted-foreground mt-1">{hint}</div>}
    </label>
  );
}

export const inputCls =
  "w-full h-10 rounded-lg border border-input bg-background/60 px-3 text-sm outline-none transition focus:border-brass focus:ring-2 focus:ring-brass/25";

export function NativeSelect({ value, onChange, children, testId, className }: { value: string; onChange: (v: string) => void; children: ReactNode; testId?: string; className?: string }) {
  return (
    <select data-testid={testId} value={value} onChange={(e) => onChange(e.target.value)} className={cn(inputCls, "pr-8 cursor-pointer", className)}>
      {children}
    </select>
  );
}

export function Chips<T extends string>({ options, value, onChange, testPrefix }: { options: { value: NoInfer<T>; label: string; count?: number }[]; value: T; onChange: (v: NoInfer<T>) => void; testPrefix: string }) {
  return (
    <div className="flex flex-wrap gap-1 rounded-full bg-muted/70 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          data-testid={`${testPrefix}-${o.value}`}
          onClick={() => onChange(o.value)}
          className={cn("relative rounded-full px-3 py-1 text-xs font-semibold transition-colors", value === o.value ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
        >
          {value === o.value && <motion.span layoutId={`chip-${testPrefix}`} className="absolute inset-0 rounded-full bg-primary" transition={{ type: "spring", stiffness: 400, damping: 32 }} />}
          <span className="relative">{o.label}{o.count !== undefined && <span className="ml-1 opacity-60 font-num">{o.count}</span>}</span>
        </button>
      ))}
    </div>
  );
}
