import { sql } from "drizzle-orm";
import { mysqlTable, int, varchar, text, boolean, datetime } from "drizzle-orm/mysql-core";
import { customersTable } from "./customers";

export const vehiclesTable = mysqlTable("vehicles", {
  id: int("id").autoincrement().primaryKey(),
  customerId: int("customer_id")
    .notNull()
    .references(() => customersTable.id, { onDelete: "restrict" }),
  registrationNumber: varchar("registration_number", { length: 255 }).notNull().unique(),
  make: text("make").notNull(),
  model: text("model").notNull(),
  year: int("year").notNull(),
  color: text("color").notNull(),
  chassisNumber: varchar("chassis_number", { length: 255 }).notNull().unique(),
  logbookNumber: varchar("logbook_number", { length: 255 }).notNull().unique(),
  /** Whole Kenyan shillings. */
  valuationAmount: int("valuation_amount").notNull(),
  /** False while the value is only the borrower's own estimate; staff confirm it before approval. */
  valuationConfirmed: boolean("valuation_confirmed").notNull().default(true),
  logbookCustodyStatus: varchar("logbook_custody_status", { length: 255 })
    .notNull()
    .default("pending_verification"),
  trackerStatus: varchar("tracker_status", { length: 255 }).notNull().default("not_installed"),
  createdAt: datetime("created_at", { mode: "date", fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`),
});

export type VehicleRecord = typeof vehiclesTable.$inferSelect;
export type InsertVehicle = typeof vehiclesTable.$inferInsert;
