import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import {
  db,
  contactsTable,
  documentsTable,
  usersTable,
  type ContactRecord,
  type DocumentRecord,
} from "@workspace/db";
import { badRequest } from "./http";

export const DOCUMENT_KINDS = ["national_id_front", "national_id_back", "logbook", "kra_pin", "vehicle_photo", "income_proof", "other"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** Documents an application needs before staff can sign it off. */
export const REQUIRED_DOCUMENTS: DocumentKind[] = ["national_id_front", "national_id_back", "logbook"];
/** KYC can only be verified once both sides of the national ID have been accepted. */
export const KYC_DOCUMENTS: DocumentKind[] = ["national_id_front", "national_id_back"];

export const DOCUMENT_LABEL: Record<DocumentKind, string> = {
  national_id_front: "National ID (front)",
  national_id_back: "National ID (back)",
  logbook: "Logbook copy",
  kra_pin: "KRA PIN certificate",
  vehicle_photo: "Vehicle photo",
  income_proof: "Proof of income",
  other: "Other document",
};

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENTS_PER_BORROWER = 30;

const SIGNATURES: Array<{ mime: string; test: (b: Buffer) => boolean }> = [
  { mime: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/webp", test: (b) => b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP" },
  { mime: "application/pdf", test: (b) => b.subarray(0, 5).toString("ascii") === "%PDF-" },
];

/**
 * Decode and check an upload. The type is taken from the file's own bytes, never
 * from the name or the browser's claim, so a renamed script cannot be stored as a photo.
 */
export function decodeUpload(input: { fileName: string; mimeType: string; dataBase64: string }) {
  const b64 = input.dataBase64.replace(/^data:[^;]+;base64,/, "").replace(/\s/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) throw badRequest("The file could not be read. Try choosing it again.");
  const data = Buffer.from(b64, "base64");
  if (data.length === 0) throw badRequest("The file is empty");
  if (data.length > MAX_DOCUMENT_BYTES) throw badRequest("Files must be 5 MB or smaller. Take the photo again at a lower resolution.");
  const sig = SIGNATURES.find((s) => s.test(data));
  if (!sig) throw badRequest("Upload a photo (JPG, PNG or WebP) or a PDF");
  const fileName = (input.fileName || "document").replace(/[^\w.\- ()]/g, "_").slice(-120) || "document";
  return { data, mimeType: sig.mime, fileName, sizeBytes: data.length };
}

export async function userNames(ids: Array<number | null | undefined>) {
  const wanted = [...new Set(ids.filter((x): x is number => typeof x === "number"))];
  const map = new Map<number, { name: string; role: string }>();
  if (!wanted.length) return map;
  const rows = await db
    .select({ id: usersTable.id, name: usersTable.fullName, role: usersTable.role })
    .from(usersTable)
    .where(inArray(usersTable.id, wanted));
  for (const r of rows) map.set(r.id, { name: r.name, role: r.role });
  return map;
}

type Names = Map<number, { name: string; role: string }>;

export function formatDocument(d: Omit<DocumentRecord, "data">, names: Names) {
  const uploader = d.uploadedById ? names.get(d.uploadedById) : undefined;
  return {
    id: d.id,
    customerId: d.customerId,
    vehicleId: d.vehicleId,
    kind: d.kind as DocumentKind,
    fileName: d.fileName,
    mimeType: d.mimeType,
    sizeBytes: d.sizeBytes,
    status: d.status as "pending" | "accepted" | "rejected",
    reviewNote: d.reviewNote,
    reviewedByName: d.reviewedById ? (names.get(d.reviewedById)?.name ?? null) : null,
    reviewedAt: d.reviewedAt ? d.reviewedAt.toISOString() : null,
    uploadedByName: uploader?.name ?? null,
    uploadedByBorrower: uploader?.role === "borrower",
    createdAt: d.createdAt.toISOString(),
  };
}

export function formatContact(c: ContactRecord, names: Names, forBorrower = false) {
  const author = c.createdById ? names.get(c.createdById) : undefined;
  return {
    id: c.id,
    customerId: c.customerId,
    kind: c.kind as "call" | "sms" | "whatsapp" | "email" | "visit" | "note" | "message",
    direction: c.direction as "outbound" | "inbound" | "internal",
    body: c.body,
    outcome: c.outcome,
    visibleToBorrower: c.visibleToBorrower,
    // Borrowers see the branch, not individual staff names.
    createdByName: forBorrower && c.direction === "outbound" ? "DriveVault" : (author?.name ?? null),
    createdAt: c.createdAt.toISOString(),
    readAt: c.readAt ? c.readAt.toISOString() : null,
  };
}

/** Document metadata without the file bytes. */
export const documentMeta = {
  id: documentsTable.id,
  customerId: documentsTable.customerId,
  vehicleId: documentsTable.vehicleId,
  kind: documentsTable.kind,
  fileName: documentsTable.fileName,
  mimeType: documentsTable.mimeType,
  sizeBytes: documentsTable.sizeBytes,
  status: documentsTable.status,
  reviewNote: documentsTable.reviewNote,
  reviewedById: documentsTable.reviewedById,
  reviewedAt: documentsTable.reviewedAt,
  uploadedById: documentsTable.uploadedById,
  createdAt: documentsTable.createdAt,
};

export async function loadOnboarding(customerId: number, forBorrower = false) {
  const docs = await db.select(documentMeta).from(documentsTable).where(eq(documentsTable.customerId, customerId)).orderBy(desc(documentsTable.createdAt));
  const contacts = await db
    .select()
    .from(contactsTable)
    .where(forBorrower ? and(eq(contactsTable.customerId, customerId), eq(contactsTable.visibleToBorrower, true)) : eq(contactsTable.customerId, customerId))
    .orderBy(desc(contactsTable.createdAt));
  const names = await userNames([...docs.flatMap((d) => [d.uploadedById, d.reviewedById]), ...contacts.map((c) => c.createdById)]);
  const accepted = new Set(docs.filter((d) => d.status === "accepted").map((d) => d.kind));
  return {
    documents: docs.map((d) => formatDocument(d, names)),
    contacts: contacts.map((c) => formatContact(c, names, forBorrower)),
    missingDocuments: REQUIRED_DOCUMENTS.filter((k) => !accepted.has(k)),
    acceptedKinds: accepted,
  };
}

/** Mark the other side's messages as read when someone opens the conversation. */
export async function markMessagesRead(customerId: number, direction: "inbound" | "outbound") {
  await db
    .update(contactsTable)
    .set({ readAt: new Date() })
    .where(and(eq(contactsTable.customerId, customerId), eq(contactsTable.direction, direction), eq(contactsTable.kind, "message"), isNull(contactsTable.readAt)));
}

export async function missingKycDocuments(customerId: number): Promise<string[]> {
  const docs = await db
    .select({ kind: documentsTable.kind })
    .from(documentsTable)
    .where(and(eq(documentsTable.customerId, customerId), eq(documentsTable.status, "accepted")));
  const have = new Set(docs.map((d) => d.kind));
  return KYC_DOCUMENTS.filter((k) => !have.has(k)).map((k) => DOCUMENT_LABEL[k]);
}

/**
 * The portal chat with one borrower, oldest first. Reading it never marks
 * anything read: that happens only when the person actually opens the chat.
 */
export async function loadThread(customerId: number, forBorrower: boolean) {
  const rows = await db
    .select()
    .from(contactsTable)
    .where(and(eq(contactsTable.customerId, customerId), eq(contactsTable.kind, "message")))
    .orderBy(asc(contactsTable.createdAt), asc(contactsTable.id));
  const names = await userNames(rows.map((r) => r.createdById));
  const theirs = forBorrower ? "outbound" : "inbound";
  return {
    messages: rows.map((r) => formatContact(r, names, forBorrower)),
    unread: rows.filter((r) => r.direction === theirs && !r.readAt).length,
  };
}
