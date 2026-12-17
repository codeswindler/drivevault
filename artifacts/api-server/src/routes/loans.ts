import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { db, auditEventsTable, loansTable } from "@workspace/db";
import { ListLoansQueryParams, CreateLoanBody, ApproveLoanBody, DeclineLoanBody, WriteOffLoanBody } from "@workspace/api-zod";
import { actor, can, requirePermission, requireStaff } from "../lib/auth";
import { formatAudit } from "../lib/audit";
import { HttpError, forbidden, idParam, notFound, parse } from "../lib/http";
import { nairobiDate } from "../lib/loan-engine";
import {
  ensureLoansCurrent,
  fmtLoanLive,
  formatCustomer,
  indicativeSchedule,
  isOpen,
  loadBook,
  behaviourFor,
  positionFor,
  scheduleRows,
} from "../lib/loan-service";
import { approvalBlockers, approveLoan, createApplication, declineLoan, isApprover, writeOffLoan } from "../lib/loan-actions";
import { getSettings } from "../lib/settings";

const router: IRouter = Router();

async function respondLoan(res: import("express").Response, loanId: number, status = 200) {
  const s = await getSettings();
  const [loan] = await db.select().from(loansTable).where(eq(loansTable.id, loanId));
  const book = await loadBook({ customerId: loan.customerId });
  res.status(status).json(fmtLoanLive(book, book.loanMap.get(loanId)!, s.graceDays));
}

router.get("/loans", requireStaff, async (req, res) => {
  const query = parse(ListLoansQueryParams, req.query);
  await ensureLoansCurrent();
  const s = await getSettings();
  const book = await loadBook();
  const search = query.search?.trim().toLowerCase();
  const rows = [...book.loans]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .filter((l) => {
      if (query.status && l.status !== query.status) return false;
      if (query.customerId !== undefined && l.customerId !== query.customerId) return false;
      if (search) {
        const c = book.customerMap.get(l.customerId)!;
        const v = book.vehicleMap.get(l.vehicleId)!;
        const hay = `${l.loanNumber} ${c.fullName} ${c.phone} ${v.registrationNumber} ${v.registrationNumber.replace(/\s/g, "")} ${v.make} ${v.model}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .map((l) => fmtLoanLive(book, l, s.graceDays));
  res.json(rows);
});

router.post("/loans", requirePermission("loans.capture"), async (req, res) => {
  const me = actor(req);
  const body = parse(CreateLoanBody, req.body);
  if (body.approveNow && !can(me, "loans.approve")) throw forbidden("You can't approve loans");
  const loan = await createApplication(body, me, "branch");
  if (body.approveNow) {
    if (me.role !== "admin") {
      // Four-eyes: a manager cannot approve their own capture; leave it pending for a colleague.
      await respondLoan(res, loan.id, 201);
      return;
    }
    // The application is already saved. If something blocks approval (KYC, custody...), keep it pending
    // and let the screen show the blockers rather than failing the whole request.
    try {
      await approveLoan(loan.id, me, {});
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
    }
  }
  await respondLoan(res, loan.id, 201);
});

router.get("/loans/:id", requireStaff, async (req, res) => {
  const me = actor(req);
  const id = idParam(req);
  const [loan0] = await db.select().from(loansTable).where(eq(loansTable.id, id));
  if (!loan0) throw notFound("Loan");
  const s = await getSettings();
  const book = await loadBook({ customerId: loan0.customerId });
  const loan = book.loanMap.get(id)!;
  const customer = book.customerMap.get(loan.customerId)!;
  const vehicle = book.vehicleMap.get(loan.vehicleId)!;
  const payments = (book.paymentsByLoan.get(id) ?? []).sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime());

  const pos = loan.firstDueDate ? positionFor(loan, payments, nairobiDate(), s.graceDays) : null;
  const schedule = pos ? scheduleRows(loan, pos) : loan.status === "pending_approval" ? indicativeSchedule(loan) : [];

  const [other] = await db
    .select()
    .from(loansTable)
    .where(and(eq(loansTable.vehicleId, loan.vehicleId), ne(loansTable.id, loan.id), inArray(loansTable.status, ["active", "overdue"])));
  const blockers = approvalBlockers(loan, customer, vehicle, s, other);

  const paymentIds = payments.map((p) => p.id);
  const loanEvents = await db
    .select()
    .from(auditEventsTable)
    .where(and(eq(auditEventsTable.entityType, "loan"), eq(auditEventsTable.entityId, id)))
    .orderBy(desc(auditEventsTable.createdAt));
  const payEvents = paymentIds.length
    ? await db
        .select()
        .from(auditEventsTable)
        .where(and(eq(auditEventsTable.entityType, "payment"), inArray(auditEventsTable.entityId, paymentIds)))
    : [];
  const history = [...loanEvents, ...payEvents].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map(formatAudit);

  const allowed: Array<"approve" | "decline" | "write_off" | "record_payment"> = [];
  if (loan.status === "pending_approval" && isApprover(me)) {
    allowed.push("decline");
    if (!blockers.length && (loan.createdById !== me.id || me.role === "admin")) allowed.push("approve");
  }
  if (isOpen(loan.status) && can(me, "loans.write_off")) allowed.push("write_off");
  if (["active", "overdue", "written_off"].includes(loan.status) && loan.remainingBalance > 0) allowed.push("record_payment");
  if (loan.status === "pending_approval" && isApprover(me) && loan.createdById === me.id && me.role !== "admin") {
    blockers.push("You captured this application; another manager must approve it (four-eyes rule)");
  }

  res.json({
    loan: fmtLoanLive(book, loan, s.graceDays),
    customer: formatCustomer(customer),
    vehicle: book.fmtVehicle(vehicle),
    payments: payments.map((p) => book.fmtPayment(p)),
    schedule,
    history,
    allowedActions: allowed,
    blockers,
    repayment: behaviourFor(book, loan.customerId, s.graceDays),
  });
});

router.post("/loans/:id/approve", requirePermission("loans.approve"), async (req, res) => {
  const body = parse(ApproveLoanBody, req.body ?? {});
  const loan = await approveLoan(idParam(req), actor(req), { disbursedOn: body.disbursedOn, notes: body.notes });
  await respondLoan(res, loan.id);
});

router.post("/loans/:id/decline", requirePermission("loans.approve"), async (req, res) => {
  const body = parse(DeclineLoanBody, req.body);
  const loan = await declineLoan(idParam(req), actor(req), body.reason);
  await respondLoan(res, loan.id);
});

router.post("/loans/:id/write-off", requirePermission("loans.write_off"), async (req, res) => {
  const body = parse(WriteOffLoanBody, req.body);
  const loan = await writeOffLoan(idParam(req), actor(req), body.reason);
  await respondLoan(res, loan.id);
});

export default router;
