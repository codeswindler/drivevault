import { and, inArray, type SQL } from "drizzle-orm";
import type { MySqlColumn, MySqlTable } from "drizzle-orm/mysql-core";
import { db } from "@workspace/db";

/**
 * MySQL has no INSERT/UPDATE ... RETURNING. These helpers write, then read the rows back
 * through the same connection (inside the caller's transaction when one is passed), so
 * callers get the stored values (defaults, timestamps) exactly as before.
 */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Executor = typeof db | Tx;
type WithId = MySqlTable & { id: MySqlColumn };

const DUPLICATE_KEY = "ER_DUP_ENTRY";
export const isDuplicateKey = (err: unknown) =>
  (err as { code?: string })?.code === DUPLICATE_KEY || (err as { cause?: { code?: string } })?.cause?.code === DUPLICATE_KEY;

/** Inserts one row (or several, one statement each) and returns the stored rows in order. */
export async function insertReturning<T extends WithId>(
  exec: Executor,
  table: T,
  values: T["$inferInsert"] | T["$inferInsert"][],
): Promise<T["$inferSelect"][]> {
  const list = Array.isArray(values) ? values : [values];
  const ids: (number | string)[] = [];
  for (const v of list) {
    // One statement per row: MySQL does not promise consecutive ids for multi-row inserts.
    const [r] = (await exec.insert(table).values(v as never).$returningId()) as unknown as ({ id: number | string } | undefined)[];
    // Tables keyed by a fixed id (settings, gateway config) report no generated id.
    const id = r?.id ?? (v as { id?: number | string }).id;
    if (id === undefined) throw new Error("insertReturning: could not determine the new row's id");
    ids.push(id);
  }
  if (!ids.length) return [];
  const rows = (await exec.select().from(table as MySqlTable).where(inArray(table.id, ids))) as T["$inferSelect"][];
  const byId = new Map(rows.map((r) => [(r as { id: number | string }).id, r]));
  return ids.map((id) => byId.get(id)!).filter(Boolean);
}

/** Like insertReturning, but returns [] instead of failing when a unique key already exists. */
export async function insertIgnoreReturning<T extends WithId>(
  exec: Executor,
  table: T,
  values: T["$inferInsert"],
): Promise<T["$inferSelect"][]> {
  try {
    return await insertReturning(exec, table, values);
  } catch (err) {
    if (isDuplicateKey(err)) return [];
    throw err;
  }
}

/**
 * Updates the rows matching `where` and returns them as stored afterwards. The update itself
 * re-checks `where`, so a conditional update ("claim it if still pending") stays atomic:
 * when another request got there first, this returns [].
 */
export async function updateReturning<T extends WithId>(
  exec: Executor,
  table: T,
  set: Partial<T["$inferInsert"]>,
  where: SQL | undefined,
): Promise<T["$inferSelect"][]> {
  // Read the ids first: the update may change the very columns the condition tests.
  const hit = (await exec.select({ id: table.id }).from(table as MySqlTable).where(where)) as { id: number | string }[];
  if (!hit.length) return [];
  const ids = hit.map((h) => h.id);
  const [header] = (await exec.update(table).set(set as never).where(and(where, inArray(table.id, ids)))) as unknown as [{ affectedRows: number }];
  if (!header.affectedRows) return [];
  return (await exec.select().from(table as MySqlTable).where(inArray(table.id, ids))) as T["$inferSelect"][];
}

/** Keeps only the listed fields (used where a query used to return a column subset). */
export function pickFields<R extends Record<string, unknown>, K extends Record<string, unknown>>(rows: R[], fields: K): { [P in keyof K]: R[P & keyof R] }[] {
  const keys = Object.keys(fields);
  return rows.map((r) => Object.fromEntries(keys.map((k) => [k, r[k]])) as { [P in keyof K]: R[P & keyof R] });
}
