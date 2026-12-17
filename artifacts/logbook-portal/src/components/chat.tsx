import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { MessageCircle, X, Send, Loader2, CheckCheck, Check } from "lucide-react";
import {
  useGetMyMessages,
  getGetMyMessagesQueryKey,
  useMarkMyMessagesRead,
  useSendMyMessage,
  useGetCustomerMessages,
  getGetCustomerMessagesQueryKey,
  useMarkCustomerMessagesRead,
  useLogCustomerContact,
  type ContactEntry,
} from "@workspace/api-client-react";
import { fmtDate } from "@/lib/format";
import { errMsg } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

/** How often an open conversation checks for new messages. */
const LIVE_MS = 5_000;
const IDLE_MS = 15_000;

function dayLabel(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return fmtDate(iso, "EEEE d MMMM");
}

/** Chat bubbles, oldest at the top, newest at the bottom, with a composer. */
export function ChatThread({
  messages,
  viewer,
  onSend,
  sending,
  disabled,
  disabledText,
  placeholder,
  className,
}: {
  messages: ContactEntry[];
  viewer: "borrower" | "staff";
  onSend: (text: string, done: () => void) => void;
  sending: boolean;
  disabled?: boolean;
  disabledText?: string;
  placeholder: string;
  className?: string;
}) {
  const [text, setText] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const last = messages[messages.length - 1]?.id;
  // Scroll inside the chat only, never the page around it.
  useEffect(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [last]);
  const submit = () => { const t = text.trim(); if (t && !sending) onSend(t, () => setText("")); };
  let prevDay = "";
  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      <div ref={box} className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-2 bg-[linear-gradient(180deg,#f8fafc,#eef2ff40)]" data-testid="list-chat">
        {messages.length === 0 && (
          <div className="h-full grid place-items-center text-center text-sm text-slate-500 px-6 py-10">
            <div><MessageCircle className="h-8 w-8 mx-auto text-slate-300 mb-2" />{viewer === "borrower" ? "Ask us anything about your loan or application. We usually reply within working hours." : "No messages yet. Anything you send appears in the borrower's portal."}</div>
          </div>
        )}
        {messages.map((m) => {
          const mine = viewer === "borrower" ? m.direction === "inbound" : m.direction === "outbound";
          const day = dayLabel(m.createdAt);
          const showDay = day !== prevDay;
          prevDay = day;
          return (
            <div key={m.id}>
              {showDay && <div className="my-3 text-center"><span className="rounded-full bg-white px-3 py-0.5 text-[10px] font-semibold text-slate-500 shadow-sm ring-1 ring-slate-200">{day}</span></div>}
              <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={cn("flex", mine ? "justify-end" : "justify-start")} data-testid={`chat-msg-${m.id}`}>
                <div className={cn("max-w-[82%] rounded-2xl px-3.5 py-2 text-sm shadow-sm", mine ? "bg-primary text-white rounded-br-md" : "bg-white text-slate-800 ring-1 ring-slate-200 rounded-bl-md")}>
                  {!mine && <div className="text-[11px] font-semibold text-primary mb-0.5">{m.createdByName ?? (viewer === "borrower" ? "DriveVault" : "Borrower")}</div>}
                  <div className="whitespace-pre-wrap break-words">{m.body}</div>
                  <div className={cn("mt-1 flex items-center justify-end gap-1 text-[10px]", mine ? "text-white/75" : "text-slate-400")}>
                    {fmtDate(m.createdAt, "HH:mm")}
                    {mine && (m.readAt ? <CheckCheck className="h-3 w-3" aria-label="Read" /> : <Check className="h-3 w-3" aria-label="Sent" />)}
                  </div>
                </div>
              </motion.div>
            </div>
          );
        })}
      </div>
      <div className="flex items-end gap-2 border-t bg-white px-3 py-3">
        <textarea
          data-testid="input-chat"
          rows={1}
          disabled={disabled}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
          placeholder={disabled ? disabledText : placeholder}
          className="flex-1 resize-none max-h-32 rounded-2xl border border-input bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-primary focus:bg-white disabled:opacity-60"
        />
        <button data-testid="button-chat-send" aria-label="Send" disabled={disabled || !text.trim() || sending} onClick={submit} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary text-white shadow-md shadow-blue-600/25 disabled:opacity-40">
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}

/** Floating chat button for the borrower portal: unread badge, opens a chat panel, updates live. */
export function BorrowerChatWidget({ branchName, preview }: { branchName: string; preview?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const h = () => setOpen(true);
    window.addEventListener("drivevault:open-chat", h);
    return () => window.removeEventListener("drivevault:open-chat", h);
  }, []);
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data } = useGetMyMessages({ query: { queryKey: getGetMyMessagesQueryKey(), refetchInterval: open ? LIVE_MS : IDLE_MS, enabled: !preview } });
  const markRead = useMarkMyMessagesRead();
  const send = useSendMyMessage();
  const unread = data?.unread ?? 0;
  const refresh = () => qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("/api/me/") });

  useEffect(() => {
    if (open && unread > 0 && !markRead.isPending) markRead.mutate(undefined, { onSuccess: refresh });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, unread]);

  if (preview) return null;
  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            className="fixed z-50 inset-0 sm:inset-auto sm:bottom-24 sm:right-6 sm:h-[560px] sm:max-h-[calc(100vh-8rem)] sm:w-[380px] flex flex-col overflow-hidden bg-white sm:rounded-3xl shadow-2xl shadow-slate-900/25 ring-1 ring-slate-200"
            data-testid="panel-chat"
          >
            <div className="hero-vault text-white px-4 py-3 flex items-center gap-3">
              <div className="h-9 w-9 rounded-full bg-white/15 grid place-items-center"><MessageCircle className="h-4 w-4" /></div>
              <div className="flex-1 min-w-0"><div className="font-semibold truncate">{branchName}</div><div className="text-[11px] text-emerald-300 flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />Replies in working hours</div></div>
              <button aria-label="Close chat" data-testid="button-chat-close" onClick={() => setOpen(false)} className="rounded-full p-2 hover:bg-white/10"><X className="h-4 w-4" /></button>
            </div>
            <ChatThread
              className="flex-1"
              viewer="borrower"
              messages={data?.messages ?? []}
              sending={send.isPending}
              placeholder="Type a message"
              onSend={(body, done) => send.mutate({ data: { body } }, { onSuccess: () => { done(); refresh(); }, onError: (e) => toast({ title: errMsg(e), variant: "destructive" }) })}
            />
          </motion.div>
        )}
      </AnimatePresence>
      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        data-testid="button-chat-open"
        aria-label={open ? "Close chat" : unread ? `Chat, ${unread} unread` : "Chat with the branch"}
        onClick={() => setOpen(!open)}
        className={cn("fixed z-50 bottom-5 right-5 sm:bottom-6 sm:right-6 h-14 w-14 rounded-full bg-primary text-white grid place-items-center shadow-xl shadow-blue-600/40", open && "hidden sm:grid")}
      >
        {open ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
        {!open && unread > 0 && (
          <span data-testid="badge-chat-unread" className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-rose-500 text-[11px] font-bold grid place-items-center ring-2 ring-white">{unread}</span>
        )}
      </motion.button>
    </>
  );
}

/** Staff side of the same conversation, on the borrower's page. */
export function StaffChat({ customerId, hasPortalLogin, firstName }: { customerId: number; hasPortalLogin: boolean; firstName: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { data } = useGetCustomerMessages(customerId, { query: { queryKey: getGetCustomerMessagesQueryKey(customerId), refetchInterval: LIVE_MS } });
  const markRead = useMarkCustomerMessagesRead();
  const send = useLogCustomerContact();
  const unread = data?.unread ?? 0;
  const refresh = () => qc.invalidateQueries({ predicate: (q) => { const k = String(q.queryKey[0] ?? ""); return k.includes("/messages") || k.includes("/dashboard") || k.includes("/contacts") || k === `/api/customers/${customerId}` || k === "/api/customers"; } });

  useEffect(() => {
    if (unread > 0 && !markRead.isPending && document.visibilityState === "visible") markRead.mutate({ id: customerId }, { onSuccess: refresh });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread, customerId]);

  return (
    <ChatThread
      className="h-[460px]"
      viewer="staff"
      messages={data?.messages ?? []}
      sending={send.isPending}
      disabled={!hasPortalLogin}
      disabledText={`${firstName} has no portal login, so they would not see messages`}
      placeholder={`Message ${firstName} in their portal`}
      onSend={(body, done) => send.mutate({ id: customerId, data: { kind: "message", body } }, { onSuccess: () => { done(); refresh(); }, onError: (e) => toast({ title: errMsg(e), variant: "destructive" }) })}
    />
  );
}

export const openChat = () => window.dispatchEvent(new Event("drivevault:open-chat"));
