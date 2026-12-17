import { Router, type IRouter } from "express";
import { and, count, desc, eq, isNull, notInArray } from "drizzle-orm";
import { db, auditEventsTable, contactsTable, customersTable, documentsTable } from "@workspace/db";
import { GetPortfolioReportQueryParams, GetCollectionsReportQueryParams, GetDisbursementsReportQueryParams, ListAuditEventsQueryParams } from "@workspace/api-zod";
import { requirePermission, requireStaff } from "../lib/auth";
import { formatAudit } from "../lib/audit";
import { parse } from "../lib/http";
import { ensureLoansCurrent } from "../lib/loan-service";
import { collectionsReport, dashboardSummary, disbursementsReport, portfolioReport } from "../lib/reports";

const router: IRouter = Router();

router.get("/dashboard/summary", requireStaff, async (_req, res) => {
  await ensureLoansCurrent();
  const summary = await dashboardSummary();
  const events = await db
    .select()
    .from(auditEventsTable)
    // The overview feed is business activity; sign-ins and staff account changes live in the audit trail.
    .where(notInArray(auditEventsTable.action, ["login", "login_failed", "password_changed", "password_reset", "user_created", "user_updated"]))
    .orderBy(desc(auditEventsTable.createdAt))
    .limit(10);
  const [{ signups }] = await db
    .select({ signups: count() })
    .from(customersTable)
    .where(and(eq(customersTable.source, "self_signup"), eq(customersTable.kycStatus, "pending")));
  const [{ docs }] = await db.select({ docs: count() }).from(documentsTable).where(eq(documentsTable.status, "pending"));
  const [{ unread }] = await db
    .select({ unread: count() })
    .from(contactsTable)
    .where(and(eq(contactsTable.direction, "inbound"), isNull(contactsTable.readAt)));
  res.json({
    ...summary,
    newSignupsCount: signups,
    documentsToReviewCount: docs,
    unreadMessagesCount: unread,
    recentActivity: events.map(formatAudit),
  });
});

router.get("/reports/portfolio", requirePermission("reports.view"), async (req, res) => {
  const q = parse(GetPortfolioReportQueryParams, req.query);
  await ensureLoansCurrent();
  res.json(await portfolioReport(q.asOf || undefined));
});

router.get("/reports/collections", requirePermission("reports.view"), async (req, res) => {
  const q = parse(GetCollectionsReportQueryParams, req.query);
  res.json(await collectionsReport(q.from, q.to));
});

router.get("/reports/disbursements", requirePermission("reports.view"), async (req, res) => {
  const q = parse(GetDisbursementsReportQueryParams, req.query);
  res.json(await disbursementsReport(q.from, q.to));
});

router.get("/audit", requirePermission("audit.view"), async (req, res) => {
  const q = parse(ListAuditEventsQueryParams, req.query);
  const conds = [];
  if (q.entityType) conds.push(eq(auditEventsTable.entityType, q.entityType));
  if (q.entityId !== undefined) conds.push(eq(auditEventsTable.entityId, q.entityId));
  const rows = await db
    .select()
    .from(auditEventsTable)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(auditEventsTable.createdAt), desc(auditEventsTable.id))
    .limit(Math.min(Math.max(q.limit ?? 200, 1), 1000));
  res.json(rows.map(formatAudit));
});

export default router;
