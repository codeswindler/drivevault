import { sql } from "drizzle-orm";
import { mysqlTable, int, varchar, text, boolean, datetime, index, customType } from "drizzle-orm/mysql-core";
import { customersTable } from "./customers";
import { vehiclesTable } from "./vehicles";
import { usersTable } from "./users";

/** Uploaded files (up to the API's size limit) are kept in the row. */
const longblob = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "longblob";
  },
});

/** KYC and collateral documents uploaded by a borrower or by staff on their behalf. */
export const documentsTable = mysqlTable(
  "documents",
  {
    id: int("id").autoincrement().primaryKey(),
    customerId: int("customer_id")
      .notNull()
      .references(() => customersTable.id, { onDelete: "cascade" }),
    vehicleId: int("vehicle_id").references(() => vehiclesTable.id, { onDelete: "set null" }),
    /** national_id_front, national_id_back, logbook, kra_pin, vehicle_photo, income_proof, other */
    kind: text("kind").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: int("size_bytes").notNull(),
    data: longblob("data").notNull(),
    /** pending, accepted, rejected */
    status: varchar("status", { length: 255 }).notNull().default("pending"),
    reviewNote: text("review_note"),
    reviewedById: int("reviewed_by_id").references(() => usersTable.id, { onDelete: "set null" }),
    reviewedAt: datetime("reviewed_at", { mode: "date", fsp: 3 }),
    uploadedById: int("uploaded_by_id").references(() => usersTable.id, { onDelete: "set null" }),
    createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (t) => [index("documents_customer_idx").on(t.customerId)],
);

/** Contact log: calls, SMS, visits and notes by staff, plus portal messages both ways. */
export const contactsTable = mysqlTable(
  "contacts",
  {
    id: int("id").autoincrement().primaryKey(),
    customerId: int("customer_id")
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
    createdById: int("created_by_id").references(() => usersTable.id, { onDelete: "set null" }),
    /** When the other side (staff for inbound, borrower for outbound) first saw a message. */
    readAt: datetime("read_at", { mode: "date", fsp: 3 }),
    createdAt: datetime("created_at", { mode: "date", fsp: 3 }).notNull().default(sql`CURRENT_TIMESTAMP(3)`),
  },
  (t) => [index("contacts_customer_idx").on(t.customerId)],
);

export type DocumentRecord = typeof documentsTable.$inferSelect;
export type ContactRecord = typeof contactsTable.$inferSelect;
