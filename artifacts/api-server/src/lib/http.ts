import type { ErrorRequestHandler, Request } from "express";
import type { ZodType } from "zod";

/** An error with an HTTP status and a message that is safe to show users. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (msg: string) => new HttpError(400, msg);
export const notFound = (what: string) => new HttpError(404, `${what} not found`);
export const conflict = (msg: string) => new HttpError(409, msg);
export const forbidden = (msg = "You do not have permission to do that") => new HttpError(403, msg);

function firstIssue(err: { issues: Array<{ path: PropertyKey[]; message: string }> }): string {
  const issue = err.issues[0];
  if (!issue) return "Invalid request";
  const field = issue.path.map(String).join(".");
  return field ? `${field}: ${issue.message}` : issue.message;
}

export function parse<T>(schema: ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw badRequest(firstIssue(r.error));
  return r.data;
}

export function idParam(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw badRequest("Invalid id");
  return id;
}

/**
 * MySQL duplicate key -> 409 with a friendly message. MySQL names the key in the message,
 * e.g. "Duplicate entry '...' for key 'customers.customers_email_unique'".
 */
export function uniqueViolation(err: unknown, messages: Record<string, string>): HttpError | null {
  const e = err as { code?: string; sqlMessage?: string; cause?: { code?: string; sqlMessage?: string } };
  const code = e?.cause?.code ?? e?.code;
  if (code !== "ER_DUP_ENTRY") return null;
  const constraint = /for key '([^']+)'/.exec(e?.cause?.sqlMessage ?? e?.sqlMessage ?? "")?.[1] ?? "";
  for (const [key, msg] of Object.entries(messages)) {
    if (constraint.includes(key)) return conflict(msg);
  }
  return conflict("That record already exists");
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: "Request body is not valid JSON" });
    return;
  }
  const unique = uniqueViolation(err, {});
  if (unique) {
    res.status(409).json({ error: unique.message });
    return;
  }
  req.log?.error({ err }, "Unhandled error");
  res.status(500).json({ error: "Something went wrong on our side. Please try again." });
};
