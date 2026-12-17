import { pgTable, serial, text, integer, boolean, timestamp, customType, index } from "drizzle-orm/pg-core";
import { customersTable } from "./customers";
import { vehiclesTable } from "./vehicles";
import { usersTable } from "./users";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

/** KYC and collateral documents uploaded by a borrower or by staff on their behalf. */
export const documentsTable = pgTable(
  "documents",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customersTable.id, { onDelete: "cascade" }),
    vehicleId: integer("vehicle_id").references(() => vehiclesTable.id, { onDelete: "set null" }),
    /** national_id_front, national_id_back, logbook, kra_pin, vehicle_photo, income_proof, other */
    kind: text("kind").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    data: bytea("data").notNull(),
    /** pending, accepted, rejected */
    status: text("status").notNull().default("pending"),
    reviewNote: text("review_note"),
    reviewedById: integer("reviewed_by_id").references(() => usersTable.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    uploadedById: integer("uploaded_by_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("documents_customer_idx").on(t.customerId)],
);

/** Contact log: calls, SMS, visits and notes by staff, plus portal messages both ways. */
export const contactsTable = pgTable(
  "contacts",
  {
    id: serial("id").primaryKey(),
    customerId: integer("customer_id")
      .notNull()
      .references(() => customersTable.id, { onDelete: "cascade" }),
    /** call, sms, whatsapp, email, visit, note, message */
    kind: text("kind").notNull(),
    /** outbound (staff to borrower), inbound (borrower to staff) or internal (note) */
    direction: text("direction").notNull(),
    body: text("body").notNull(),
    outcome: text("outcome"),
    /** Messages are shown in the borrower's portal; other entries are staff-only. */
    visibleToBorrower: boolean("visible_to_borrower").notNull().default(false),
    createdById: integer("created_by_id").references(() => usersTable.id, { onDelete: "set null" }),
    /** When the other side (staff for inbound, borrower for outbound) first saw a message. */
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("contacts_customer_idx").on(t.customerId)],
);

export type DocumentRecord = typeof documentsTable.$inferSelect;
export type ContactRecord = typeof contactsTable.$inferSelect;
