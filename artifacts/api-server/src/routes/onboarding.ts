import express, { Router, type IRouter } from "express";
import { and, count, eq } from "drizzle-orm";
import {
  db,
  contactsTable,
  customersTable,
  documentsTable,
  usersTable,
  vehiclesTable,
} from "@workspace/db";
import {
  RegisterBody,
  UploadCustomerDocumentBody,
  LogCustomerContactBody,
  ReviewDocumentBody,
  UploadMyDocumentBody,
  SendMyMessageBody,
} from "@workspace/api-zod";
import { actor, createSession, hashPassword, passwordProblem, requireBorrower, requirePermission, requireStaff, can, toAuthUser, type AuthUser } from "../lib/auth";
import { audit } from "../lib/audit";
import { HttpError, badRequest, conflict, forbidden, idParam, notFound, parse } from "../lib/http";
import { cleanText, normalizeEmail, normalizeNationalId, normalizePhone, normalizePlate } from "../lib/validate";
import { getSettings } from "../lib/settings";
import { createApplication } from "../lib/loan-actions";
import {
  DOCUMENT_LABEL,
  MAX_DOCUMENTS_PER_BORROWER,
  decodeUpload,
  documentMeta,
  formatContact,
  formatDocument,
  loadThread,
  markMessagesRead,
  userNames,
  type DocumentKind,
} from "../lib/onboarding";

const router: IRouter = Router();
/** Uploads arrive as base64 JSON, so these routes accept a bigger body than the 100 KB default. */
const bigJson = express.json({ limit: "8mb" });

/* --------------------------------------------------------- public sign-up */

const signupsByIp = new Map<string, number[]>();
const SIGNUP_WINDOW_MS = 60 * 60 * 1000;
const SIGNUPS_PER_WINDOW = 5;

function signupRateLimit(ip: string) {
  const now = Date.now();
  const recent = (signupsByIp.get(ip) ?? []).filter((t) => now - t < SIGNUP_WINDOW_MS);
  if (recent.length >= SIGNUPS_PER_WINDOW) throw new HttpError(429, "Too many sign-ups from this connection. Try again in an hour or call the branch.");
  recent.push(now);
  signupsByIp.set(ip, recent);
}

export function resetSignupLimits() {
  signupsByIp.clear();
}

router.get("/auth/signup-info", async (_req, res) => {
  const s = await getSettings();
  res.json({
    enabled: s.selfSignupEnabled,
    minPrincipal: s.minPrincipal,
    maxPrincipal: s.maxPrincipal,
    minTermMonths: s.minTermMonths,
    maxTermMonths: s.maxTermMonths,
    defaultInterestRateMonthly: s.defaultInterestRateMonthly,
    maxLtvPercent: s.maxLtvPercent,
    branchName: s.branchName,
    supportPhone: s.supportPhone,
  });
});

router.post("/auth/register", async (req, res) => {
  const s = await getSettings();
  if (!s.selfSignupEnabled) throw forbidden("Online sign-up is closed. Visit or call the branch to apply.");
  if (req.user) throw badRequest("You are already signed in. Sign out first to create a new account.");
  const body = parse(RegisterBody, req.body);
  if (!body.acceptTerms) throw badRequest("Please agree to the terms and to DriveVault checking your details");
  const problem = passwordProblem(body.password);
  if (problem) throw badRequest(problem);

  const fullName = body.fullName.trim().replace(/\s+/g, " ");
  if (fullName.length < 3 || !fullName.includes(" ")) throw badRequest("Enter your full name as it appears on your ID");
  const email = normalizeEmail(body.email);
  const phone = normalizePhone(body.phone);
  const nationalId = normalizeNationalId(body.nationalId);
  const location = body.location.trim();
  if (location.length < 2) throw badRequest("Enter where you live or work");
  const kraPin = body.kraPin?.trim() ? body.kraPin.trim().toUpperCase() : null;
  if (kraPin && !/^[A-Z]\d{9}[A-Z]$/.test(kraPin)) throw badRequest("KRA PIN looks wrong, e.g. A012345678Z");

  const v = body.vehicle;
  const thisYear = new Date().getFullYear();
  if (v.year < 1980 || v.year > thisYear + 1) throw badRequest("Check the vehicle's year of manufacture");
  const registrationNumber = normalizePlate(v.registrationNumber);
  const chassisNumber = v.chassisNumber.replace(/\s/g, "").toUpperCase();
  const logbookNumber = v.logbookNumber.trim().toUpperCase();
  if (chassisNumber.length < 5) throw badRequest("Enter the chassis number from your logbook");
  if (logbookNumber.length < 4) throw badRequest("Enter the logbook number");
  if (!v.make.trim() || !v.model.trim() || !v.color.trim()) throw badRequest("Enter the vehicle's make, model and colour");

  // Throttle only well-formed attempts, so a typo doesn't lock someone out.
  signupRateLimit(req.ip ?? "unknown");

  // Friendly duplicates: an existing borrower should sign in or ask the branch, not get a second account.
  const [byEmail] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.email, email));
  const [custEmail] = await db.select({ id: customersTable.id }).from(customersTable).where(eq(customersTable.email, email));
  if (byEmail || custEmail) throw conflict("An account with this email already exists. Sign in, or call the branch if you have forgotten your password.");
  const [custId] = await db.select({ id: customersTable.id }).from(customersTable).where(eq(customersTable.nationalId, nationalId));
  if (custId) throw conflict("This national ID is already registered with us. Call the branch and we will give you access.");
  for (const [col, val, label] of [
    [vehiclesTable.registrationNumber, registrationNumber, "registration number"],
    [vehiclesTable.chassisNumber, chassisNumber, "chassis number"],
    [vehiclesTable.logbookNumber, logbookNumber, "logbook number"],
  ] as const) {
    const [dup] = await db.select({ id: vehiclesTable.id }).from(vehiclesTable).where(eq(col, val));
    if (dup) throw conflict(`A vehicle with this ${label} is already registered. Call the branch if it is yours.`);
  }

  const passwordHash = await hashPassword(body.password);
  const { user, customer, vehicle } = await db.transaction(async (tx) => {
    const [customer] = await tx
      .insert(customersTable)
      .values({
        fullName,
        email,
        phone,
        nationalId,
        location,
        kycStatus: "pending",
        creditScore: 650,
        source: "self_signup",
        occupation: cleanText(body.occupation, 120),
        monthlyIncome: body.monthlyIncome ?? null,
        kraPin,
      })
      .returning();
    const [vehicle] = await tx
      .insert(vehiclesTable)
      .values({
        customerId: customer.id,
        registrationNumber,
        make: v.make.trim(),
        model: v.model.trim(),
        year: v.year,
        color: v.color.trim(),
        chassisNumber,
        logbookNumber,
        valuationAmount: v.estimatedValue,
        valuationConfirmed: false,
        logbookCustodyStatus: "pending_verification",
        trackerStatus: "not_installed",
      })
      .returning();
    const [user] = await tx
      .insert(usersTable)
      .values({ email, fullName, role: "borrower", passwordHash, customerId: customer.id, mustChangePassword: false })
      .returning();
    await audit(
      toAuthUser(user),
      {
        action: "borrower_signed_up",
        entityType: "customer",
        entityId: customer.id,
        summary: `${fullName} signed up online with ${registrationNumber} (${v.year} ${v.make.trim()} ${v.model.trim()}, estimated KES ${v.estimatedValue.toLocaleString("en-KE")})`,
      },
      tx,
    );
    return { user, customer, vehicle };
  });

  const me = toAuthUser(user);
  let applicationError: string | null = null;
  if (body.need) {
    try {
      await createApplication(
        {
          customerId: customer.id,
          vehicleId: vehicle.id,
          principalAmount: body.need.principalAmount,
          termMonths: body.need.termMonths,
          interestRateMonthly: s.defaultInterestRateMonthly,
          purpose: body.need.purpose,
        },
        me,
        "portal",
      );
    } catch (err) {
      // The account is still useful without the application; the borrower can apply from the portal.
      if (!(err instanceof HttpError)) throw err;
      applicationError = err.message;
    }
  }
  await createSession(user, req, res);
  await db.update(usersTable).set({ lastLoginAt: new Date() }).where(eq(usersTable.id, user.id));
  if (applicationError) res.setHeader("X-Application-Note", encodeURIComponent(applicationError));
  res.status(201).json(me);
});

/* --------------------------------------------------------------- documents */

async function storeDocument(customerId: number, input: { kind: DocumentKind; fileName: string; mimeType: string; dataBase64: string; vehicleId?: number }, me: AuthUser) {
  const [customer] = await db.select().from(customersTable).where(eq(customersTable.id, customerId));
  if (!customer) throw notFound("Borrower");
  if (input.vehicleId !== undefined) {
    const [v] = await db.select({ customerId: vehiclesTable.customerId }).from(vehiclesTable).where(eq(vehiclesTable.id, input.vehicleId));
    if (!v || v.customerId !== customerId) throw badRequest("That vehicle does not belong to this borrower");
  }
  const [{ n }] = await db.select({ n: count() }).from(documentsTable).where(eq(documentsTable.customerId, customerId));
  if (n >= MAX_DOCUMENTS_PER_BORROWER) throw badRequest("Too many documents on file. Remove old ones or ask the branch.");
  const file = decodeUpload(input);
  // A manager's own upload counts as checked; anything else waits for a second pair of eyes.
  const autoAccept = me.role === "admin" || (me.role === "manager" && can(me, "documents.review"));
  const [doc] = await db
    .insert(documentsTable)
    .values({
      customerId,
      vehicleId: input.vehicleId ?? null,
      kind: input.kind,
      fileName: file.fileName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      data: file.data,
      status: autoAccept ? "accepted" : "pending",
      reviewedById: autoAccept ? me.id : null,
      reviewedAt: autoAccept ? new Date() : null,
      uploadedById: me.id,
    })
    .returning(documentMeta);
  await audit(me, {
    action: "document_uploaded",
    entityType: "customer",
    entityId: customerId,
    summary: `${DOCUMENT_LABEL[input.kind]} uploaded for ${customer.fullName}${me.role === "borrower" ? " by the borrower" : ""}`,
  });
  const names = await userNames([doc.uploadedById, doc.reviewedById]);
  return formatDocument(doc, names);
}

router.post("/customers/:id/documents", requirePermission("borrowers.manage"), bigJson, async (req, res) => {
  const body = parse(UploadCustomerDocumentBody, req.body);
  res.status(201).json(await storeDocument(idParam(req), body, actor(req)));
});

router.post("/me/documents", requireBorrower, bigJson, async (req, res) => {
  const me = actor(req);
  if (!me.customerId) throw forbidden("This login is not linked to a borrower account");
  const body = parse(UploadMyDocumentBody, req.body);
  res.status(201).json(await storeDocument(me.customerId, body, me));
});

router.delete("/me/documents/:id", requireBorrower, async (req, res) => {
  const me = actor(req);
  const id = idParam(req);
  const [doc] = await db.select(documentMeta).from(documentsTable).where(eq(documentsTable.id, id));
  if (!doc || doc.customerId !== me.customerId) throw notFound("Document");
  if (doc.status === "accepted") throw badRequest("This document has been accepted and is kept on file. Call the branch to change it.");
  await db.delete(documentsTable).where(eq(documentsTable.id, id));
  await audit(me, { action: "document_removed", entityType: "customer", entityId: doc.customerId, summary: `${DOCUMENT_LABEL[doc.kind as DocumentKind]} removed by the borrower` });
  res.json({ deleted: true, id });
});

/** Streams the file. Staff see any borrower's files; a borrower only their own. */
router.get("/documents/:id/file", async (req, res) => {
  const me = actor(req);
  const id = idParam(req);
  const [doc] = await db.select().from(documentsTable).where(eq(documentsTable.id, id));
  const allowed = doc && (me.role === "borrower" ? doc.customerId === me.customerId : true);
  if (!doc || !allowed) throw notFound("Document");
  res.setHeader("Content-Type", doc.mimeType);
  res.setHeader("Content-Length", String(doc.data.length));
  res.setHeader("Content-Disposition", `${req.query.download ? "attachment" : "inline"}; filename="${doc.fileName.replace(/"/g, "")}"`);
  res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader("Cache-Control", "private, max-age=300");
  res.end(doc.data);
});

router.patch("/documents/:id", requirePermission("documents.review"), async (req, res) => {
  const me = actor(req);
  const id = idParam(req);
  const body = parse(ReviewDocumentBody, req.body);
  const [doc] = await db.select(documentMeta).from(documentsTable).where(eq(documentsTable.id, id));
  if (!doc) throw notFound("Document");
  if (doc.uploadedById === me.id && me.role !== "admin") throw forbidden("Someone else must check a document you uploaded");
  const note = cleanText(body.note, 300);
  if (body.status === "rejected" && !note) throw badRequest("Say why the document is rejected, so the borrower can fix it");
  const [customer] = await db.select().from(customersTable).where(eq(customersTable.id, doc.customerId));
  const [updated] = await db
    .update(documentsTable)
    .set({ status: body.status, reviewNote: note, reviewedById: me.id, reviewedAt: new Date() })
    .where(eq(documentsTable.id, id))
    .returning(documentMeta);
  await audit(me, {
    action: body.status === "accepted" ? "document_accepted" : "document_rejected",
    entityType: "customer",
    entityId: doc.customerId,
    summary: `${body.status === "accepted" ? "Accepted" : "Rejected"} ${DOCUMENT_LABEL[doc.kind as DocumentKind]} for ${customer?.fullName ?? "borrower"}${note ? `: ${note}` : ""}`,
  });
  if (body.status === "rejected") {
    // Tell the borrower in their portal what to fix.
    await db.insert(contactsTable).values({
      customerId: doc.customerId,
      kind: "message",
      direction: "outbound",
      body: `We could not accept your ${DOCUMENT_LABEL[doc.kind as DocumentKind].toLowerCase()}: ${note}. Please upload it again.`,
      visibleToBorrower: true,
      createdById: me.id,
    });
  }
  const names = await userNames([updated.uploadedById, updated.reviewedById]);
  res.json(formatDocument(updated, names));
});

/* ---------------------------------------------------------------- contacts */

router.post("/customers/:id/contacts", requirePermission("borrowers.chat"), async (req, res) => {
  const me = actor(req);
  const customerId = idParam(req);
  const body = parse(LogCustomerContactBody, req.body);
  const text = cleanText(body.body, 2000);
  if (!text) throw badRequest("Write what was said or agreed");
  const [customer] = await db.select().from(customersTable).where(eq(customersTable.id, customerId));
  if (!customer) throw notFound("Borrower");
  if (body.kind === "message") {
    const [login] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.customerId, customerId));
    if (!login) throw badRequest(`${customer.fullName} has no portal login, so a message would not be seen. Log a call or SMS instead.`);
  }
  const [row] = await db
    .insert(contactsTable)
    .values({
      customerId,
      kind: body.kind,
      direction: body.kind === "note" ? "internal" : "outbound",
      body: text,
      outcome: body.kind === "note" || body.kind === "message" ? null : (body.outcome ?? null),
      visibleToBorrower: body.kind === "message",
      createdById: me.id,
    })
    .returning();
  await audit(me, {
    action: body.kind === "message" ? "message_sent" : "contact_logged",
    entityType: "customer",
    entityId: customerId,
    summary: body.kind === "message" ? `Messaged ${customer.fullName} in the portal` : `Logged ${body.kind} with ${customer.fullName}${row.outcome ? ` (${row.outcome.replace(/_/g, " ")})` : ""}`,
  });
  const names = await userNames([me.id]);
  res.status(201).json(formatContact(row, names));
});

router.post("/me/messages", requireBorrower, async (req, res) => {
  const me = actor(req);
  if (!me.customerId) throw forbidden("This login is not linked to a borrower account");
  const body = parse(SendMyMessageBody, req.body);
  const text = cleanText(body.body, 2000);
  if (!text) throw badRequest("Write your message first");
  // A simple brake on floods: at most 20 unread messages waiting for the branch.
  const [{ n }] = await db
    .select({ n: count() })
    .from(contactsTable)
    .where(and(eq(contactsTable.customerId, me.customerId), eq(contactsTable.direction, "inbound")));
  if (n >= 200) throw badRequest("Message limit reached. Please call the branch.");
  const [row] = await db
    .insert(contactsTable)
    .values({ customerId: me.customerId, kind: "message", direction: "inbound", body: text, visibleToBorrower: true, createdById: me.id })
    .returning();
  const names = await userNames([me.id]);
  res.status(201).json(formatContact(row, names, true));
});

router.get("/me/messages", requireBorrower, async (req, res) => {
  const me = actor(req);
  if (!me.customerId) throw forbidden("This login is not linked to a borrower account");
  res.json(await loadThread(me.customerId, true));
});

router.post("/me/messages/read", requireBorrower, async (req, res) => {
  const me = actor(req);
  if (!me.customerId) throw forbidden("This login is not linked to a borrower account");
  await markMessagesRead(me.customerId, "outbound");
  res.json({ ok: true });
});

router.get("/customers/:id/messages", requireStaff, async (req, res) => {
  const id = idParam(req);
  const [c] = await db.select({ id: customersTable.id }).from(customersTable).where(eq(customersTable.id, id));
  if (!c) throw notFound("Borrower");
  res.json(await loadThread(id, false));
});

router.post("/customers/:id/messages/read", requirePermission("borrowers.chat"), async (req, res) => {
  const id = idParam(req);
  await markMessagesRead(id, "inbound");
  res.json({ ok: true });
});

export default router;
