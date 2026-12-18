import { Router, type IRouter } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { db, customersTable, loansTable, vehiclesTable } from "@workspace/db";
import { ListVehiclesQueryParams, CreateVehicleBody, UpdateVehicleBody } from "@workspace/api-zod";
import { actor, demand, requirePermission, requireStaff } from "../lib/auth";
import { audit } from "../lib/audit";
import { badRequest, conflict, forbidden, idParam, notFound, parse } from "../lib/http";
import { LOCKING_STATUSES, formatVehicle, loadBook } from "../lib/loan-service";
import { normalizePlate } from "../lib/validate";
import { insertReturning, updateReturning } from "../lib/db-write";

const router: IRouter = Router();

const CUSTODY_LABEL: Record<string, string> = {
  in_vault: "in vault",
  pending_verification: "pending verification",
  released: "released to owner",
  under_lien: "under lien",
};

router.get("/vehicles", requireStaff, async (req, res) => {
  const query = parse(ListVehiclesQueryParams, req.query);
  const book = await loadBook();
  const rows = [...book.vehicles]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .filter((v) => (query.customerId === undefined || v.customerId === query.customerId) && (!query.custodyStatus || v.logbookCustodyStatus === query.custodyStatus))
    .map((v) => ({ ...book.fmtVehicle(v), customerName: book.customerMap.get(v.customerId)?.fullName ?? "Unknown" }));
  res.json(rows);
});

router.post("/vehicles", requirePermission("borrowers.manage"), async (req, res) => {
  const me = actor(req);
  const body = parse(CreateVehicleBody, req.body);
  const [owner] = await db.select().from(customersTable).where(eq(customersTable.id, body.customerId));
  if (!owner) throw notFound("Borrower");
  const year = new Date().getFullYear();
  if (body.year > year + 1) throw badRequest("Year of manufacture cannot be in the future");
  const registrationNumber = normalizePlate(body.registrationNumber);
  const chassisNumber = body.chassisNumber.replace(/\s/g, "").toUpperCase();
  const logbookNumber = body.logbookNumber.trim().toUpperCase();

  for (const [col, val, label] of [
    [vehiclesTable.registrationNumber, registrationNumber, "registration number"],
    [vehiclesTable.chassisNumber, chassisNumber, "chassis number"],
    [vehiclesTable.logbookNumber, logbookNumber, "logbook number"],
  ] as const) {
    const [dup] = await db.select({ id: vehiclesTable.id }).from(vehiclesTable).where(eq(col, val));
    if (dup) throw conflict(`A vehicle with this ${label} is already registered`);
  }

  // A new logbook has not been checked yet: only a manager can register one straight into the vault.
  let custody = body.logbookCustodyStatus ?? "pending_verification";
  if (custody === "released") custody = "pending_verification";
  if ((custody === "in_vault" || custody === "under_lien") && !["admin", "manager"].includes(me.role)) custody = "pending_verification";

  const [created] = await insertReturning(db, vehiclesTable, {
      customerId: owner.id,
      registrationNumber,
      make: body.make.trim(),
      model: body.model.trim(),
      year: body.year,
      color: body.color.trim(),
      chassisNumber,
      logbookNumber,
      valuationAmount: body.valuationAmount,
      logbookCustodyStatus: custody,
      trackerStatus: body.trackerStatus ?? "not_installed",
    });
  await audit(me, { action: "vehicle_registered", entityType: "vehicle", entityId: created.id, summary: `Registered ${registrationNumber} (${created.year} ${created.make} ${created.model}) for ${owner.fullName}`, amount: created.valuationAmount });
  res.status(201).json(formatVehicle(created));
});

router.patch("/vehicles/:id", requireStaff, async (req, res) => {
  const me = actor(req);
  const id = idParam(req);
  const body = parse(UpdateVehicleBody, req.body);
  const [v] = await db.select().from(vehiclesTable).where(eq(vehiclesTable.id, id));
  if (!v) throw notFound("Vehicle");
  const [openLoan] = await db
    .select()
    .from(loansTable)
    .where(and(eq(loansTable.vehicleId, id), inArray(loansTable.status, [...LOCKING_STATUSES])));

  if (body.logbookCustodyStatus && body.logbookCustodyStatus !== v.logbookCustodyStatus) {
    const to = body.logbookCustodyStatus;
    if (to === "released" && openLoan) {
      throw badRequest(`Logbook cannot be released: ${openLoan.loanNumber} ${openLoan.status === "pending_approval" ? "is still awaiting a decision" : openLoan.status === "written_off" ? "was written off and its balance is still recoverable" : "is still open"}.`);
    }
    if (to === "released") demand(me, "collateral.release", "You can't release logbooks");
    else demand(me, "vault.manage", "You can't move logbooks");
    if (openLoan && openLoan.status !== "pending_approval" && to === "pending_verification") {
      throw badRequest("The logbook secures an open loan; it cannot go back to pending verification");
    }
  }
  if (body.valuationAmount !== undefined && body.valuationAmount !== v.valuationAmount && openLoan && openLoan.status !== "pending_approval") {
    demand(me, "collateral.release", "You can't revalue a car that secures an open loan");
  }

  if (body.trackerStatus && body.trackerStatus !== v.trackerStatus) demand(me, "vault.manage", "You can't update trackers");
  if (body.valuationAmount !== undefined && body.valuationAmount !== v.valuationAmount) demand(me, "valuations.confirm", "You can't confirm valuations");
  if (body.color && body.color.trim() !== v.color) demand(me, "borrowers.manage", "You can't edit vehicles");
  const [updated] = await updateReturning(db, vehiclesTable, {
      ...(body.logbookCustodyStatus ? { logbookCustodyStatus: body.logbookCustodyStatus } : {}),
      ...(body.trackerStatus ? { trackerStatus: body.trackerStatus } : {}),
      // Staff entering a value is the inspection that turns a borrower's estimate into a valuation.
      ...(body.valuationAmount !== undefined ? { valuationAmount: body.valuationAmount, valuationConfirmed: true } : {}),
      ...(body.color ? { color: body.color.trim() } : {}),
    }, eq(vehiclesTable.id, id));

  if (body.logbookCustodyStatus && body.logbookCustodyStatus !== v.logbookCustodyStatus) {
    await audit(me, { action: "custody_changed", entityType: "vehicle", entityId: id, summary: `Logbook for ${v.registrationNumber}: ${CUSTODY_LABEL[v.logbookCustodyStatus]} → ${CUSTODY_LABEL[body.logbookCustodyStatus]}` });
  }
  if (body.trackerStatus && body.trackerStatus !== v.trackerStatus) {
    await audit(me, { action: "tracker_changed", entityType: "vehicle", entityId: id, summary: `Tracker for ${v.registrationNumber}: ${v.trackerStatus} → ${body.trackerStatus}` });
  }
  if (body.valuationAmount !== undefined && !v.valuationConfirmed) {
    await audit(me, { action: "valuation_confirmed", entityType: "vehicle", entityId: id, summary: `Confirmed valuation of ${v.registrationNumber} at KES ${body.valuationAmount.toLocaleString("en-KE")} (borrower estimated KES ${v.valuationAmount.toLocaleString("en-KE")})`, amount: body.valuationAmount });
  } else if (body.valuationAmount !== undefined && body.valuationAmount !== v.valuationAmount) {
    await audit(me, { action: "vehicle_revalued", entityType: "vehicle", entityId: id, summary: `Revalued ${v.registrationNumber} from KES ${v.valuationAmount.toLocaleString("en-KE")}`, amount: body.valuationAmount });
  }
  res.json(formatVehicle(updated, openLoan ? { id: openLoan.id, loanNumber: openLoan.loanNumber } : null));
});

export default router;
