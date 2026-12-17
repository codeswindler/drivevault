import { useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { motion } from "framer-motion";
import { LayoutGrid, Users, FileText, Car, Wallet, Menu, X, BarChart3, History, UserCog, Settings2, LogOut, KeyRound, MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { BackToTop } from "@/components/back-to-top";
import { BorrowerChatWidget } from "@/components/chat";
import { useGetMyPortal, getGetMyPortalQueryKey } from "@workspace/api-client-react";
import { useAuth, ROLE_LABEL } from "@/lib/auth";
import { initials } from "@/lib/format";
import { useGetSettings, useGetDashboardSummary, getGetDashboardSummaryQueryKey } from "@workspace/api-client-react";

function Logo({ light }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="relative h-9 w-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 grid place-items-center text-white shadow-md shadow-blue-600/25">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path d="M12 4v5M12 15v5M4 12h5M15 12h5" />
        </svg>
      </div>
      <div className="leading-none">
        <div className={cn("font-display text-lg font-bold tracking-tight", light ? "text-white" : "text-ink")}>DriveVault</div>
        <div className={cn("text-[9px] uppercase tracking-[0.22em] mt-1 font-medium", light ? "text-slate-400" : "text-muted-foreground")}>Logbook Finance · Nairobi</div>
      </div>
    </div>
  );
}

type BadgeKey = "borrowers" | "loans" | "vault" | "payments";
type NavItem = { href: string; label: string; icon: typeof LayoutGrid; who: "staff" | "approver" | "admin"; group: string; badge?: BadgeKey; perm?: string };
const NAV: NavItem[] = [
  { href: "/", label: "Overview", icon: LayoutGrid, who: "staff", group: "Lending" },
  { href: "/customers", label: "Borrowers", icon: Users, who: "staff", group: "Lending", badge: "borrowers" },
  { href: "/loans", label: "Loan book", icon: FileText, who: "staff", group: "Lending", badge: "loans" },
  { href: "/vehicles", label: "Logbook vault", icon: Car, who: "staff", group: "Lending", badge: "vault" },
  { href: "/payments", label: "Repayments", icon: Wallet, who: "staff", group: "Lending", badge: "payments" },
  { href: "/reports", label: "Reports", icon: BarChart3, who: "staff", perm: "reports.view", group: "Insight" },
  { href: "/audit", label: "Audit trail", icon: History, who: "approver", perm: "audit.view", group: "Insight" },
  { href: "/staff", label: "Staff & permissions", icon: UserCog, who: "admin", perm: "staff.manage", group: "Admin" },
  { href: "/settings", label: "Lending policy", icon: Settings2, who: "admin", perm: "settings.manage", group: "Admin" },
];

function UserCard({ light }: { light?: boolean }) {
  const { user, signOut } = useAuth();
  if (!user) return null;
  return (
    <div className={cn("rounded-2xl p-3", light ? "bg-white/5 ring-1 ring-white/10" : "bg-white ring-1 ring-border")}>
      <div className="flex items-center gap-3">
        <div className={cn("h-9 w-9 shrink-0 rounded-full grid place-items-center text-xs font-semibold", light ? "bg-parchment/10 text-brass" : "bg-primary/10 text-primary")}>{initials(user.fullName)}</div>
        <div className="text-xs leading-tight min-w-0">
          <div data-testid="text-current-user" className={cn("font-semibold truncate", light ? "text-parchment" : "text-ink")}>{user.fullName}</div>
          <div className={light ? "text-parchment/50" : "text-muted-foreground"}>{ROLE_LABEL[user.role]}</div>
        </div>
      </div>
      <div className="flex gap-1 mt-3">
        <Link href="/account" data-testid="link-account" className={cn("flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold transition-colors", light ? "text-parchment/70 hover:bg-white/10 hover:text-parchment" : "text-slate-600 hover:bg-slate-100")}>
          <KeyRound className="h-3 w-3" /> Password
        </Link>
        <button data-testid="button-sign-out" onClick={signOut} className={cn("flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold transition-colors", light ? "text-parchment/70 hover:bg-white/10 hover:text-parchment" : "text-slate-600 hover:bg-slate-100")}>
          <LogOut className="h-3 w-3" /> Sign out
        </button>
      </div>
    </div>
  );
}

export function AdminLayout({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  const [open, setOpen] = useState(false);
  const { can } = useAuth();
  const settings = useGetSettings();
  const summary = useGetDashboardSummary({ query: { queryKey: getGetDashboardSummaryQueryKey(), staleTime: 15_000, refetchInterval: 20_000 } });
  const s = summary.data;
  const badges: Record<BadgeKey, number> = {
    borrowers: (s?.newSignupsCount ?? 0) + (s?.unreadMessagesCount ?? 0),
    loans: s?.pendingApplicationsCount ?? 0,
    vault: s?.logbooksAwaitingVerification ?? 0,
    payments: s?.pendingPaymentsCount ?? 0,
  };
  const items = NAV.filter((n) => !n.perm || can(n.perm));
  const groups = [...new Set(items.map((n) => n.group))];
  const isActive = (h: string) => (h === "/" ? loc === "/" : loc.startsWith(h));
  const nav = (
    <nav className="space-y-5">
      {groups.map((g) => (
        <div key={g}>
          <div className="text-[10px] uppercase tracking-[0.24em] text-parchment/35 mb-2 px-3">{g}</div>
          <div className="space-y-0.5">
            {items.filter((n) => n.group === g).map((n) => {
              const count = n.badge ? badges[n.badge] : 0;
              return (
                <Link key={n.href} href={n.href} onClick={() => setOpen(false)} data-testid={`link-nav-${n.label.toLowerCase().replace(/\s/g, "-")}`} className={cn("group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors", isActive(n.href) ? "text-parchment" : "text-sidebar-foreground/60 hover:text-parchment")}>
                  {isActive(n.href) && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-xl bg-gradient-to-r from-blue-600/30 to-sidebar-accent ring-1 ring-white/5" transition={{ type: "spring", stiffness: 400, damping: 34 }} />}
                  {isActive(n.href) && <motion.span layoutId="nav-bar" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-brass" />}
                  <n.icon className="relative h-4 w-4 transition-transform group-hover:scale-110" />
                  <span className="relative flex-1">{n.label}</span>
                  {count > 0 && <span data-testid={`badge-nav-${n.badge}`} className="relative min-w-5 rounded-full bg-amber-400 px-1.5 text-center text-[10px] font-bold leading-5 text-slate-900">{count}</span>}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
  return (
    <div className="min-h-[100dvh] flex app-canvas">
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-sidebar text-sidebar-foreground sticky top-0 h-[100dvh] p-5 vault-grid">
        <Logo light />
        <div className="mt-8 flex-1 overflow-y-auto -mx-1 px-1">{nav}</div>
        <div className="pt-6"><UserCard light /></div>
      </aside>
      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-30 backdrop-blur-md bg-white/70 border-b border-border/60">
          <div className="flex items-center justify-between gap-3 px-4 md:px-8 h-16">
            <div className="flex items-center gap-3 lg:hidden">
              <button data-testid="button-menu" onClick={() => setOpen(true)} className="p-2 -ml-2"><Menu className="h-5 w-5" /></button>
              <Logo />
            </div>
            <div className="hidden lg:flex items-center gap-2 text-xs text-muted-foreground">
              {settings.data && (
                <>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 ring-1 ring-emerald-600/15"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{settings.data.branchName}</span>
                  <span className="font-num rounded-full bg-white px-2.5 py-1 ring-1 ring-border">Paybill {settings.data.paybillNumber}</span>
                  {(summary.data?.unreadMessagesCount ?? 0) > 0 && (
                    <Link href="/customers?show=unread" data-testid="link-unread-chats" className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-2.5 py-1 font-semibold text-white shadow-sm shadow-blue-600/30 hover:bg-blue-700">
                      <MessageCircle className="h-3.5 w-3.5" />{summary.data!.unreadMessagesCount} unread message{summary.data!.unreadMessagesCount === 1 ? "" : "s"}
                    </Link>
                  )}
                </>
              )}
            </div>
            <div className="text-xs text-muted-foreground hidden sm:block">{new Date().toLocaleDateString("en-KE", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</div>
          </div>
        </header>
        {open && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <button type="button" aria-label="Close menu" className="absolute inset-0 bg-ink/50 cursor-default" onClick={() => setOpen(false)} />
            <motion.aside initial={{ x: -280 }} animate={{ x: 0 }} className="absolute left-0 top-0 bottom-0 w-64 bg-sidebar p-5 overflow-y-auto">
              <div className="flex justify-between items-center mb-8"><Logo light /><button onClick={() => setOpen(false)} className="text-parchment"><X className="h-5 w-5" /></button></div>
              {nav}
              <div className="mt-6"><UserCard light /></div>
            </motion.aside>
          </div>
        )}
        <main className="px-4 md:px-8 py-8 pb-24 max-w-[1400px] mx-auto">{children}</main>
        <BackToTop />
      </div>
    </div>
  );
}

export function PortalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-[100dvh] bg-[radial-gradient(ellipse_at_top,hsl(217_91%_95%),hsl(var(--background))_56%)]">
      <header className="sticky top-0 z-30 backdrop-blur-md bg-white/80 border-b border-border/70">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3 px-4 md:px-8 h-16">
          <Logo />
          <PortalUser />
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-4 md:px-8 py-8 pb-28">{children}</main>
      <PortalChat />
      <BackToTop aboveChat />
    </div>
  );
}

function PortalChat() {
  const { user } = useAuth();
  const { data } = useGetMyPortal({ query: { queryKey: getGetMyPortalQueryKey(), enabled: user?.role === "borrower" && !user.mustChangePassword } });
  if (user?.role !== "borrower" || user.mustChangePassword) return null;
  return <BorrowerChatWidget branchName={data?.branchName ?? "DriveVault"} />;
}

function PortalUser() {
  const { user, signOut } = useAuth();
  if (!user) return null;
  return (
    <div className="flex items-center gap-2">
      <div className="hidden sm:block text-right text-xs leading-tight">
        <div data-testid="text-current-user" className="font-semibold text-ink">{user.fullName}</div>
        <Link href="/account" className="text-muted-foreground hover:text-primary">Change password</Link>
      </div>
      <Link href="/account" aria-label="Change password" className="sm:hidden inline-flex items-center rounded-full border border-border bg-white p-2 text-slate-700"><KeyRound className="h-3.5 w-3.5" /></Link>
      <button data-testid="button-sign-out" onClick={signOut} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
        <LogOut className="h-3.5 w-3.5" /> Sign out
      </button>
    </div>
  );
}
