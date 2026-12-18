import { eq } from "drizzle-orm";
import { db, settingsTable, type SettingsRecord } from "@workspace/db";
import { insertIgnoreReturning } from "./db-write";

export async function getSettings(): Promise<SettingsRecord> {
  const [row] = await db.select().from(settingsTable).where(eq(settingsTable.id, 1));
  if (row) return row;
  const [created] = await insertIgnoreReturning(db, settingsTable, { id: 1 });
  if (created) return created;
  const [again] = await db.select().from(settingsTable).where(eq(settingsTable.id, 1));
  return again;
}

export function formatSettings(s: SettingsRecord) {
  return {
    maxLtvPercent: s.maxLtvPercent,
    defaultInterestRateMonthly: s.defaultInterestRateMonthly,
    minInterestRateMonthly: s.minInterestRateMonthly,
    maxInterestRateMonthly: s.maxInterestRateMonthly,
    minPrincipal: s.minPrincipal,
    maxPrincipal: s.maxPrincipal,
    minTermMonths: s.minTermMonths,
    maxTermMonths: s.maxTermMonths,
    graceDays: s.graceDays,
    paybillNumber: s.paybillNumber,
    branchName: s.branchName,
    supportPhone: s.supportPhone,
    selfSignupEnabled: s.selfSignupEnabled,
  };
}
