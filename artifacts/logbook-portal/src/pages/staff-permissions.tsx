import { Link, useParams } from "wouter";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { useListUsers } from "@workspace/api-client-react";
import { PageHeader, Panel, LoadingBlock, ErrorState } from "@/components/kit";
import { UserPermissions } from "@/components/permissions";
import { ROLE_LABEL } from "@/lib/auth";

export default function StaffPermissions() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const { data, isLoading, isError, refetch } = useListUsers();
  const user = (data ?? []).find((u) => u.id === id && u.role !== "borrower");

  return (
    <div className="space-y-5">
      <Link href="/staff" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground" data-testid="link-back">
        <ArrowLeft className="h-4 w-4" />
        Staff
      </Link>
      {isError ? <Panel><ErrorState onRetry={() => refetch()} /></Panel>
        : isLoading ? <Panel><LoadingBlock /></Panel>
        : !user ? <Panel><p className="px-5 py-6 text-sm text-muted-foreground">That staff member was not found.</p></Panel>
        : (
          <>
            <PageHeader
              icon={<ShieldCheck />}
              eyebrow="Staff permissions"
              title={user.fullName}
              sub={`${ROLE_LABEL[user.role]} · ${user.email}${user.active ? "" : " · login disabled"}`}
            />
            <UserPermissions user={user} />
          </>
        )}
    </div>
  );
}
