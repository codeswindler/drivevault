/** Thin client for Safaricom's Daraja API. */
import { HttpError } from "./http";

export type DarajaEnv = "sandbox" | "production";

export interface DarajaCreds {
  environment: DarajaEnv;
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
  /** BusinessShortCode: paybill number, or the store number for a till. */
  shortcode: string;
  shortcodeType: "paybill" | "till";
  /** PartyB for a till. */
  tillNumber?: string | null;
}

const HOST: Record<DarajaEnv, string> = {
  sandbox: "https://sandbox.safaricom.co.ke",
  production: "https://api.safaricom.co.ke",
};

const tokens = new Map<string, { token: string; expires: number }>();

/** Nairobi time as YYYYMMDDHHmmss, the format Daraja expects. */
export function darajaTimestamp(d = new Date()): string {
  const n = new Date(d.getTime() + 3 * 3600_000);
  return n.toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

export const stkPassword = (shortcode: string, passkey: string, ts: string) => Buffer.from(`${shortcode}${passkey}${ts}`).toString("base64");

async function call<T>(creds: DarajaCreds, path: string, init: RequestInit & { auth?: string }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${HOST[creds.environment]}${path}`, {
      ...init,
      headers: { "content-type": "application/json", authorization: init.auth ?? `Bearer ${await accessToken(creds)}` },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new HttpError(502, `Could not reach Safaricom (${(e as Error).name === "TimeoutError" ? "timed out" : "network error"}). Try again shortly.`);
  }
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { errorMessage: text.slice(0, 200) };
  }
  if (!res.ok) {
    const msg = String(data?.errorMessage ?? data?.ResponseDescription ?? data?.error_description ?? `HTTP ${res.status}`);
    // Same as M-Verify: a second registration for a shortcode is not a failure.
    if (path.includes("registerurl") && (data?.errorCode === "500.003.1001" || /already registered/i.test(msg))) {
      return { ResponseCode: "0", ResponseDescription: "Callback addresses were already registered for this shortcode", alreadyRegistered: true } as T;
    }
    if (path.startsWith("/oauth") && (res.status === 400 || res.status === 401)) {
      throw new HttpError(502, `Safaricom refused the consumer key and secret (${creds.environment === "production" ? "live" : "sandbox"}). Check they are copied from the right Daraja app, for the mode you chose.`);
    }
    if (/invalid access token/i.test(msg) && path.includes("registerurl")) {
      throw new HttpError(502, "Safaricom rejected the access token while registering. If the key and secret are right, check the Daraja app is approved for C2B Register URL in this mode and that the shortcode belongs to that app.");
    }
    throw new HttpError(502, `Safaricom said: ${msg}`);
  }
  return data as T;
}

export async function accessToken(creds: DarajaCreds): Promise<string> {
  const cacheKey = `${creds.environment}:${creds.consumerKey}`;
  const hit = tokens.get(cacheKey);
  if (hit && hit.expires > Date.now()) return hit.token;
  const basic = Buffer.from(`${creds.consumerKey}:${creds.consumerSecret}`).toString("base64");
  const data = await call<{ access_token: string; expires_in: string }>(creds, "/oauth/v1/generate?grant_type=client_credentials", { method: "GET", auth: `Basic ${basic}` });
  if (!data?.access_token) throw new HttpError(502, "Safaricom did not return an access token. Check the consumer key and secret.");
  tokens.set(cacheKey, { token: data.access_token, expires: Date.now() + (Number(data.expires_in) || 3599) * 1000 - 60_000 });
  return data.access_token;
}

export function forgetTokens() {
  tokens.clear();
}

export interface StkPushResult {
  MerchantRequestID: string;
  CheckoutRequestID: string;
  ResponseCode: string;
  ResponseDescription: string;
  CustomerMessage: string;
}

export async function stkPush(creds: DarajaCreds, p: { phone: string; amount: number; accountReference: string; description: string; callbackUrl: string }) {
  const ts = darajaTimestamp();
  const till = creds.shortcodeType === "till";
  const r = await call<StkPushResult>(creds, "/mpesa/stkpush/v1/processrequest", {
    method: "POST",
    body: JSON.stringify({
      BusinessShortCode: creds.shortcode,
      Password: stkPassword(creds.shortcode, creds.passkey, ts),
      Timestamp: ts,
      TransactionType: till ? "CustomerBuyGoodsOnline" : "CustomerPayBillOnline",
      Amount: p.amount,
      PartyA: p.phone,
      PartyB: till ? creds.tillNumber || creds.shortcode : creds.shortcode,
      PhoneNumber: p.phone,
      CallBackURL: p.callbackUrl,
      AccountReference: p.accountReference.slice(0, 12),
      TransactionDesc: p.description.slice(0, 13),
    }),
  });
  if (r.ResponseCode !== "0") throw new HttpError(502, `Safaricom did not send the prompt: ${r.ResponseDescription}`);
  return r;
}

export async function stkQuery(creds: DarajaCreds, checkoutRequestId: string) {
  const ts = darajaTimestamp();
  return call<{ ResultCode?: string; ResultDesc?: string; errorCode?: string; errorMessage?: string }>(creds, "/mpesa/stkpushquery/v1/query", {
    method: "POST",
    body: JSON.stringify({ BusinessShortCode: creds.shortcode, Password: stkPassword(creds.shortcode, creds.passkey, ts), Timestamp: ts, CheckoutRequestID: checkoutRequestId }),
  });
}

export async function registerC2BUrls(creds: DarajaCreds, confirmationUrl: string, validationUrl: string) {
  return call<{ ResponseCode?: string; ResponseDescription?: string; OriginatorCoversationID?: string }>(creds, "/mpesa/c2b/v2/registerurl", {
    method: "POST",
    body: JSON.stringify({
      ShortCode: creds.shortcodeType === "till" ? creds.tillNumber || creds.shortcode : creds.shortcode,
      // Completed: if our validation URL can't be reached, Safaricom still completes the payment.
      ResponseType: "Completed",
      ConfirmationURL: confirmationUrl,
      ValidationURL: validationUrl,
    }),
  });
}

/**
 * Safaricom rejects callback URLs that contain certain words. Paths here never
 * use them; this checks the address the owner types.
 */
export const BLOCKED_URL_WORDS = ["mpesa", "m-pesa", "safaricom", "exec", "exe", "cmd", "sql", "query"];
export function urlProblem(url: string, live: boolean): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "Enter a full address starting with https://";
  }
  if (live && u.protocol !== "https:") return "Safaricom only calls https addresses";
  if (!["https:", "http:"].includes(u.protocol)) return "Enter a full address starting with https://";
  if (["localhost", "127.0.0.1", "0.0.0.0", "::1"].includes(u.hostname) || u.hostname.endsWith(".local")) {
    return "Safaricom can't reach localhost. Use the public address of the server, or a tunnel such as Cloudflare Tunnel or ngrok while testing";
  }
  const lower = url.toLowerCase();
  const word = BLOCKED_URL_WORDS.find((w) => lower.includes(w));
  if (word) return `Safaricom rejects callback addresses containing "${word}". Use a different domain or path`;
  return null;
}
