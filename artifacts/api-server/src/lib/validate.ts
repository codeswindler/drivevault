import { badRequest } from "./http";

/** Normalise a Kenyan mobile number to "+254 7XX XXX XXX". */
export function normalizePhone(raw: string): string {
  let d = raw.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  if (d.startsWith("0") && d.length === 10) d = `254${d.slice(1)}`;
  if (d.length === 9 && /^[17]/.test(d)) d = `254${d}`;
  if (!/^254[17]\d{8}$/.test(d)) throw badRequest("Phone must be a Kenyan mobile number, e.g. 0712 345 678");
  return `+254 ${d.slice(3, 6)} ${d.slice(6, 9)} ${d.slice(9)}`;
}

export function normalizeEmail(raw: string): string {
  const e = raw.trim().toLowerCase();
  if (!isEmail(e)) throw badRequest("Enter a valid email address");
  return e;
}

export function normalizeNationalId(raw: string): string {
  const id = raw.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z0-9]{5,12}$/.test(id)) throw badRequest("National ID should be 5 to 12 letters or digits");
  return id;
}

/** Kenyan plates: "KDG 412T", diplomatic/other formats allowed loosely. */
export function normalizePlate(raw: string): string {
  const p = raw.replace(/\s+/g, "").toUpperCase();
  const m = /^([A-Z]{3})(\d{3})([A-Z]?)$/.exec(p);
  if (m) return `${m[1]} ${m[2]}${m[3]}`;
  if (!/^[A-Z0-9]{4,10}$/.test(p)) throw badRequest("Registration number looks wrong, e.g. KDG 412T");
  return p;
}

export function cleanText(raw: string | undefined | null, max = 500): string | null {
  const t = (raw ?? "").trim();
  return t ? t.slice(0, max) : null;
}

/** Linear-time email shape check: one "@", no spaces, and a dot inside the domain. */
export function isEmail(value: string): boolean {
  if (/\s/.test(value)) return false;
  const at = value.indexOf("@");
  if (at < 1 || at !== value.lastIndexOf("@")) return false;
  const domain = value.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  return dot > 0 && dot < domain.length - 1;
}

/** Removes trailing slashes without a backtracking regular expression. */
export function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  return value.slice(0, end);
}
