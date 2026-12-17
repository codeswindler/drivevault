import { format, formatDistanceToNow } from "date-fns";

export function kes(n: number | null | undefined, compact = false): string {
  const v = Number(n ?? 0);
  if (compact && Math.abs(v) >= 1_000_000) return `KES ${(v / 1_000_000).toFixed(2)}M`;
  if (compact && Math.abs(v) >= 10_000) return `KES ${(v / 1_000).toFixed(1)}K`;
  return `KES ${Math.round(v).toLocaleString("en-KE")}`;
}

export function fmtDate(s: string | null | undefined, pattern = "d MMM yyyy"): string {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "—" : format(d, pattern);
}

export function ago(s: string | null | undefined): string {
  if (!s) return "";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "" : formatDistanceToNow(d, { addSuffix: true });
}

/** The API sends every ratio as a percent already (62.5 means 62.5%). */
export function asPct(v: number | null | undefined): number {
  return Number(v ?? 0);
}

export function pct(v: number | null | undefined, digits = 1): string {
  return `${asPct(v).toFixed(digits)}%`;
}

/** Monthly rates come from the API as percents (3.5 means 3.5% a month). */
export function rateFraction(r: number): number {
  return r / 100;
}

export function rateLabel(r: number): string {
  return `${(rateFraction(r) * 100).toFixed(2)}% / mo`;
}

/** Same arithmetic as the server's schedule (whole shillings, last installment absorbs rounding). */
export function estimate(principal: number, monthlyRatePct: number, term: number) {
  const r = rateFraction(monthlyRatePct);
  const P = Math.max(0, Math.round(principal));
  const n = Math.max(1, Math.round(term));
  const f = Math.pow(1 + r, n);
  const installment = r <= 0 ? Math.round(P / n) : Math.round((P * r * f) / (f - 1));
  let balance = P;
  let total = 0;
  for (let i = 1; i <= n; i++) {
    const interest = Math.round(balance * r);
    const principalPortion = i === n ? balance : Math.max(0, Math.min(balance, installment - interest));
    balance -= principalPortion;
    total += principalPortion + interest;
  }
  return { installment, total, interest: total - P };
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
}

export type Tone = "ok" | "warn" | "bad" | "info" | "muted" | "brass";

export const LOAN_STATUS: Record<string, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "ok" },
  pending_approval: { label: "Pending approval", tone: "brass" },
  overdue: { label: "Overdue", tone: "bad" },
  paid_off: { label: "Paid off", tone: "info" },
  declined: { label: "Declined", tone: "muted" },
  written_off: { label: "Written off", tone: "bad" },
};
export const KYC_STATUS: Record<string, { label: string; tone: Tone }> = {
  verified: { label: "KYC verified", tone: "ok" },
  pending: { label: "KYC pending", tone: "brass" },
  flagged: { label: "Flagged", tone: "bad" },
};
export const CUSTODY_STATUS: Record<string, { label: string; tone: Tone }> = {
  in_vault: { label: "In vault", tone: "ok" },
  pending_verification: { label: "Pending verification", tone: "brass" },
  released: { label: "Released", tone: "muted" },
  under_lien: { label: "Under lien", tone: "info" },
};
export const TRACKER_STATUS: Record<string, { label: string; tone: Tone }> = {
  active: { label: "GPS live", tone: "ok" },
  offline: { label: "GPS offline", tone: "bad" },
  not_installed: { label: "No tracker", tone: "muted" },
};
export const PAYMENT_STATUS: Record<string, { label: string; tone: Tone }> = {
  completed: { label: "Completed", tone: "ok" },
  pending: { label: "Pending", tone: "brass" },
  reversed: { label: "Reversed", tone: "bad" },
  rejected: { label: "Rejected", tone: "muted" },
};
export const INSTALLMENT_STATUS: Record<string, { label: string; tone: Tone }> = {
  paid: { label: "Paid", tone: "ok" },
  due_next: { label: "Due next", tone: "brass" },
  upcoming: { label: "Upcoming", tone: "muted" },
  overdue: { label: "Overdue", tone: "bad" },
};
export const METHOD_LABEL: Record<string, string> = {
  mpesa: "M-Pesa",
  bank_transfer: "Bank transfer",
  card: "Card",
  cash: "Cash",
};

/** Today's date in Nairobi (UTC+3) as YYYY-MM-DD, matching the server's calendar. */
export function nairobiToday(offsetDays = 0): string {
  const d = new Date(Date.now() + 3 * 3600_000 + offsetDays * 86400_000);
  return d.toISOString().slice(0, 10);
}

/** First day of the current Nairobi month as YYYY-MM-DD. */
export function monthStart(): string {
  return nairobiToday().slice(0, 8) + "01";
}

/** Download rows as a CSV file. */
export function downloadCsv(filename: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  const blob = new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Linear-time email shape check (matches the API's rule): one "@", no spaces, a dot in the domain. */
export function isEmail(value: string): boolean {
  if (/\s/.test(value)) return false;
  const at = value.indexOf("@");
  if (at < 1 || at !== value.lastIndexOf("@")) return false;
  const domain = value.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  return dot > 0 && dot < domain.length - 1;
}
