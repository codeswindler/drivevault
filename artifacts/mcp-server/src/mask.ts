/**
 * Data minimisation for AI clients. Anything that identifies or contacts a borrower
 * beyond their name is masked before it leaves this process; documents, chassis and
 * logbook numbers are never returned at all.
 */

/** +254 733 501 229 -> +254 7** *** 229 (keeps the country code, first digit and last three). */
export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return "***";
  const cc = phone.trim().startsWith("+") ? `+${digits.slice(0, 3)} ` : "";
  const local = phone.trim().startsWith("+") ? digits.slice(3) : digits;
  return `${cc}${local[0]}** *** ${local.slice(-3)}`;
}

/** 29874115 -> ****4115 */
export function maskId(id: string | null | undefined): string | null {
  if (!id) return null;
  return id.length <= 4 ? "****" : `****${id.slice(-4)}`;
}

/** amina.hassan@coastlineimports.co.ke -> a***@coastlineimports.co.ke */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email || !email.includes("@")) return email ? "***" : null;
  const [user, domain] = email.split("@");
  return `${user![0]}***@${domain}`;
}

const PHONE_IN_TEXT = /(\+?254|0)[\s-]?7\d{2}[\s-]?\d{3}[\s-]?\d{3}/g;

/** Masks phone numbers that appear inside free text (e.g. audit summaries). */
export function maskText(text: string | null | undefined): string | null {
  if (!text) return text ?? null;
  return text.replace(PHONE_IN_TEXT, (m) => maskPhone(m) ?? "***");
}
