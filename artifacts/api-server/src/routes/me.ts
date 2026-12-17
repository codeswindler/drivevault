import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, loansTable, paymentsTable } from "@workspace/db";
import { ReportMyPaymentBody, ApplyForLoanBody } from "@workspace/api-zod";
import { actor, requireBorrower } from "../lib/auth";
import { forbidden, notFound, parse } from "../lib/http";
import { buildPortal } from "../lib/portal";
import { createApplication, recordPayment } from "../lib/loan-actions";
import { fmtLoanLive, loadBook } from "../lib/loan-service";
import { getSettings } from "../lib/settings";

const router: IRouter = Router();

function myCustomerId(req: import("express").Request): number {
  const me = actor(req);
  if (!me.customerId) throw forbidden("This login is not linked to a borrower account");
  return me.customerId;
}

router.get("/me/portal", requireBorrower, async (req, res) => {
  const customerId = myCustomerId(req);
  res.json(await buildPortal(customerId));
});

router.post("/me/payments", requireBorrower, async (req, res) => {
  const customerId = myCustomerId(req);
  const body = parse(ReportMyPaymentBody, req.body);
  const [loan] = await db.select().from(loansTable).where(eq(loansTable.id, body.loanId));
  if (!loan || loan.customerId !== customerId) throw notFound("Loan");
  const { payment } = await recordPayment(
    { loanId: loan.id, amount: body.amount, method: body.paymentMethod, referenceCode: body.referenceCode, status: "pending" },
    actor(req),
  );
  const [p] = await db.select().from(paymentsTable).where(eq(paymentsTable.id, payment.id));
  const book = await loadBook({ customerId });
  res.status(201).json(book.fmtPayment(p));
});

router.post("/me/applications", requireBorrower, async (req, res) => {
  const customerId = myCustomerId(req);
  const body = parse(ApplyForLoanBody, req.body);
  const s = await getSettings();
  const loan = await createApplication(
    {
      customerId,
      vehicleId: body.vehicleId,
      principalAmount: body.principalAmount,
      termMonths: body.termMonths,
      interestRateMonthly: s.defaultInterestRateMonthly,
      purpose: body.purpose,
    },
    actor(req),
    "portal",
  );
  const book = await loadBook({ customerId });
  res.status(201).json(fmtLoanLive(book, book.loanMap.get(loan.id)!, s.graceDays));
});

export default router;
