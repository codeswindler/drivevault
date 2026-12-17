import { db, auditEventsTable, type AuditEventRecord } from "@workspace/db";
import type { AuthUser } from "./auth";

type Executor = Pick<typeof db, "insert">;

export interface AuditInput {
  action: string;
  entityType: "loan" | "payment" | "customer" | "vehicle" | "user" | "settings" | "session";
  entityId?: number | null;
  summary: string;
  amount?: number | null;
  details?: Record<string, unknown>;
  /** Who to show when there is no signed-in actor, e.g. "M-Pesa". */
  actorLabel?: string;
}

export async function audit(actor: AuthUser | null, input: AuditInput, exec: Executor = db) {
  await exec.insert(auditEventsTable).values({
    actorId: actor?.id ?? null,
    actorName: actor ? actor.fullName : (input.actorLabel ?? "System"),
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    summary: input.summary,
    amount: input.amount ?? null,
    details: input.details ?? null,
  });
}

export function formatAudit(e: AuditEventRecord) {
  return {
    id: e.id,
    actorName: e.actorName,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId ?? null,
    summary: e.summary,
    amount: e.amount ?? null,
    createdAt: e.createdAt.toISOString(),
  };
}
