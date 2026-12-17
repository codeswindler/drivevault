import { createContext, useContext, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useGetMe, getGetMeQueryKey, useLogout, type SessionUser } from "@workspace/api-client-react";

type Role = SessionUser["role"];

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  signOut: () => void;
  is: (...roles: Role[]) => boolean;
  isStaff: boolean;
  isApprover: boolean;
  isAdmin: boolean;
  /** True when the signed-in person may take this action. */
  can: (permission: string) => boolean;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useGetMe({ query: { queryKey: getGetMeQueryKey(), retry: false, staleTime: 60_000, refetchOnWindowFocus: true } });
  const logout = useLogout();
  const user = me.isError ? null : (me.data ?? null);
  const is = (...roles: Role[]) => !!user && roles.includes(user.role);
  const signOut = () =>
    logout.mutate(undefined, {
      onSettled: () => {
        // Drop every cached record from the old session, then re-ask the server who is signed in (nobody).
        forgetOtherQueries(qc);
        qc.resetQueries({ queryKey: getGetMeQueryKey() });
      },
    });
  return (
    <Ctx.Provider
      value={{
        user,
        loading: me.isLoading,
        signOut,
        is,
        isStaff: is("admin", "manager", "officer"),
        isApprover: is("admin", "manager"),
        isAdmin: is("admin"),
        can: (p: string) => !!user && (user.role === "admin" || (user.permissions ?? []).includes(p)),
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

/** Remove cached data except the signed-in user query, which stays subscribed by the app shell. */
export function forgetOtherQueries(qc: ReturnType<typeof useQueryClient>) {
  qc.removeQueries({ predicate: (q) => String(q.queryKey[0] ?? "") !== "/api/auth/me" });
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Owner / admin",
  manager: "Credit manager",
  officer: "Loan officer",
  borrower: "Borrower",
};

/** Error text from an API failure, suitable for a toast. */
export function errMsg(e: unknown): string {
  if (e && typeof e === "object") {
    const anyE = e as { data?: { error?: string } | null; status?: number; message?: string };
    if (anyE.data && typeof anyE.data === "object" && anyE.data.error) return anyE.data.error;
    if (anyE.status === 0 || anyE.message === "Failed to fetch") return "Can't reach the server. Check your connection.";
  }
  return "Something went wrong. Please try again.";
}
