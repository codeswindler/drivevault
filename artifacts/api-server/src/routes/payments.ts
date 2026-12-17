import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, paymentsTable } from "@workspace/db";
import { ListPaymentsQueryParams, CreatePaymentBody, RejectPaymentBody, ReversePaymentBody } from "@workspace/api-zod";
import { actor, requirePermission, requireStaff } from "../lib/auth";
import { idParam, notFound, parse } from "../lib/http";
import { loadBook } from "../lib/loan-service";
import { confirmPayment, recordPayment, rejectPayment, reversePayment } from "../lib/loan-actions";

const router: IRouter = Router();

async function respondPayment(res: import("express").Response, paymentId: number, status = 200) {
  const [p] = await db.select().from(paymentsTable).where(eq(paymentsTable.id, paymentId));
  if (!p) throw notFound("Payment");
  const book = await loadBook({ customerId: p.customerId });
  res.status(status).json(book.fmtPayment(p));
}

router.get("/payments", requireStaff, async (req, res) => {
  const query = parse(ListPaymentsQueryParams, req.query);
  const book = await loadBook();
  const rows = [...book.payments]
    .sort((a, b) => b.paidAt.getTime() - a.paidAt.getTime() || b.id - a.id)
    .filter(
      (p) =>
        (query.loanId === undefined || p.loanId === query.loanId) &&
        (query.customerId === undefined || p.customerId === query.customerId) &&
        (!query.status || p.status === query.status),
    )
    .map((p) => book.fmtPayment(p));
  res.json(rows);
});

router.post("/payments", requirePermission("payments.record"), async (req, res) => {
  const body = parse(CreatePaymentBody, req.body);
  const { payment } = await recordPayment(
    { loanId: body.loanId, amount: body.amount, method: body.paymentMethod, referenceCode: body.referenceCode, paidOn: body.paidOn, notes: body.notes, status: "completed" },
    actor(req),
  );
  await respondPayment(res, payment.id, 201);
});

router.post("/payments/:id/confirm", requirePermission("payments.confirm"), async (req, res) => {
  const p = await confirmPayment(idParam(req), actor(req));
  await respondPayment(res, p.id);
});

router.post("/payments/:id/reject", requirePermission("payments.confirm"), async (req, res) => {
  const body = parse(RejectPaymentBody, req.body);
  const p = await rejectPayment(idParam(req), actor(req), body.reason);
  await respondPayment(res, p.id);
});

router.post("/payments/:id/reverse", requirePermission("payments.reverse"), async (req, res) => {
  const body = parse(ReversePaymentBody, req.body);
  const p = await reversePayment(idParam(req), actor(req), body.reason);
  await respondPayment(res, p.id);
});

export default router;
