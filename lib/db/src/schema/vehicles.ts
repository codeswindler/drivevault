import { pgTable, serial, text, integer, timestamp, boolean } from "drizzle-orm/pg-core";
import { customersTable } from "./customers";

export const vehiclesTable = pgTable("vehicles", {
  id: serial("id").primaryKey(),
  customerId: integer("customer_id")
    .notNull()
    .references(() => customersTable.id, { onDelete: "restrict" }),
  registrationNumber: text("registration_number").notNull().unique(),
  make: text("make").notNull(),
  model: text("model").notNull(),
  year: integer("year").notNull(),
  color: text("color").notNull(),
  chassisNumber: text("chassis_number").notNull().unique(),
  logbookNumber: text("logbook_number").notNull().unique(),
  /** Whole Kenyan shillings. */
  valuationAmount: integer("valuation_amount").notNull(),
  /** False while the value is only the borrower's own estimate; staff confirm it before approval. */
  valuationConfirmed: boolean("valuation_confirmed").notNull().default(true),
  logbookCustodyStatus: text("logbook_custody_status")
    .notNull()
    .default("pending_verification"),
  trackerStatus: text("tracker_status").notNull().default("not_installed"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type VehicleRecord = typeof vehiclesTable.$inferSelect;
export type InsertVehicle = typeof vehiclesTable.$inferInsert;
