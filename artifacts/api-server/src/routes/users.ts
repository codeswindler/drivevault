import { Router, type IRouter } from "express";
import { asc, eq } from "drizzle-orm";
import { db, usersTable, settingsTable, type UserRecord } from "@workspace/db";
import { CreateUserBody, UpdateUserBody, ResetUserPasswordBody, UpdateSettingsBody } from "@workspace/api-zod";
import {
  actor,
  destroyUserSessions,
  hashPassword,
  passwordProblem,
  requirePermission,
  requireAuth,
} from "../lib/auth";
import { audit } from "../lib/audit";
import { badRequest, conflict, idParam, notFound, parse } from "../lib/http";
import { formatSettings, getSettings } from "../lib/settings";
import { normalizeEmail } from "../lib/validate";
import { GRANTABLE, PERMISSIONS, effectivePermissions, isPermission, permissionLabel, roleDefaults, type Permission } from "../lib/permissions";

const router: IRouter = Router();

export function formatUser(u: UserRecord) {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role as "admin" | "manager" | "officer" | "borrower",
    customerId: u.customerId ?? null,
    active: u.active,
    mustChangePassword: u.mustChangePassword,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
  };
}


router.get("/users", requirePermission("staff.manage"), async (_req, res) => {
  const rows = await db.select().from(usersTable).orderBy(asc(usersTable.role), asc(usersTable.fullName));
  res.json(rows.map(formatUser));
});

router.post("/users", requirePermission("staff.manage"), async (req, res) => {
  const me = actor(req);
  const body = parse(CreateUserBody, req.body);
  const email = normalizeEmail(body.email);
  const problem = passwordProblem(body.password);
  if (problem) throw badRequest(problem);
  const [existing] = await db.select().from(usersTable).where(eq(usersTable.email, email));
  if (existing) throw conflict("A login with this email already exists");
  const [created] = await db
    .insert(usersTable)
    .values({
      email,
      fullName: body.fullName.trim(),
      role: body.role,
      passwordHash: await hashPassword(body.password),
      mustChangePassword: true,
    })
    .returning();
  await audit(me, { action: "user_created", entityType: "user", entityId: created.id, summary: `Created ${body.role} login for ${created.fullName}` });
  res.status(201).json(formatUser(created));
});

router.patch("/users/:id", requirePermission("staff.manage"), async (req, res) => {
  const me = actor(req);
  const id = idParam(req);
  const body = parse(UpdateUserBody, req.body);
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, id));
  if (!user) throw notFound("User");
  if (user.role === "borrower" && body.role) throw badRequest("Borrower logins cannot be given a staff role");
  if (id === me.id && (body.active === false || (body.role && body.role !== "admin"))) {
    throw badRequest("You cannot disable or demote your own admin login");
  }
  if (user.role === "admin" && (body.active === false || (body.role && body.role !== "admin"))) {
    const admins = await db.select().from(usersTable).where(eq(usersTable.role, "admin"));
    if (admins.filter((a) => a.active && a.id !== id).length === 0) throw badRequest("At least one active admin is required");
  }
  const [updated] = await db
    .update(usersTable)
    .set({
      ...(body.fullName ? { fullName: body.fullName.trim() } : {}),
      ...(body.role ? { role: body.role } : {}),
      ...(body.active !== undefined ? { active: body.active } : {}),
    })
    .where(eq(usersTable.id, id))
    .returning();
  if (body.active === false) await destroyUserSessions(id);
  const changes = [
    body.role && body.role !== user.role ? `role ${user.role} → ${body.role}` : null,
    body.active === false && user.active ? "disabled" : null,
    body.active === true && !user.active ? "re-enabled" : null,
    body.fullName && body.fullName !== user.fullName ? "renamed" : null,
  ].filter(Boolean);
  await audit(me, { action: "user_updated", entityType: "user", entityId: id, summary: `Updated login for ${updated.fullName}${changes.length ? ` (${changes.join(", ")})` : ""}` });
  res.json(formatUser(updated));
});

router.post("/users/:id/reset-password", requirePermission("staff.manage"), async (req, res) => {
  const me = actor(req);
  const id = idParam(req);
  const body = parse(ResetUserPasswordBody, req.body);
  const problem = passwordProblem(body.password);
  if (problem) throw badRequest(problem);
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, id));
  if (!user) throw notFound("User");
  await db
    .update(usersTable)
    .set({ passwordHash: await hashPassword(body.password), mustChangePassword: true })
    .where(eq(usersTable.id, id));
  await destroyUserSessions(id);
  await audit(me, { action: "password_reset", entityType: "user", entityId: id, summary: `Reset password for ${user.fullName}` });
  res.json({ ok: true });
});

/* ------------------------------------------------------------ permissions */

async function permissionsOverview() {
  const defaults = roleDefaults((await getSettings()).rolePermissions);
  const users = await db.select().from(usersTable).orderBy(asc(usersTable.fullName));
  return {
    catalog: PERMISSIONS.map((p) => ({ key: p.key, group: p.group, label: p.label, description: p.description, ownerOnly: "ownerOnly" in p && p.ownerOnly === true })),
    roles: { admin: PERMISSIONS.map((p) => p.key), manager: defaults.manager, officer: defaults.officer },
    users: users
      .filter((u) => u.role !== "borrower")
      .map((u) => ({
        userId: u.id,
        role: u.role as "admin" | "manager" | "officer",
        permissions: effectivePermissions(u, defaults),
        added: u.role === "admin" ? [] : u.permissionGrants.filter(isPermission).filter((k) => !defaults[u.role as "manager" | "officer"].includes(k)),
        removed: u.role === "admin" ? [] : u.permissionRevokes.filter(isPermission).filter((k) => defaults[u.role as "manager" | "officer"].includes(k)),
      })),
  };
}

const cleanList = (list: unknown): Permission[] => {
  if (!Array.isArray(list) || list.some((k) => typeof k !== "string")) throw badRequest("permissions must be a list of permission names");
  const bad = list.filter((k) => !isPermission(k));
  if (bad.length) throw badRequest(`Unknown permission: ${bad.join(", ")}`);
  const ownerOnly = list.filter((k) => !(GRANTABLE as string[]).includes(k));
  if (ownerOnly.length) throw badRequest(`${ownerOnly.map(permissionLabel).join(", ")} stays with the owner and can't be given to others`);
  return GRANTABLE.filter((k) => list.includes(k));
};

router.get("/permissions", requirePermission("staff.manage"), async (_req, res) => {
  res.json(await permissionsOverview());
});

/** Change what everyone in a role can do by default. */
router.put("/permissions/roles/:role", requirePermission("staff.manage"), async (req, res) => {
  const me = actor(req);
  const role = String(req.params.role);
  if (role === "admin") throw badRequest("The owner always has every permission");
  if (role !== "manager" && role !== "officer") throw badRequest("Role must be manager or officer");
  const next = cleanList(req.body?.permissions);
  const s = await getSettings();
  const before = roleDefaults(s.rolePermissions)[role];
  await db.update(settingsTable).set({ rolePermissions: { ...roleDefaults(s.rolePermissions), [role]: next }, updatedAt: new Date() }).where(eq(settingsTable.id, 1));
  const added = next.filter((k) => !before.includes(k));
  const removed = before.filter((k) => !next.includes(k));
  const label = role === "manager" ? "credit managers" : "loan officers";
  if (added.length || removed.length) {
    await audit(me, {
      action: "role_permissions_changed",
      entityType: "settings",
      entityId: 1,
      summary: `Changed what ${label} can do${added.length ? `; allowed: ${added.map(permissionLabel).join(", ")}` : ""}${removed.length ? `; removed: ${removed.map(permissionLabel).join(", ")}` : ""}`,
      details: { role, added, removed },
    });
  }
  res.json(await permissionsOverview());
});

/** Give one person a different set from their role. Send null to go back to the role's defaults. */
router.put("/users/:id/permissions", requirePermission("staff.manage"), async (req, res) => {
  const me = actor(req);
  const id = idParam(req);
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, id));
  if (!user) throw notFound("User");
  if (user.role === "borrower") throw badRequest("Borrowers don't have staff permissions");
  if (user.role === "admin") throw badRequest("The owner always has every permission, so it can't be changed");
  const defaults = roleDefaults((await getSettings()).rolePermissions)[user.role as "manager" | "officer"];
  const before = effectivePermissions(user, roleDefaults((await getSettings()).rolePermissions));
  const raw = req.body?.permissions;
  const wanted = raw === null ? defaults : cleanList(raw);
  const grants = wanted.filter((k) => !defaults.includes(k));
  const revokes = defaults.filter((k) => !wanted.includes(k));
  const [updated] = await db.update(usersTable).set({ permissionGrants: grants, permissionRevokes: revokes }).where(eq(usersTable.id, id)).returning();
  const after = effectivePermissions(updated, roleDefaults((await getSettings()).rolePermissions));
  const added = after.filter((k) => !before.includes(k));
  const removed = before.filter((k) => !after.includes(k));
  if (added.length || removed.length) {
    await audit(me, {
      action: "user_permissions_changed",
      entityType: "user",
      entityId: id,
      summary: `Changed what ${user.fullName} can do${added.length ? `; allowed: ${added.map(permissionLabel).join(", ")}` : ""}${removed.length ? `; removed: ${removed.map(permissionLabel).join(", ")}` : ""}`,
      details: { added, removed },
    });
  }
  res.json(await permissionsOverview());
});

/* ------------------------------------------------------------ settings */

router.get("/settings", requireAuth, async (_req, res) => {
  res.json(formatSettings(await getSettings()));
});

router.patch("/settings", requirePermission("settings.manage"), async (req, res) => {
  const me = actor(req);
  const body = parse(UpdateSettingsBody, req.body);
  const current = await getSettings();
  const next = { ...current, ...body };
  if (next.minInterestRateMonthly > next.maxInterestRateMonthly) throw badRequest("Minimum rate cannot exceed maximum rate");
  if (next.defaultInterestRateMonthly < next.minInterestRateMonthly || next.defaultInterestRateMonthly > next.maxInterestRateMonthly) {
    throw badRequest("Default rate must sit between the minimum and maximum rates");
  }
  if (next.minPrincipal > next.maxPrincipal) throw badRequest("Minimum loan cannot exceed maximum loan");
  if (next.minTermMonths > next.maxTermMonths) throw badRequest("Minimum term cannot exceed maximum term");
  const [updated] = await db
    .update(settingsTable)
    .set({ ...body, updatedAt: new Date() })
    .where(eq(settingsTable.id, 1))
    .returning();
  const changed = Object.keys(body).filter((k) => (body as Record<string, unknown>)[k] !== (current as Record<string, unknown>)[k]);
  await audit(me, { action: "settings_updated", entityType: "settings", entityId: 1, summary: `Updated lending policy${changed.length ? `: ${changed.join(", ")}` : ""}`, details: body });
  res.json(formatSettings(updated));
});

export default router;
