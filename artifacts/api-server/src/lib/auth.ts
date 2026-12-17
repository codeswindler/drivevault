import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { and, eq, gt, lt } from "drizzle-orm";
import { db, sessionsTable, usersTable, type UserRecord } from "@workspace/db";
import { HttpError, forbidden } from "./http";
import { DEFAULT_ROLE_PERMISSIONS, effectivePermissions, permissionLabel, roleDefaults, type Permission, type RoleDefaults } from "./permissions";
import { getSettings } from "./settings";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export type Role = "admin" | "manager" | "officer" | "borrower";
export const STAFF_ROLES: Role[] = ["admin", "manager", "officer"];
export const APPROVER_ROLES: Role[] = ["admin", "manager"];

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: Role;
  customerId: number | null;
  mustChangePassword: boolean;
  permissions: Permission[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const SESSION_COOKIE = "dv_session";
const STAFF_SESSION_HOURS = 12;
const BORROWER_SESSION_HOURS = 2;

/* ------------------------------------------------------------ passwords */

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, keyHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Minimum standard for passwords people choose. */
export function passwordProblem(password: string): string | null {
  if (password.length < 8) return "Password must be at least 8 characters";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Password must contain letters and numbers";
  return null;
}

/* ------------------------------------------------------------ sessions */

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(user: UserRecord, req: Request, res: Response) {
  const token = randomBytes(32).toString("base64url");
  const hours = user.role === "borrower" ? BORROWER_SESSION_HOURS : STAFF_SESSION_HOURS;
  const expiresAt = new Date(Date.now() + hours * 3_600_000);
  await db.insert(sessionsTable).values({
    tokenHash: hashToken(token),
    userId: user.id,
    expiresAt,
    ip: req.ip ?? null,
    userAgent: req.get("user-agent")?.slice(0, 200) ?? null,
  });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    expires: expiresAt,
    path: "/",
  });
}

export async function destroySession(req: Request, res: Response) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) await db.delete(sessionsTable).where(eq(sessionsTable.tokenHash, hashToken(token)));
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

export async function destroyUserSessions(userId: number, exceptReq?: Request) {
  const keep = exceptReq?.cookies?.[SESSION_COOKIE];
  const sessions = await db.select().from(sessionsTable).where(eq(sessionsTable.userId, userId));
  for (const s of sessions) {
    if (keep && s.tokenHash === hashToken(keep)) continue;
    await db.delete(sessionsTable).where(eq(sessionsTable.id, s.id));
  }
}

export function toAuthUser(u: UserRecord, defaults: RoleDefaults = DEFAULT_ROLE_PERMISSIONS): AuthUser {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role as Role,
    customerId: u.customerId ?? null,
    mustChangePassword: u.mustChangePassword,
    permissions: effectivePermissions(u, defaults),
  };
}

/** The signed-in user with permissions worked out from the current role defaults. */
export async function authUserFor(u: UserRecord): Promise<AuthUser> {
  return toAuthUser(u, roleDefaults((await getSettings()).rolePermissions));
}

/** Reads the session cookie and attaches req.user when it is valid. */
export const loadSession: RequestHandler = async (req, _res, next) => {
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) return next();
    const now = new Date();
    const [row] = await db
      .select({ user: usersTable, session: sessionsTable })
      .from(sessionsTable)
      .innerJoin(usersTable, eq(sessionsTable.userId, usersTable.id))
      .where(and(eq(sessionsTable.tokenHash, hashToken(token)), gt(sessionsTable.expiresAt, now)));
    if (row && row.user.active) req.user = await authUserFor(row.user);
    next();
  } catch (err) {
    next(err);
  }
};

export async function purgeExpiredSessions() {
  await db.delete(sessionsTable).where(lt(sessionsTable.expiresAt, new Date()));
}

/* ------------------------------------------------------------ guards */

function currentUser(req: Request): AuthUser {
  if (!req.user) throw new HttpError(401, "Please sign in");
  return req.user;
}

/** Signed in, and not blocked by a pending password change. */
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const u = currentUser(req);
  if (u.mustChangePassword) throw new HttpError(403, "Please set a new password before continuing");
  next();
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    const u = currentUser(req);
    if (u.mustChangePassword) throw new HttpError(403, "Please set a new password before continuing");
    if (!roles.includes(u.role)) throw forbidden();
    next();
  };
}

export const requireStaff = requireRole(...STAFF_ROLES);
export const requireApprover = requireRole(...APPROVER_ROLES);
export const requireAdmin = requireRole("admin");
export const requireBorrower = requireRole("borrower");

/** True when this person may take this action. The owner may do everything. */
export function can(u: AuthUser, p: Permission): boolean {
  return u.role === "admin" || u.permissions.includes(p);
}

/** Throws a clear "not allowed" naming the permission. */
export function demand(u: AuthUser, p: Permission, what?: string) {
  if (!can(u, p)) throw forbidden(`${what ?? "You don't have permission for this"}. It needs "${permissionLabel(p)}", which the owner can grant on the Staff page.`);
}

/** Staff member with this permission. */
export function requirePermission(p: Permission): RequestHandler {
  return (req, _res, next) => {
    const u = currentUser(req);
    if (u.mustChangePassword) throw new HttpError(403, "Please set a new password before continuing");
    if (!STAFF_ROLES.includes(u.role)) throw forbidden();
    demand(u, p);
    next();
  };
}

export function actor(req: Request): AuthUser {
  return currentUser(req);
}

/* ------------------------------------------------------------ brute-force protection */

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60_000;
const failures = new Map<string, { count: number; windowEnd: number; lockedUntil: number }>();

/** Minutes left on a lock, or 0 when sign-in is allowed. */
export function loginLockedFor(key: string): number {
  const f = failures.get(key);
  if (!f || f.lockedUntil <= Date.now()) return 0;
  return Math.ceil((f.lockedUntil - Date.now()) / 60_000);
}

export function recordLoginFailure(key: string) {
  const now = Date.now();
  const f = failures.get(key);
  const count = (f && f.windowEnd > now ? f.count : 0) + 1;
  failures.set(key, {
    count,
    windowEnd: now + LOCK_MS,
    lockedUntil: count >= MAX_FAILURES ? now + LOCK_MS : 0,
  });
}

export function clearLoginFailures(key: string) {
  failures.delete(key);
}

/** Only for tests. */
export function resetLoginFailures() {
  failures.clear();
}
