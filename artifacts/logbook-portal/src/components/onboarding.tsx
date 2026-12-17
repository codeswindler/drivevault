import { useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  Camera, Check, CheckCircle2, CircleDashed, FileText, Loader2, Mail, MessageCircle, MessageSquare, Phone, Send,
  StickyNote, Trash2, Upload, MapPin, X, Clock, ShieldCheck, Car, BadgeCheck, Gavel, UserRound,
} from "lucide-react";
import {
  useUploadMyDocument,
  useDeleteMyDocument,
  useReviewDocument,
  useUploadCustomerDocument,
  useLogCustomerContact,
  useSendMyMessage,
  type Document,
  type DocumentKind,
  type ContactEntry,
  type ContactKind,
  type ContactInputOutcome,
  type Customer,
  type Vehicle,
  type LoanWithDetails,
} from "@workspace/api-client-react";
import { Pill, inputCls } from "@/components/kit";
import { useAuth, errMsg } from "@/lib/auth";
import { ago, fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";

export const DOC_LABEL: Record<DocumentKind, string> = {
  national_id_front: "National ID (front)",
  national_id_back: "National ID (back)",
  logbook: "Logbook copy",
  kra_pin: "KRA PIN certificate",
  vehicle_photo: "Vehicle photo",
  income_proof: "Proof of income",
  other: "Other document",
};
const DOC_HINT: Record<DocumentKind, string> = {
  national_id_front: "Photo side, all four corners in view",
  national_id_back: "The side with the fingerprint",
  logbook: "The page with your name and chassis number",
  kra_pin: "PDF from iTax or a photo",
  vehicle_photo: "Front three-quarter view, plate visible",
  income_proof: "Bank or M-Pesa statement, payslip",
  other: "Anything else we asked for",
};
const REQUIRED: DocumentKind[] = ["national_id_front", "national_id_back", "logbook"];
const OPTIONAL: DocumentKind[] = ["kra_pin", "vehicle_photo", "income_proof"];
const DOC_STATUS = {
  pending: { label: "Awaiting check", tone: "warn" as const },
  accepted: { label: "Accepted", tone: "ok" as const },
  rejected: { label: "Rejected", tone: "bad" as const },
};
export const fileUrl = (id: number) => `/api/documents/${id}/file`;

/** Read a file as base64, shrinking large phone photos so uploads stay under the 5 MB limit. */
async function toBase64(file: File): Promise<{ data: string; mime: string; name: string }> {
  const readRaw = () =>
    new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(",")[1] ?? "");
      r.onerror = () => rej(new Error("Could not read the file"));
      r.readAsDataURL(file);
    });
  if (!file.type.startsWith("image/") || file.size < 1_500_000) return { data: await readRaw(), mime: file.type || "application/octet-stream", name: file.name };
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob: Blob = await new Promise((res) => canvas.toBlob((b) => res(b!), "image/jpeg", 0.85));
  const f2 = new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  return toBase64(f2);
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "") !== "/api/auth/me" });
}

/* ------------------------------------------------------------------ documents */

export function DocumentsPanel({ documents, mode, customerId, vehicles = [] }: { documents: Document[]; mode: "borrower" | "staff" | "preview"; customerId?: number; vehicles?: Vehicle[] }) {
  const latest = (k: DocumentKind) => documents.find((d) => d.kind === k);
  const extras = documents.filter((d) => !REQUIRED.includes(d.kind) && !OPTIONAL.includes(d.kind));
  const done = REQUIRED.filter((k) => latest(k)?.status === "accepted").length;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="flex-1 h-2 rounded-full bg-slate-200/80 overflow-hidden">
          <motion.div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400" initial={{ width: 0 }} animate={{ width: `${(done / REQUIRED.length) * 100}%` }} />
        </div>
        <span className="text-xs font-semibold text-slate-600 font-num">{done}/{REQUIRED.length} required accepted</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {REQUIRED.map((k) => <DocSlot key={k} kind={k} doc={latest(k)} required mode={mode} customerId={customerId} vehicleId={k === "logbook" ? vehicles[0]?.id : undefined} />)}
        {OPTIONAL.map((k) => <DocSlot key={k} kind={k} doc={latest(k)} mode={mode} customerId={customerId} vehicleId={k === "vehicle_photo" ? vehicles[0]?.id : undefined} />)}
        {extras.map((d) => <DocSlot key={d.id} kind={d.kind} doc={d} mode={mode} customerId={customerId} />)}
      </div>
      {documents.length > 0 && <DocumentHistory documents={documents} />}
    </div>
  );
}

function DocumentHistory({ documents }: { documents: Document[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(!open)} className="text-xs font-semibold text-primary hover:underline">{open ? "Hide" : "Show"} all {documents.length} uploads</button>
      {open && (
        <ul className="mt-2 divide-y rounded-xl border bg-white text-xs">
          {documents.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-3 py-2">
              <FileText className="h-3.5 w-3.5 text-slate-400" />
              <a href={fileUrl(d.id)} target="_blank" rel="noreferrer" className="font-medium text-slate-800 hover:text-primary truncate">{DOC_LABEL[d.kind]} · {d.fileName}</a>
              <span className="ml-auto text-slate-500 whitespace-nowrap">{d.uploadedByBorrower ? "Borrower" : d.uploadedByName ?? "Staff"} · {fmtDate(d.createdAt, "d MMM, HH:mm")}</span>
              <Pill tone={DOC_STATUS[d.status].tone}>{DOC_STATUS[d.status].label}</Pill>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DocSlot({ kind, doc, required, mode, customerId, vehicleId }: { kind: DocumentKind; doc?: Document; required?: boolean; mode: "borrower" | "staff" | "preview"; customerId?: number; vehicleId?: number }) {
  const { user, can } = useAuth();
  const { toast } = useToast();
  const refresh = useInvalidate();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const uploadMine = useUploadMyDocument();
  const uploadStaff = useUploadCustomerDocument();
  const remove = useDeleteMyDocument();
  const review = useReviewDocument();
  const isImage = doc?.mimeType.startsWith("image/");
  const canUpload = mode === "borrower" ? !doc || doc.status !== "accepted" : mode === "staff";
  const canReview = mode === "staff" && doc?.status === "pending" && can("documents.review") && (doc.uploadedByName !== user?.fullName || user?.role === "admin");

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const { data, mime, name } = await toBase64(file);
      const body = { kind, fileName: name, mimeType: mime, dataBase64: data, ...(vehicleId ? { vehicleId } : {}) };
      if (mode === "borrower") await uploadMine.mutateAsync({ data: body });
      else await uploadStaff.mutateAsync({ id: customerId!, data: body });
      toast({ title: `${DOC_LABEL[kind]} uploaded`, description: mode === "borrower" ? "We'll check it and let you know." : undefined });
      refresh();
    } catch (e) {
      toast({ title: "Upload failed", description: errMsg(e), variant: "destructive" });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  const decide = (status: "accepted" | "rejected") =>
    review.mutate(
      { id: doc!.id, data: { status, ...(status === "rejected" ? { note } : {}) } },
      {
        onSuccess: () => { toast({ title: status === "accepted" ? "Document accepted" : "Document rejected; the borrower has been told why" }); setRejecting(false); setNote(""); refresh(); },
        onError: (e) => toast({ title: "Could not save", description: errMsg(e), variant: "destructive" }),
      },
    );

  return (
    <div data-testid={`doc-slot-${kind}`} className={cn("relative overflow-hidden rounded-2xl border bg-white transition-colors", doc?.status === "rejected" ? "border-rose-200" : doc?.status === "accepted" ? "border-emerald-200" : doc ? "border-amber-200" : "border-dashed border-slate-300")}>
      <div className="relative h-28 bg-slate-50 grid place-items-center overflow-hidden">
        {doc ? (
          <a href={fileUrl(doc.id)} target="_blank" rel="noreferrer" className="absolute inset-0 grid place-items-center group" aria-label={`Open ${DOC_LABEL[kind]}`}>
            {isImage ? <img src={fileUrl(doc.id)} alt="" loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-105" /> : <FileText className="h-9 w-9 text-slate-400" />}
            <span className="absolute bottom-1.5 right-1.5 rounded-md bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-semibold text-white opacity-0 group-hover:opacity-100">Open</span>
          </a>
        ) : (
          <div className="text-center px-4">
            <Camera className="mx-auto h-6 w-6 text-slate-300" />
            <div className="mt-1 text-[11px] text-slate-400">{DOC_HINT[kind]}</div>
          </div>
        )}
        {required && !doc && <span className="absolute left-2 top-2 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">Required</span>}
        {doc && <span className="absolute left-2 top-2 pointer-events-none"><Pill tone={DOC_STATUS[doc.status].tone} testId={`pill-doc-${kind}`}>{DOC_STATUS[doc.status].label}</Pill></span>}
      </div>
      <div className="p-3 space-y-2">
        <div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink leading-snug">{DOC_LABEL[kind]}</div>
            <div className="text-[11px] text-slate-500">
              {doc ? `${doc.uploadedByBorrower ? "Uploaded by borrower" : `By ${doc.uploadedByName ?? "staff"}`} · ${ago(doc.createdAt)}` : required ? "Not uploaded yet" : "Optional"}
            </div>
          </div>
        </div>
        {doc?.status === "rejected" && doc.reviewNote && <div className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800">{doc.reviewNote}</div>}
        {doc?.status === "accepted" && doc.reviewedByName && <div className="text-[11px] text-emerald-700 flex items-center gap-1"><BadgeCheck className="h-3 w-3" />Checked by {doc.reviewedByName}</div>}

        {canReview && !rejecting && (
          <div className="flex gap-2">
            <button data-testid={`button-accept-${kind}`} onClick={() => decide("accepted")} disabled={review.isPending} className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"><Check className="h-3.5 w-3.5" />Accept</button>
            <button data-testid={`button-reject-${kind}`} onClick={() => setRejecting(true)} className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-rose-200 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"><X className="h-3.5 w-3.5" />Reject</button>
          </div>
        )}
        {mode === "staff" && doc?.status === "pending" && !canReview && <div className="text-[11px] text-slate-500">You uploaded this. A colleague must check it.</div>}
        {rejecting && (
          <div className="space-y-2">
            <input autoFocus data-testid={`input-reject-note-${kind}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What should the borrower fix?" className={cn(inputCls, "h-8 text-xs")} />
            <div className="flex gap-2">
              <button onClick={() => decide("rejected")} disabled={!note.trim() || review.isPending} className="flex-1 rounded-lg bg-rose-600 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Reject and tell borrower</button>
              <button onClick={() => setRejecting(false)} className="rounded-lg px-2 text-xs text-slate-500">Cancel</button>
            </div>
          </div>
        )}
        {canUpload && (
          <div className="flex gap-2">
            <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture={kind === "vehicle_photo" ? "environment" : undefined} className="hidden" onChange={(e) => pick(e.target.files?.[0])} data-testid={`input-file-${kind}`} />
            <button data-testid={`button-upload-${kind}`} disabled={busy} onClick={() => input.current?.click()} className={cn("flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors", doc ? "border border-slate-200 text-slate-700 hover:bg-slate-50" : "bg-primary text-white hover:bg-primary/90")}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}{doc ? "Replace" : "Upload"}
            </button>
            {mode === "borrower" && doc && doc.status !== "accepted" && (
              <button aria-label="Remove" onClick={() => remove.mutate({ id: doc.id }, { onSuccess: refresh, onError: (e) => toast({ title: errMsg(e), variant: "destructive" }) })} className="rounded-lg border border-slate-200 px-2 text-slate-500 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------- application tracker */

type Step = { label: string; body: string; state: "done" | "now" | "todo" | "bad"; icon: typeof Check };

/** Where a borrower's application stands, from sign-up to decision. */
export function ApplicationTracker({ customer, vehicles, loans, documents, missingDocuments, supportPhone }: { customer: Customer; vehicles: Vehicle[]; loans: LoanWithDetails[]; documents: Document[]; missingDocuments: DocumentKind[]; supportPhone: string }) {
  const app = loans.find((l) => l.status === "pending_approval") ?? loans.find((l) => l.status === "declined");
  const vehicle = vehicles.find((v) => v.id === app?.vehicleId) ?? vehicles[0];
  const uploadedRequired = REQUIRED.filter((k) => documents.some((d) => d.kind === k && d.status !== "rejected")).length;
  const rejected = documents.some((d) => d.status === "rejected" && !documents.some((x) => x.kind === d.kind && x.status !== "rejected" && x.createdAt > d.createdAt));
  const inspected = !!vehicle && vehicle.valuationConfirmed && (vehicle.logbookCustodyStatus === "in_vault" || vehicle.logbookCustodyStatus === "under_lien");
  const steps: Step[] = [
    { label: "Account created", body: `Welcome, ${customer.fullName.split(" ")[0]}.`, state: "done", icon: UserRound },
    {
      label: "Documents",
      body: missingDocuments.length === 0 ? "All required documents accepted." : rejected ? "One needs to be uploaded again. See the note below." : uploadedRequired < REQUIRED.length ? `Upload ${REQUIRED.length - uploadedRequired} more below.` : "Uploaded. We're checking them.",
      state: missingDocuments.length === 0 ? "done" : rejected ? "bad" : "now",
      icon: FileText,
    },
    {
      label: "Vehicle inspection",
      body: inspected ? "Valued and logbook lodged in our vault." : "We'll call to book a time. Bring the car and the original logbook.",
      state: inspected ? "done" : missingDocuments.length === 0 ? "now" : "todo",
      icon: Car,
    },
    { label: "Identity verified", body: customer.kycStatus === "verified" ? "KYC complete." : customer.kycStatus === "flagged" ? `Please call ${supportPhone}.` : "Done by a credit manager after the checks.", state: customer.kycStatus === "verified" ? "done" : customer.kycStatus === "flagged" ? "bad" : "todo", icon: ShieldCheck },
    {
      label: "Decision",
      body: !app ? "Apply from this page when you're ready." : app.status === "declined" ? `Not approved${app.decisionReason ? `: ${app.decisionReason}` : ""}.` : `${app.loanNumber} for KES ${app.principalAmount.toLocaleString("en-KE")} is with our credit team.`,
      state: app?.status === "declined" ? "bad" : app && customer.kycStatus === "verified" && inspected ? "now" : "todo",
      icon: Gavel,
    },
  ];
  return (
    <div data-testid="application-tracker" className="rounded-3xl border border-blue-200/70 bg-white p-5 md:p-6 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] font-semibold text-primary">Your application</div>
          <div className="font-display text-xl text-ink mt-0.5">{steps.filter((s) => s.state === "done").length} of {steps.length} steps complete</div>
        </div>
        <Clock className="h-5 w-5 text-slate-300" />
      </div>
      <ol className="mt-5 grid gap-3 md:grid-cols-5">
        {steps.map((s, i) => (
          <li key={s.label} className="relative">
            {i < steps.length - 1 && <div className={cn("hidden md:block absolute left-9 right-0 top-4 h-0.5", s.state === "done" ? "bg-emerald-400" : "bg-slate-200")} />}
            <div className={cn("relative z-10 grid h-8 w-8 place-items-center rounded-full ring-4 ring-white", s.state === "done" ? "bg-emerald-500 text-white" : s.state === "now" ? "bg-blue-600 text-white" : s.state === "bad" ? "bg-rose-500 text-white" : "bg-slate-100 text-slate-400")}>
              {s.state === "done" ? <Check className="h-4 w-4" /> : s.state === "todo" ? <CircleDashed className="h-4 w-4" /> : <s.icon className="h-4 w-4" />}
            </div>
            <div className="mt-2 text-sm font-semibold text-ink">{s.label}</div>
            <div className="text-xs text-slate-500 mt-0.5">{s.body}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ messages */

export function MessagesPanel({ messages, disabled }: { messages: ContactEntry[]; disabled?: boolean }) {
  const [text, setText] = useState("");
  const send = useSendMyMessage();
  const refresh = useInvalidate();
  const { toast } = useToast();
  const submit = () =>
    send.mutate({ data: { body: text } }, { onSuccess: () => { setText(""); refresh(); }, onError: (e) => toast({ title: errMsg(e), variant: "destructive" }) });
  return (
    <div className="flex flex-col">
      <div className="max-h-80 overflow-y-auto space-y-3 px-5 pb-3" data-testid="list-messages">
        {messages.length === 0 && <div className="text-sm text-muted-foreground py-6 text-center">No messages yet. Ask us anything about your loan or application.</div>}
        {messages.map((m) => {
          const mine = m.direction === "inbound";
          return (
            <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[80%] rounded-2xl px-3.5 py-2 text-sm shadow-sm", mine ? "bg-primary text-white rounded-br-sm" : "bg-slate-100 text-slate-800 rounded-bl-sm")}>
                <div className="whitespace-pre-wrap">{m.body}</div>
                <div className={cn("mt-1 text-[10px]", mine ? "text-white/70" : "text-slate-500")}>{mine ? "You" : m.createdByName ?? "DriveVault"} · {fmtDate(m.createdAt, "d MMM, HH:mm")}</div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex gap-2 border-t px-5 py-3">
        <input data-testid="input-message" disabled={disabled} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && text.trim() && submit()} placeholder={disabled ? "Messaging is off in preview" : "Write a message to the branch"} className={inputCls} />
        <button data-testid="button-send-message" disabled={disabled || !text.trim() || send.isPending} onClick={submit} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-white disabled:opacity-50">
          {send.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Send
        </button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- contact log */

const CONTACT_META: Record<ContactKind, { label: string; icon: typeof Phone; cls: string }> = {
  call: { label: "Call", icon: Phone, cls: "bg-blue-100 text-blue-700" },
  sms: { label: "SMS", icon: MessageSquare, cls: "bg-violet-100 text-violet-700" },
  whatsapp: { label: "WhatsApp", icon: MessageCircle, cls: "bg-emerald-100 text-emerald-700" },
  email: { label: "Email", icon: Mail, cls: "bg-sky-100 text-sky-700" },
  visit: { label: "Visit", icon: MapPin, cls: "bg-amber-100 text-amber-800" },
  note: { label: "Note", icon: StickyNote, cls: "bg-slate-200 text-slate-700" },
  message: { label: "Portal message", icon: Send, cls: "bg-indigo-100 text-indigo-700" },
};
const OUTCOME_LABEL: Record<ContactInputOutcome, string> = {
  reached: "Reached",
  no_answer: "No answer",
  call_back: "Call back",
  wrong_number: "Wrong number",
  promised_to_pay: "Promised to pay",
  visited: "Visited",
};

export function ContactLog({ customer, contacts, hasPortalLogin }: { customer: Customer; contacts: ContactEntry[]; hasPortalLogin: boolean }) {
  const [kind, setKind] = useState<ContactKind>("call");
  const [body, setBody] = useState("");
  const [outcome, setOutcome] = useState<ContactInputOutcome | "">("reached");
  const log = useLogCustomerContact();
  const refresh = useInvalidate();
  const { toast } = useToast();
  const phone = customer.phone.replace(/\s/g, "");
  const kinds: ContactKind[] = ["call", "sms", "whatsapp", "visit", "email", "note"];
  const withOutcome = kind === "call" || kind === "visit" || kind === "sms" || kind === "whatsapp" || kind === "email";
  const submit = () =>
    log.mutate(
      { id: customer.id, data: { kind, body, ...(withOutcome && outcome ? { outcome } : {}) } },
      {
        onSuccess: () => { setBody(""); toast({ title: kind === "message" ? "Message sent to the borrower's portal" : "Logged" }); refresh(); },
        onError: (e) => toast({ title: "Could not save", description: errMsg(e), variant: "destructive" }),
      },
    );
  return (
    <div className="px-5 pb-5 space-y-4">
      <div className="flex flex-wrap gap-2">
        <QuickLink href={`tel:${phone}`} icon={<Phone className="h-3.5 w-3.5" />} label="Call" testId="link-call" />
        <QuickLink href={`sms:${phone}`} icon={<MessageSquare className="h-3.5 w-3.5" />} label="SMS" />
        <QuickLink href={`https://wa.me/${phone.replace(/^\+/, "")}`} icon={<MessageCircle className="h-3.5 w-3.5" />} label="WhatsApp" external />
        <QuickLink href={`mailto:${customer.email}`} icon={<Mail className="h-3.5 w-3.5" />} label="Email" />
      </div>
      <div className="rounded-2xl border bg-slate-50/60 p-3 space-y-2">
        <div className="flex flex-wrap gap-1">
          {kinds.map((k) => {
            const M = CONTACT_META[k];
            return (
              <button key={k} type="button" data-testid={`chip-contact-${k}`} onClick={() => setKind(k)} className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors", kind === k ? "bg-primary text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-ink")}>
                <M.icon className="h-3 w-3" />{M.label}
              </button>
            );
          })}
        </div>
        <textarea data-testid="input-contact-body" value={body} onChange={(e) => setBody(e.target.value)} rows={2} placeholder={kind === "message" ? "Shown in the borrower's portal" : kind === "note" ? "Internal note, never shown to the borrower" : "What was said or agreed?"} className={cn(inputCls, "h-auto py-2 resize-none bg-white")} />
        <div className="flex flex-wrap items-center gap-2">
          {withOutcome && (
            <select value={outcome} onChange={(e) => setOutcome(e.target.value as ContactInputOutcome)} className={cn(inputCls, "h-8 w-auto text-xs bg-white")}>
              {(Object.keys(OUTCOME_LABEL) as ContactInputOutcome[]).map((o) => <option key={o} value={o}>{OUTCOME_LABEL[o]}</option>)}
            </select>
          )}
          <span className="text-[11px] text-slate-500">{kind === "message" ? "The borrower sees this." : "Staff only."}</span>
          <button data-testid="button-log-contact" disabled={!body.trim() || log.isPending} onClick={submit} className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
            {log.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : kind === "message" ? <Send className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}{kind === "message" ? "Send" : "Log it"}
          </button>
        </div>
      </div>
      {contacts.length === 0 ? (
        <div className="text-sm text-muted-foreground text-center py-4">No contact logged yet.</div>
      ) : (
        <ol className="relative space-y-4 before:absolute before:left-4 before:top-2 before:bottom-2 before:w-px before:bg-slate-200" data-testid="list-contacts">
          {contacts.map((c) => {
            const M = CONTACT_META[c.kind];
            const inbound = c.direction === "inbound";
            return (
              <li key={c.id} className="relative flex gap-3">
                <div className={cn("relative z-10 grid h-8 w-8 shrink-0 place-items-center rounded-full ring-4 ring-white", inbound ? "bg-primary text-white" : M.cls)}><M.icon className="h-3.5 w-3.5" /></div>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs">
                    <span className="font-semibold text-ink">{inbound ? `${customer.fullName.split(" ")[0]} wrote` : `${M.label}${c.kind === "message" ? " sent" : ""}`}</span>
                    {c.outcome && <Pill tone={c.outcome === "no_answer" || c.outcome === "wrong_number" ? "warn" : "ok"}>{OUTCOME_LABEL[c.outcome as ContactInputOutcome] ?? c.outcome}</Pill>}
                    <span className="text-slate-500">{inbound ? "" : c.createdByName ? `by ${c.createdByName} · ` : ""}{fmtDate(c.createdAt, "d MMM yyyy, HH:mm")}</span>
                  </div>
                  <div className={cn("mt-1 text-sm whitespace-pre-wrap rounded-xl px-3 py-2", inbound ? "bg-blue-50 text-blue-950" : "bg-white ring-1 ring-slate-200 text-slate-700")}>{c.body}</div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function QuickLink({ href, icon, label, external, testId }: { href: string; icon: ReactNode; label: string; external?: boolean; testId?: string }) {
  return (
    <a data-testid={testId} href={href} target={external ? "_blank" : undefined} rel={external ? "noreferrer" : undefined} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-primary hover:text-primary">
      {icon}{label}
    </a>
  );
}
