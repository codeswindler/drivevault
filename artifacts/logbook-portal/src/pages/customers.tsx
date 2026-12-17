import { useMemo, useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { Plus, Search, Pencil, Trash2, Users, ChevronRight, Globe, FileSearch, ShieldCheck, Wallet } from "lucide-react";
import { useListCustomers, useDeleteCustomer, type CustomerSummary, type KycStatus } from "@workspace/api-client-react";
import { StatTile, PageHeader, Panel, LoadingBlock, ErrorState, EmptyState, StatusPill, CreditScore, Chips, inputCls, useRefreshAll } from "@/components/kit";
import { StandingCell } from "@/components/standing";
import { CustomerDialog } from "@/components/dialogs";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { kes, initials, ago, KYC_STATUS } from "@/lib/format";
import { errMsg, useAuth } from "@/lib/auth";

type Filter = "all" | KycStatus | "signups" | "unread";

export default function Customers() {
  const [search, setSearch] = useState("");
  const [kyc, setKyc] = useState<Filter>(() => (new URLSearchParams(window.location.search).get("show") === "unread" ? "unread" : "all"));
  const params = useMemo(
    () => ({ search: search || undefined, kycStatus: kyc === "all" || kyc === "unread" ? undefined : kyc === "signups" ? ("pending" as const) : kyc, source: kyc === "signups" ? ("self_signup" as const) : undefined }),
    [search, kyc],
  );
  const { data, isLoading, isError, refetch } = useListCustomers(params);
  const { data: everyone } = useListCustomers();
  const [sort, setSort] = useState<"name" | "worst" | "best" | "application" | "owed">("name");
  const rank = { liability: 0, watch: 1, eligible: 2, no_history: 3 } as const;
  const sorted = useMemo(() => {
    const rows = (data ?? []).filter((c) => kyc !== "unread" || c.unreadMessages > 0);
    if (sort === "worst") rows.sort((a, b) => rank[a.repayment.verdict] - rank[b.repayment.verdict] || (a.repayment.score ?? 101) - (b.repayment.score ?? 101));
    if (sort === "best") rows.sort((a, b) => (b.repayment.score ?? -1) - (a.repayment.score ?? -1));
    if (sort === "application") rows.sort((a, b) => (a.repayment.verdict === "no_history" ? 0 : 1) - (b.repayment.verdict === "no_history" ? 0 : 1) || b.application.percent - a.application.percent);
    if (sort === "owed") rows.sort((a, b) => b.totalOutstanding - a.totalOutstanding);
    return rows;
  }, [data, sort, kyc]);
  const all = everyone ?? [];
  const signups = all.filter((c) => c.source === "self_signup" && c.kycStatus === "pending");
  const toReview = all.reduce((a, c) => a + c.documentsToReview, 0);
  const unread = all.reduce((a, c) => a + c.unreadMessages, 0);
  const verified = all.filter((c) => c.kycStatus === "verified").length;
  const exposure = all.reduce((a, c) => a + c.totalOutstanding, 0);
  const inArrears = all.filter((c) => c.arrearsAmount > 0).length;
  const [editing, setEditing] = useState<CustomerSummary | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [toDelete, setToDelete] = useState<CustomerSummary | null>(null);
  const del = useDeleteCustomer();
  const { can } = useAuth();
  const isAdmin = can("borrowers.delete");
  const refresh = useRefreshAll();
  const { toast } = useToast();

  return (
    <div>
      <PageHeader icon={<Users />} eyebrow="Borrower directory" title="Borrowers" sub="Every vehicle owner on the book: online sign-ups to review, KYC standing, credit score and exposure." actions={<Button data-testid="button-add-customer" onClick={() => setCreateOpen(true)} className="shadow-md shadow-blue-600/25"><Plus className="h-4 w-4 mr-1.5" />New borrower</Button>} />
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 mb-6">
        <StatTile testId="tile-signups" label="New online sign-ups" value={String(signups.length)} sub={signups.length ? "Waiting for review. Click to see them." : "Queue is clear"} icon={<Globe />} tone={signups.length ? "brass" : "ok"} onClick={() => setKyc(kyc === "signups" ? "all" : "signups")} active={kyc === "signups"} />
        <StatTile label="Documents to check" value={String(toReview)} sub={unread ? `${unread} unread message${unread === 1 ? "" : "s"} from borrowers` : "No unread messages"} icon={<FileSearch />} tone={toReview || unread ? "warn" : "ok"} delay={0.05} />
        <StatTile label="KYC verified" value={`${verified} / ${all.length}`} meter={all.length ? (verified / all.length) * 100 : 0} sub="Borrowers cleared to borrow" icon={<ShieldCheck />} tone="ok" delay={0.1} />
        <StatTile label="Owed by borrowers" value={kes(exposure, true)} sub={inArrears ? `${inArrears} borrower${inArrears === 1 ? "" : "s"} in arrears` : "Nobody in arrears"} icon={<Wallet />} tone={inArrears ? "bad" : "info"} delay={0.15} />
      </div>
      {kyc !== "signups" && signups.length > 0 && (
        <div className="mb-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="list-signups">
          {signups.slice(0, 3).map((c, i) => (
            <motion.div key={c.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
              <Link href={`/customers/${c.id}`} className="lift flex items-center gap-3 rounded-2xl border border-violet-200 bg-gradient-to-br from-white to-violet-50/70 p-4">
                <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white grid place-items-center text-sm font-semibold shrink-0">{initials(c.fullName)}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2"><span className="font-semibold text-ink truncate">{c.fullName}</span><span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700">New</span></div>
                  <div className="text-xs text-slate-500 truncate">{c.primaryVehicle ?? "No vehicle"} · joined {ago(c.createdAt)}</div>
                  <div className="mt-1 flex gap-2 text-[11px]">
                    {c.documentsToReview > 0 && <span className="text-amber-700 font-semibold">{c.documentsToReview} doc{c.documentsToReview === 1 ? "" : "s"} to check</span>}
                    {c.unreadMessages > 0 && <span className="text-blue-700 font-semibold">{c.unreadMessages} new message{c.unreadMessages === 1 ? "" : "s"}</span>}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </Link>
            </motion.div>
          ))}
        </div>
      )}
      <Panel>
        <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between p-4 border-b">
          <div className="relative md:w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input data-testid="input-search-customers" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, phone, ID or email" className={`${inputCls} pl-9`} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
          <select data-testid="select-sort-customers" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className={`${inputCls} h-9 w-auto text-sm`}>
            <option value="name">Sort: name</option>
            <option value="worst">Sort: riskiest first</option>
            <option value="best">Sort: best payers first</option>
            <option value="application">Sort: applications by progress</option>
            <option value="owed">Sort: most owed</option>
          </select>
          <Chips testPrefix="filter-kyc" value={kyc} onChange={setKyc} options={[{ value: "all", label: "All", count: all.length }, { value: "signups", label: "Online sign-ups", count: signups.length }, { value: "unread", label: "Unread messages", count: unread }, { value: "verified", label: "Verified" }, { value: "pending", label: "Pending" }, { value: "flagged", label: "Flagged" }]} />
          </div>
        </div>
        {isError ? <ErrorState onRetry={() => refetch()} /> : isLoading ? <LoadingBlock rows={6} /> : !data?.length ? (
          <EmptyState icon={<Users className="h-6 w-6" />} title="No borrowers match" body="Adjust the search or KYC filter, or onboard someone new." action={<Button onClick={() => setCreateOpen(true)}>New borrower</Button>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
                <th className="px-5 py-3 font-semibold">Borrower</th><th className="px-3 py-3 font-semibold">KYC</th><th className="px-3 py-3 font-semibold">Repayment / application</th><th className="px-3 py-3 font-semibold">Credit score</th><th className="px-3 py-3 font-semibold">Vehicles</th><th className="px-3 py-3 font-semibold text-right">Borrowed</th><th className="px-3 py-3 font-semibold text-right">Outstanding</th><th className="px-5 py-3" />
              </tr></thead>
              <tbody>
                {sorted.map((c, i) => (
                  <motion.tr key={c.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.02 }} className="group border-t hover:bg-brass/[0.06] transition-colors" data-testid={`row-customer-${c.id}`}>
                    <td className="px-5 py-3">
                      <Link href={`/customers/${c.id}`} className="flex items-center gap-3" data-testid={`link-customer-${c.id}`}>
                        <div className="h-9 w-9 rounded-full bg-petrol text-parchment grid place-items-center text-xs font-semibold shrink-0">{initials(c.fullName)}</div>
                        <div className="min-w-0"><div className="font-semibold group-hover:text-petrol flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><span className="whitespace-nowrap">{c.fullName}</span>{c.source === "self_signup" && <span title="Signed up online" className="rounded-full bg-violet-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-700">Online</span>}{c.documentsToReview > 0 && <span title="Documents to check" className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">{c.documentsToReview} docs</span>}{c.unreadMessages > 0 && <span title="Unread messages" className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9px] font-bold text-white">{c.unreadMessages} msg</span>}</div><div className="text-xs text-muted-foreground font-num">{c.phone} · {c.location}</div></div>
                      </Link>
                    </td>
                    <td className="px-3"><StatusPill map={KYC_STATUS} value={c.kycStatus} /></td>
                    <td className="px-3"><StandingCell repayment={c.repayment} application={c.application} /></td><td className="px-3">{c.repayment.verdict === "no_history" ? <span className="text-xs text-slate-400" title="Not scored until the application is complete">Not yet</span> : <CreditScore score={c.creditScore} />}</td>
                    <td className="px-3"><div className="font-num">{c.vehicleCount}</div><div className="text-xs text-muted-foreground truncate max-w-[130px]">{c.primaryVehicle ?? "—"}</div></td>
                    <td className="px-3 text-right font-num whitespace-nowrap">{kes(c.totalBorrowed)}</td>
                    <td className="px-3 text-right font-num font-semibold whitespace-nowrap">{kes(c.totalOutstanding)}<div className={`text-[11px] font-normal ${c.arrearsAmount > 0 ? "text-rose-600" : "text-muted-foreground"}`}>{c.arrearsAmount > 0 ? `${kes(c.arrearsAmount, true)} overdue` : `${c.activeLoansCount} active`}</div></td>
                    <td className="px-5">
                      <div className="flex justify-end gap-1 opacity-60 group-hover:opacity-100 transition">
                        <button data-testid={`button-edit-customer-${c.id}`} onClick={() => setEditing(c)} className="p-2 rounded-lg hover:bg-muted"><Pencil className="h-4 w-4" /></button>
                        {isAdmin && c.totalBorrowed === 0 && c.activeLoansCount === 0 && <button data-testid={`button-delete-customer-${c.id}`} onClick={() => setToDelete(c)} className="p-2 rounded-lg hover:bg-bad/10 hover:text-bad"><Trash2 className="h-4 w-4" /></button>}
                        <Link href={`/customers/${c.id}`} className="p-2 rounded-lg hover:bg-muted"><ChevronRight className="h-4 w-4" /></Link>
                      </div>
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <CustomerDialog open={createOpen} onOpenChange={setCreateOpen} />
      <CustomerDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} customer={editing} />
      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent className="bg-card rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-display text-xl">Remove {toDelete?.fullName}?</AlertDialogTitle>
            <AlertDialogDescription>This deletes the borrower, their vehicles and any portal login. Only borrowers with no loan history can be deleted. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-cancel-delete">Keep</AlertDialogCancel>
            <AlertDialogAction data-testid="button-confirm-delete" className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => toDelete && del.mutate({ id: toDelete.id }, { onSuccess: () => { refresh(); toast({ title: "Borrower removed" }); }, onError: (e) => toast({ title: "Could not delete", description: errMsg(e), variant: "destructive" }) })}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
