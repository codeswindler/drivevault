import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { LoginBody, ChangePasswordBody } from "@workspace/api-zod";
import {
  actor,
  clearLoginFailures,
  createSession,
  destroySession,
  destroyUserSessions,
  hashPassword,
  loginLockedFor,
  passwordProblem,
  recordLoginFailure,
  toAuthUser,
  authUserFor,
  verifyPassword,
} from "../lib/auth";
import { audit } from "../lib/audit";
import { rateLimit } from "../lib/rate-limit";
import { HttpError, badRequest, parse } from "../lib/http";

const router: IRouter = Router();

// Per-address cap on FAILED sign-ins, on top of the per-account lockout below: slows
// password spraying across many emails from one address. Successful sign-ins do not
// count, so a busy branch behind one internet connection is never blocked.
const loginLimit = rateLimit({
  name: "login-ip-fail",
  limit: Number(process.env["LOGIN_FAILURE_LIMIT"] ?? 30),
  windowMs: 15 * 60_000,
  count: "failure",
  message: "Too many sign-in attempts from this connection. Try again in a few minutes.",
});

router.post("/auth/login", loginLimit, async (req, res) => {
  const body = parse(LoginBody, req.body);
  const email = body.email.trim().toLowerCase();
  const key = `${req.ip}|${email}`;
  const locked = await loginLockedFor(key);
  if (locked) throw new HttpError(429, `Too many failed attempts. Try again in ${locked} minute${locked === 1 ? "" : "s"}.`);

  const [user] = await db.select().from(usersTable).where(eq(usersTable.email, email));
  const ok = user ? await verifyPassword(body.password, user.passwordHash) : await verifyPassword(body.password, "scrypt$00$00");
  if (!user || !ok) {
    await recordLoginFailure(key);
    if (user) {
      // Repeated failures on a real account are a security signal worth keeping in the trail.
      await audit(toAuthUser(user), { action: "login_failed", entityType: "session", entityId: user.id, summary: `Failed sign-in for ${user.email} from ${req.ip ?? "unknown address"}` });
    }
    throw new HttpError(401, "Email or password is incorrect");
  }
  if (!user.active) throw new HttpError(403, "This account has been disabled. Contact your branch.");

  await clearLoginFailures(key);
  await createSession(user, req, res);
  await db.update(usersTable).set({ lastLoginAt: new Date() }).where(eq(usersTable.id, user.id));
  await audit(toAuthUser(user), { action: "login", entityType: "session", entityId: user.id, summary: `${user.fullName} signed in` });
  res.json(await authUserFor(user));
});

router.post("/auth/logout", async (req, res) => {
  await destroySession(req, res);
  res.json({ ok: true });
});

router.get("/auth/me", (req, res) => {
  if (!req.user) throw new HttpError(401, "Please sign in");
  res.json(req.user);
});

router.post("/auth/change-password", async (req, res) => {
  const me = actor(req);
  const body = parse(ChangePasswordBody, req.body);
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, me.id));
  if (!user || !(await verifyPassword(body.currentPassword, user.passwordHash))) {
    throw badRequest("Current password is incorrect");
  }
  const problem = passwordProblem(body.newPassword);
  if (problem) throw badRequest(problem);
  if (body.newPassword === body.currentPassword) throw badRequest("Choose a password different from the current one");
  await db
    .update(usersTable)
    .set({ passwordHash: await hashPassword(body.newPassword), mustChangePassword: false })
    .where(eq(usersTable.id, me.id));
  await destroyUserSessions(me.id, req);
  await audit(me, { action: "password_changed", entityType: "user", entityId: me.id, summary: `${me.fullName} changed their password` });
  res.json({ ok: true });
});

export default router;
