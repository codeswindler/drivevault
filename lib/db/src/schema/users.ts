import { sql } from "drizzle-orm";
import { mysqlTable, int, varchar, text, boolean, datetime, index, json } from "drizzle-orm/mysql-core";
import { customersTable } from "./customers";

/** Roles: admin, manager, officer (staff) and borrower (portal). */
export const usersTable = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  fullName: text("full_name").notNull(),
  role: text("role").notNull(),
  passwordHash: text("password_hash").notNull(),
  customerId: int("customer_id")
    .unique()
    .references(() => customersTable.id, { onDelete: "cascade" }),
  active: boolean("active").notNull().default(true),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  /** Permissions added to, or taken away from, what this person's role allows. */
  permissionGrants: json("permission_grants").$type<string[]>().notNull().$defaultFn(() => []),
  permissionRevokes: json("permission_revokes").$type<string[]>().notNull().$defaultFn(() => []),
  lastLoginAt: datetime("last_login_at", { mode: "date", fsp: 3 }),
  createdAt: datetime("created_at", { mode: "date", fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`),
});

export const sessionsTable = mysqlTable(
  "sessions",
  {
    id: int("id").autoincrement().primaryKey(),
    /** SHA-256 of the cookie token; the raw token is never stored. */
    tokenHash: varchar("token_hash", { length: 255 }).notNull().unique(),
    userId: int("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    expiresAt: datetime("expires_at", { mode: "date", fsp: 3 }).notNull(),
    createdAt: datetime("created_at", { mode: "date", fsp: 3 })
      .notNull()
      .default(sql`CURRENT_TIMESTAMP(3)`),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export type UserRecord = typeof usersTable.$inferSelect;
export type SessionRecord = typeof sessionsTable.$inferSelect;
