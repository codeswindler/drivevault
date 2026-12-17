import { Router, type IRouter } from "express";
import { and, eq, isNull, ne } from "drizzle-orm";
import { db, customersTable, loansTable, usersTable, vehiclesTable } from "@workspace/db";
import {
  ListCustomersQueryParams,
  CreateCustomerBody,
  UpdateCustomerBody,
  GrantPortalAccessBody,
} from "@workspace/api-zod";
import { actor, destroyUserSessions, hashPassword, passwordProblem, can, demand, requirePermission, requireStaff } from "../lib/auth";
import { audit } from "../lib/audit";
import { badRequest, conflict, forbidden, idParam, notFound, parse } from "../lib/http";
import { behaviourFor, progressFor, fmtLoanLive, formatCustomer, isOpen, loadBook } from "../lib/loan-service";
import { buildPortal } from "../lib/portal";
import { getSettings } from "../lib/settings";
import { normalizeEmail, normalizeNationalId, normalizePhone } from "../lib/validate";
import { formatUser } from "./users";
import { contactsTable, documentsTable } from "@workspace/db";
import { loadOnboarding, missingKycDocuments } from "../lib/onboarding";

const router: IRouter = Router();

async function assertUnique(fields: { email?: string; nationalId?: string }, exceptId?: number) {
  if (fields.email) {
    const [c] = await db
      .select({ id: customersTable.id, name: customersTable.fullName })
      .from(customersTable)
      .where(exceptId ? and(eq(customersTable.email, fields.email), ne(customersTable.id, exceptId)) : eq(customersTable.email, fields.email));
    if (c) throw conflict(`${c.name} already uses this email`);
  }
  if (fields.nationalId) {
    const [c] = await db
      .select({ id: customersTable.id, name: customersTable.fullName })
      .from(customersTable)
      .where(
        exceptId
          ? and(eq(customersTable.nationalId, fields.nationalId), ne(customersTable.id, exceptId))
          : eq(customersTable.nationalId, fields.nationalId),
      );
    if (c) throw conflict(`National ID already registered to ${c.name}`);
  }
}

router.get("/customers", requireStaff, async (req, res) => {
  const query = parse(ListCustomersQueryParams, req.query);
  const book = await loadBook();
  const { graceDays } = await getSettings();
  const logins = await db.select({ customerId: usersTable.customerId }).from(usersTable).where(eq(usersTable.role, "borrower"));
  const withLogin = new Set(logins.map((l) => l.customerId));
  const acceptedDocs = await db.select({ customerId: documentsTable.customerId, kind: documentsTable.kind }).from(documentsTable).where(eq(documentsTable.status, "accepted"));
  const acceptedBy = new Map<number, Set<string>>();
  for (const d of acceptedDocs) acceptedBy.set(d.customerId, (acceptedBy.get(d.customerId) ?? new Set()).add(d.kind));
  const pendingDocs = await db.select({ customerId: documentsTable.customerId }).from(documentsTable).where(eq(documentsTable.status, "pending"));
  const unread = await db
    .select({ customerId: contactsTable.customerId })
    .from(contactsTable)
    .where(and(eq(contactsTable.direction, "inbound"), isNull(contactsTable.readAt)));
  const tally = (rows: { customerId: number }[]) => rows.reduce((m, r) => m.set(r.customerId, (m.get(r.customerId) ?? 0) + 1), new Map<number, number>());
  const docsByCustomer = tally(pendingDocs);
  const unreadByCustomer = tally(unread);
  const search = query.search?.trim().toLowerCase();

  const rows = [...book.customers]
    .sort((a, b) => a.fullName.localeCompare(b.fullName))
    .filter((c) => {
      if (query.kycStatus && c.kycStatus !== query.kycStatus) return false;
      if (query.source && c.source !== query.source) return false;
      if (search) {
        const plates = book.vehicles.filter((v) => v.customerId === c.id).map((v) => v.registrationNumber).join(" ");
        const hay = `${c.fullName} ${c.email} ${c.phone} ${c.phone.replace(/\s/g, "")} ${c.nationalId} ${c.location} ${plates}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .map((c) => {
      const loans = book.loans.filter((l) => l.customerId === c.id);
      const vehicles = book.vehicles.filter((v) => v.customerId === c.id);
      const open = loans.filter((l) => isOpen(l.status));
      const first = vehicles[0];
      return {
        ...formatCustomer(c),
        activeLoansCount: open.length,
        totalBorrowed: loans.filter((l) => l.disbursedAt).reduce((s, l) => s + l.principalAmount, 0),
        totalOutstanding: open.reduce((s, l) => s + l.remainingBalance, 0),
        arrearsAmount: open.reduce((s, l) => s + l.arrearsAmount, 0),
        vehicleCount: vehicles.length,
        primaryVehicle: first ? `${first.year} ${first.make} ${first.model} (${first.registrationNumber})` : null,
        hasPortalLogin: withLogin.has(c.id),
        documentsToReview: docsByCustomer.get(c.id) ?? 0,
        unreadMessages: unreadByCustomer.get(c.id) ?? 0,
        repayment: behaviourFor(book, c.id, graceDays),
        application: progressFor(book, c.id, acceptedBy.get(c.id) ?? new Set()),
      };
    });
  res.json(rows);
});

/** KYC sign-off and credit scores are a manager's call, so an officer can't clear their own applicant. */
const canVerify = (me: Parameters<typeof can>[0]) => can(me, "kyc.verify");

router.post("/customers", requirePermission("borrowers.manage"), async (req, res) => {
  const me = actor(req);
  const body = parse(CreateCustomerBody, req.body);
  const email = normalizeEmail(body.email);
  const nationalId = normalizeNationalId(body.nationalId);
  if (!canVerify(me) && (body.kycStatus === "verified" || body.creditScore !== undefined)) {
    demand(me, "kyc.verify", "You can't verify KYC or set a credit score");
  }
  if (body.kycStatus === "verified") {
    throw badRequest("Save the borrower first, then upload and accept both sides of their national ID before verifying KYC");
  }
  await assertUnique({ email, nationalId });
  const [created] = await db
    .insert(customersTable)
    .values({
      fullName: body.fullName.trim(),
      email,
      phone: normalizePhone(body.phone),
      nationalId,
      location: body.location.trim(),
      kycStatus: body.kycStatus ?? "pending",
      creditScore: body.creditScore ?? 650,
    })
    .returning();
  await audit(me, { action: "customer_created", entityType: "customer", entityId: created.id, summary: `Onboarded borrower ${created.fullName}` });
  res.status(201).json(formatCustomer(created));
});

router.get("/customers/:id", requireStaff, async (req, res) => {
  const id = idParam(req);
  const [customer] = await db.select().from(customersTable).where(eq(customersTable.id, id));
  if (!customer) throw notFound("Borrower");
  const settings = await getSettings();
  const book = await loadBook({ customerId: id });
  const [login] = await db.select().from(usersTable).where(eq(usersTable.customerId, id));
  const onboarding = await loadOnboarding(id);
  res.json({
    documents: onboarding.documents,
    contacts: onboarding.contacts,
    missingDocuments: onboarding.missingDocuments,
    repayment: behaviourFor(book, id, settings.graceDays),
    application: progressFor(book, id, new Set(onboarding.documents.filter((d) => d.status === "accepted").map((d) => d.kind))),
    customer: formatCustomer(customer),
    vehicles: [...book.vehicles].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((v) => book.fmtVehicle(v)),
    loans: [...book.loans].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((l) => fmtLoanLive(book, l, settings.graceDays)),
    payments: [...book.payments].sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime()).map((p) => book.fmtPayment(p)),
    portalAccess: {
      hasLogin: !!login,
      email: login?.email ?? null,
      active: login?.active ?? false,
      lastLoginAt: login?.lastLoginAt ? login.lastLoginAt.toISOString() : null,
    },
  });
});

router.patch("/customers/:id", requireStaff, async (req, res) => {
  const me = actor(req);
  const id = idParam(req);
  const body = parse(UpdateCustomerBody, req.body);
  const [existing] = await db.select().from(customersTable).where(eq(customersTable.id, id));
  if (!existing) throw notFound("Borrower");

  const patch: Partial<typeof customersTable.$inferInsert> = {};
  if (body.fullName !== undefined) patch.fullName = body.fullName.trim();
  if (body.email !== undefined) patch.email = normalizeEmail(body.email);
  if (body.phone !== undefined) patch.phone = normalizePhone(body.phone);
  if (body.nationalId !== undefined) patch.nationalId = normalizeNationalId(body.nationalId);
  if (body.location !== undefined) patch.location = body.location.trim();
  if (body.kycStatus !== undefined) patch.kycStatus = body.kycStatus;
  if (body.creditScore !== undefined) patch.creditScore = body.creditScore;
  const detailFields = (["fullName", "email", "phone", "nationalId", "location"] as const).filter((k) => patch[k] !== undefined && patch[k] !== existing[k]);
  if (detailFields.length) demand(me, "borrowers.manage", "You can't edit borrower details");
  if (patch.kycStatus !== undefined && patch.kycStatus !== existing.kycStatus && !can(me, "kyc.verify")) demand(me, "borrowers.manage", "You can't change KYC");
  if (!canVerify(me)) {
    const kycChange = patch.kycStatus !== undefined && patch.kycStatus !== existing.kycStatus;
    if (kycChange && (patch.kycStatus === "verified" || existing.kycStatus === "flagged")) {
      demand(me, "kyc.verify", "You can't verify KYC or clear a flag");
    }
    if (patch.creditScore !== undefined && patch.creditScore !== existing.creditScore) {
      demand(me, "kyc.verify", "You can't change a credit score");
    }
  }
  if (patch.kycStatus === "verified" && existing.kycStatus !== "verified") {
    const missing = await missingKycDocuments(id);
    if (missing.length) throw badRequest(`Cannot verify KYC yet: accept the ${missing.join(" and ")} first`);
  }
  await assertUnique({ email: patch.email, nationalId: patch.nationalId }, id);

  const [updated] = await db.update(customersTable).set(patch).where(eq(customersTable.id, id)).returning();
  if (patch.kycStatus && patch.kycStatus !== existing.kycStatus) {
    await audit(me, { action: "kyc_changed", entityType: "customer", entityId: id, summary: `KYC for ${updated.fullName}: ${existing.kycStatus} → ${patch.kycStatus}` });
  }
  const other = Object.keys(patch).filter((k) => k !== "kycStatus" && (patch as Record<string, unknown>)[k] !== (existing as Record<string, unknown>)[k]);
  if (other.length) {
    await audit(me, { action: "customer_updated", entityType: "customer", entityId: id, summary: `Updated ${updated.fullName}: ${other.join(", ")}` });
  }
  res.json(formatCustomer(updated));
});

router.delete("/customers/:id", requirePermission("borrowers.delete"), async (req, res) => {
  const me = actor(req);
  const id = idParam(req);
  const [customer] = await db.select().from(customersTable).where(eq(customersTable.id, id));
  if (!customer) throw notFound("Borrower");
  const loans = await db.select({ id: loansTable.id }).from(loansTable).where(eq(loansTable.customerId, id));
  if (loans.length) {
    throw badRequest(`${customer.fullName} has loan history and cannot be deleted. Records are kept for audit.`);
  }
  await db.transaction(async (tx) => {
    await tx.delete(vehiclesTable).where(eq(vehiclesTable.customerId, id));
    await tx.delete(usersTable).where(eq(usersTable.customerId, id));
    await tx.delete(customersTable).where(eq(customersTable.id, id));
    await audit(me, { action: "customer_deleted", entityType: "customer", entityId: id, summary: `Deleted borrower ${customer.fullName}` }, tx);
  });
  res.json({ deleted: true, id });
});

router.get("/customers/:id/portal", requireStaff, async (req, res) => {
  res.json(await buildPortal(idParam(req)));
});

router.post("/customers/:id/portal-access", requirePermission("borrowers.manage"), async (req, res) => {
  const me = actor(req);
  const id = idParam(req);
  const body = parse(GrantPortalAccessBody, req.body);
  const problem = passwordProblem(body.password);
  if (problem) throw badRequest(problem);
  const [customer] = await db.select().from(customersTable).where(eq(customersTable.id, id));
  if (!customer) throw notFound("Borrower");
  if (customer.kycStatus === "flagged") throw badRequest("This borrower is flagged. Clear KYC before giving portal access.");
  const email = normalizeEmail(body.email ?? customer.email);
  const passwordHash = await hashPassword(body.password);

  const [existing] = await db.select().from(usersTable).where(eq(usersTable.customerId, id));
  const [emailOwner] = await db.select().from(usersTable).where(eq(usersTable.email, email));
  if (emailOwner && emailOwner.id !== existing?.id) throw conflict("Another login already uses this email");

  let user;
  if (existing) {
    [user] = await db
      .update(usersTable)
      .set({ email, passwordHash, mustChangePassword: true, active: true, fullName: customer.fullName })
      .where(eq(usersTable.id, existing.id))
      .returning();
    await destroyUserSessions(existing.id);
  } else {
    [user] = await db
      .insert(usersTable)
      .values({ email, fullName: customer.fullName, role: "borrower", customerId: id, passwordHash, mustChangePassword: true })
      .returning();
  }
  await audit(me, {
    action: existing ? "portal_access_reset" : "portal_access_granted",
    entityType: "customer",
    entityId: id,
    summary: `${existing ? "Reset" : "Created"} portal login for ${customer.fullName} (${email})`,
  });
  res.json(formatUser(user));
});

export default router;
