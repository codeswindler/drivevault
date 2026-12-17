import { Router, type IRouter, type Request, type Response } from "express";
import { eq } from "drizzle-orm";
import { db, gatewayConfigTable } from "@workspace/db";
import { actor, requireBorrower, requirePermission, requireStaff } from "../lib/auth";
import { audit } from "../lib/audit";
import { trimTrailingSlashes } from "../lib/validate";
import { forgetTokens, accessToken } from "../lib/daraja";
import {
  assignReceipt,
  callbackUrls,
  credsOf,
  dismissReceipt,
  formatGateway,
  formatReceipt,
  formatStk,
  getGatewayConfig,
  handleC2BConfirmation,
  handleC2BValidation,
  handleStkCallback,
  listReceipts,
  payOptions,
  registerC2BUrls,
  startStk,
  stkForView,
  tokenMatches,
  unmatchedCount,
  urlProblem,
} from "../lib/gateway";
import { HttpError, badRequest, forbidden, idParam } from "../lib/http";
import { logger } from "../lib/logger";
import { encryptSecret } from "../lib/secrets";
import { rateLimit } from "../lib/rate-limit";

const router: IRouter = Router();

// At most a few M-Pesa prompts per person per 10 minutes: each one rings a phone.
// Only prompts actually sent count, so a refused amount does not use up the allowance.
const stkLimit = rateLimit({
  name: "stk",
  limit: Number(process.env["STK_RATE_LIMIT"] ?? 5),
  windowMs: 10 * 60_000,
  key: (req) => `user-${req.user?.id ?? req.ip}`,
  count: "success",
  message: "Too many M-Pesa prompts in a short time. Wait a few minutes before sending another.",
});

// Safaricom callbacks: generous, but caps a flood against a leaked callback URL.
const hookLimit = rateLimit({
  name: "hooks",
  limit: Number(process.env["HOOK_RATE_LIMIT"] ?? 600),
  windowMs: 60_000,
  message: "Too many requests",
});

/* ------------------------------------------------------------ owner: connection settings */

router.get("/gateway", requirePermission("settings.manage"), async (_req, res) => {
  res.json(formatGateway(await getGatewayConfig()));
});

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);

router.put("/gateway", requirePermission("settings.manage"), async (req, res) => {
  const me = actor(req);
  const b = (req.body ?? {}) as Record<string, unknown>;
  const cfg = await getGatewayConfig();
  const patch: Partial<typeof gatewayConfigTable.$inferInsert> = {};
  const changed: string[] = [];

  if (b.environment !== undefined) {
    if (!["demo", "sandbox", "production"].includes(String(b.environment))) throw badRequest("Mode must be demo, sandbox or production");
    patch.environment = String(b.environment);
  }
  if (b.shortcodeType !== undefined) {
    if (!["paybill", "till"].includes(String(b.shortcodeType))) throw badRequest("Choose paybill or till");
    patch.shortcodeType = String(b.shortcodeType);
  }
  for (const k of ["shortcode", "tillNumber"] as const) {
    if (b[k] !== undefined) {
      const v = str(b[k], 12) ?? "";
      if (v && !/^\d{5,8}$/.test(v)) throw badRequest(`${k === "shortcode" ? "Paybill / store number" : "Till number"} should be 5 to 8 digits`);
      patch[k] = v || null;
    }
  }
  if (b.publicBaseUrl !== undefined) {
    const v = trimTrailingSlashes(str(b.publicBaseUrl, 200) ?? "");
    if (v) {
      const p = urlProblem(`${v}/api/hooks/pay/x/stk`, (patch.environment ?? cfg.environment) === "production");
      if (p) throw badRequest(p);
    }
    patch.publicBaseUrl = v || null;
  }
  if (b.stkEnabled !== undefined) patch.stkEnabled = b.stkEnabled === true;
  // Secrets: a blank field keeps what is saved. They are never sent back.
  const secret = (k: "consumerKey" | "consumerSecret" | "passkey", col: "consumerKeyEnc" | "consumerSecretEnc" | "passkeyEnc", label: string) => {
    const v = str(b[k], 300);
    if (v) {
      if (v.length < 8 || /\s/.test(v)) throw badRequest(`${label} doesn't look right. Paste it again from the Daraja portal`);
      patch[col] = encryptSecret(v);
      if (k === "consumerKey") patch.consumerKeyHint = v.slice(-4);
      changed.push(`${label} replaced`);
    }
  };
  secret("consumerKey", "consumerKeyEnc", "Consumer key");
  secret("consumerSecret", "consumerSecretEnc", "Consumer secret");
  secret("passkey", "passkeyEnc", "Passkey");

  for (const k of ["environment", "shortcodeType", "shortcode", "tillNumber", "publicBaseUrl", "stkEnabled"] as const) {
    if (patch[k] !== undefined && patch[k] !== cfg[k]) changed.push(`${k} ${String(cfg[k] ?? "blank")} → ${String(patch[k] ?? "blank")}`);
  }
  // A different Safaricom account or address means the callbacks must be registered again.
  if (["environment", "shortcode", "tillNumber", "shortcodeType", "publicBaseUrl"].some((k) => patch[k as keyof typeof patch] !== undefined && patch[k as keyof typeof patch] !== cfg[k as keyof typeof cfg])) {
    patch.c2bRegisteredAt = null;
    patch.c2bRegisteredUrl = null;
    patch.c2bRegisterResult = null;
  }
  const [updated] = await db.update(gatewayConfigTable).set({ ...patch, updatedAt: new Date() }).where(eq(gatewayConfigTable.id, 1)).returning();
  forgetTokens();
  if (changed.length) {
    await audit(me, { action: "gateway_updated", entityType: "settings", entityId: 1, summary: `Updated M-Pesa connection: ${changed.join("; ")}` });
  }
  res.json(formatGateway(updated));
});

router.post("/gateway/test", requirePermission("settings.manage"), async (req, res) => {
  const me = actor(req);
  const cfg = await getGatewayConfig();
  let ok = true;
  let message: string;
  if (cfg.environment === "demo") message = "Demo mode: nothing is sent to Safaricom, prompts are simulated.";
  else {
    const creds = credsOf(cfg);
    if (!creds) {
      ok = false;
      message = "Enter the paybill/store number, consumer key, consumer secret and passkey first.";
    } else {
      try {
        forgetTokens();
        await accessToken(creds);
        message = `Connected to Safaricom ${cfg.environment === "production" ? "live" : "sandbox"}. The consumer key and secret work.`;
      } catch (e) {
        ok = false;
        message = e instanceof HttpError ? e.message : "Could not connect";
      }
    }
  }
  const [updated] = await db.update(gatewayConfigTable).set({ lastTestAt: new Date(), lastTestResult: `${ok ? "OK" : "Failed"}: ${message}` }).where(eq(gatewayConfigTable.id, 1)).returning();
  await audit(me, { action: "gateway_tested", entityType: "settings", entityId: 1, summary: `Tested M-Pesa connection: ${ok ? "OK" : "failed"}` });
  res.json({ ok, message, gateway: formatGateway(updated) });
});

router.post("/gateway/register-callbacks", requirePermission("settings.manage"), async (req, res) => {
  const me = actor(req);
  const cfg = await getGatewayConfig();
  if (!cfg.publicBaseUrl) throw badRequest("Enter the public address of this system first");
  const urls = callbackUrls(cfg);
  const problem = urlProblem(urls.confirmation, cfg.environment === "production");
  if (problem) throw badRequest(problem);
  let ok = true;
  let message: string;
  if (cfg.environment === "demo") message = "Demo mode: addresses saved, nothing sent to Safaricom.";
  else {
    const creds = credsOf(cfg);
    if (!creds) throw badRequest("Enter the paybill/store number, consumer key, consumer secret and passkey first");
    try {
      const r = await registerC2BUrls(creds, urls.confirmation, urls.validation);
      ok = !r.ResponseCode || r.ResponseCode === "0" || /success/i.test(r.ResponseDescription ?? "");
      message = r.ResponseDescription ?? "Registered";
    } catch (e) {
      ok = false;
      message = e instanceof HttpError ? e.message : "Could not register";
      // Safaricom refuses to register twice for the same shortcode; that still means the URLs are on file.
      if (/already registered/i.test(message)) ok = true;
    }
  }
  const [updated] = await db
    .update(gatewayConfigTable)
    .set({ c2bRegisterResult: `${ok ? "OK" : "Failed"}: ${message}`, ...(ok ? { c2bRegisteredAt: new Date(), c2bRegisteredUrl: urls.confirmation } : {}) })
    .where(eq(gatewayConfigTable.id, 1))
    .returning();
  await audit(me, { action: "gateway_callbacks_registered", entityType: "settings", entityId: 1, summary: `Registered paybill callback addresses with Safaricom: ${ok ? "OK" : "failed"} (${message})` });
  res.json({ ok, message, gateway: formatGateway(updated) });
});

/* ------------------------------------------------------------ borrower: pay by prompt */

router.get("/me/pay-options", requireBorrower, async (req, res) => {
  res.json(await payOptions(actor(req).customerId!));
});

router.post("/me/stk", requireBorrower, stkLimit, async (req, res) => {
  const me = actor(req);
  const loanId = Number(req.body?.loanId);
  const opts = await payOptions(me.customerId!);
  if (!opts.loans.some((l) => l.loanId === loanId)) throw badRequest("Choose one of your loans");
  const { request, loanNumber } = await startStk({ loanId, amount: Number(req.body?.amount), phone: String(req.body?.phone || opts.phone || ""), channel: "borrower", requestedBy: me });
  res.status(201).json(formatStk(request, loanNumber));
});

router.get("/me/stk/:id", requireBorrower, async (req, res) => {
  const v = await stkForView(idParam(req), actor(req).customerId!);
  const { checkoutRequestId: _hidden, ...rest } = v;
  res.json(rest);
});

/* ------------------------------------------------------------ staff: prompt from a loan, and money that needs a person */

router.post("/loans/:id/stk", requirePermission("payments.record"), stkLimit, async (req, res) => {
  const me = actor(req);
  const { request, loanNumber } = await startStk({ loanId: idParam(req), amount: Number(req.body?.amount), phone: String(req.body?.phone ?? ""), channel: "staff", requestedBy: me });
  res.status(201).json(formatStk(request, loanNumber));
});

router.get("/stk/:id", requireStaff, async (req, res) => {
  res.json(await stkForView(idParam(req)));
});

router.get("/gateway/receipts", requireStaff, async (req, res) => {
  res.json({ unmatchedCount: await unmatchedCount(), receipts: await listReceipts(req.query.status === "all" ? "all" : "unmatched") });
});

router.post("/gateway/receipts/:id/assign", requirePermission("payments.confirm"), async (req, res) => {
  const loanId = Number(req.body?.loanId);
  if (!Number.isInteger(loanId) || loanId < 1) throw badRequest("Choose the loan this money is for");
  res.json(formatReceipt(await assignReceipt(idParam(req), loanId, actor(req))));
});

router.post("/gateway/receipts/:id/dismiss", requirePermission("payments.confirm"), async (req, res) => {
  res.json(formatReceipt(await dismissReceipt(idParam(req), String(req.body?.note ?? ""), actor(req))));
});

/* ------------------------------------------------------------ Safaricom callbacks (no session; secret path) */

const hook = (fn: (body: any) => Promise<unknown>, reply: (r: any) => unknown) =>
  async (req: Request, res: Response) => {
    const cfg = await getGatewayConfig();
    if (!tokenMatches(cfg, String(req.params.token ?? ""))) throw forbidden("Unknown callback address");
    try {
      const r = await fn(req.body);
      res.json(reply(r));
    } catch (e) {
      // Log the category only; never the body (it holds phone numbers and names).
      logger.error({ path: req.path.replace(String(req.params.token), "…"), err: (e as Error).name }, "payment callback failed");
      res.status(500).json({ ResultCode: 1, ResultDesc: "Try again" });
    }
  };

router.post("/hooks/pay/:token/stk", hookLimit, hook(handleStkCallback, () => ({ ResultCode: 0, ResultDesc: "Accepted" })));
router.post("/hooks/pay/:token/validate", hookLimit, hook(handleC2BValidation, (r) => r));
router.post("/hooks/pay/:token/confirm", hookLimit, hook(handleC2BConfirmation, () => ({ ResultCode: 0, ResultDesc: "Confirmation received successfully" })));

export default router;

