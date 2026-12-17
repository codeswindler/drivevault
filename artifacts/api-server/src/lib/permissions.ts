/**
 * What each staff member may do. The owner (admin role) always has everything
 * and cannot lose it. Managers and officers start from their role's defaults,
 * which the owner can change, and the owner can add or remove single
 * permissions for one person. Safety rules such as "whoever captures a loan
 * cannot approve it" apply on top of permissions and cannot be switched off.
 */
export const PERMISSIONS = [
  { key: "borrowers.manage", group: "Borrowers", label: "Add and edit borrowers", description: "Onboard borrowers, edit their details, register vehicles, upload documents and set up portal logins" },
  { key: "documents.review", group: "Borrowers", label: "Accept or reject documents", description: "Check uploaded IDs and logbook copies. Nobody can accept a document they uploaded themselves" },
  { key: "kyc.verify", group: "Borrowers", label: "Sign off KYC and credit scores", description: "Verify KYC, clear a compliance flag and set a borrower's credit score" },
  { key: "borrowers.chat", group: "Borrowers", label: "Chat with borrowers", description: "Reply in the borrower chat and log calls, visits and notes" },
  { key: "borrowers.delete", group: "Borrowers", label: "Delete borrowers", description: "Remove a borrower who has never borrowed" },
  { key: "valuations.confirm", group: "Vehicles and vault", label: "Confirm valuations", description: "Inspect a car and confirm its value before lending" },
  { key: "vault.manage", group: "Vehicles and vault", label: "Manage the vault", description: "Check logbooks into the vault and update trackers" },
  { key: "collateral.release", group: "Vehicles and vault", label: "Release logbooks and revalue pledged cars", description: "Hand a logbook back after payoff, or change the value of a car securing an open loan" },
  { key: "loans.capture", group: "Loans", label: "Capture loan applications", description: "Start an application for a borrower" },
  { key: "loans.approve", group: "Loans", label: "Approve or decline loans", description: "Make the credit decision. Never on an application you captured yourself" },
  { key: "loans.write_off", group: "Loans", label: "Write off loans", description: "Write off a loan that will not be repaid" },
  { key: "payments.record", group: "Payments", label: "Record payments", description: "Record M-Pesa, bank and cash payments received" },
  { key: "payments.confirm", group: "Payments", label: "Confirm borrower-reported payments", description: "Match a payment a borrower reported against the statement, or reject it" },
  { key: "payments.reverse", group: "Payments", label: "Reverse payments", description: "Undo a payment recorded in error" },
  { key: "reports.view", group: "Insight", label: "See reports", description: "Portfolio, collections, disbursements and repayment behaviour reports" },
  { key: "audit.view", group: "Insight", label: "See the audit trail", description: "Every action taken in the system, by whom and when" },
  { key: "staff.manage", group: "Administration", label: "Manage staff and permissions", description: "Add staff, reset passwords and change what people can do. Owner only", ownerOnly: true },
  { key: "settings.manage", group: "Administration", label: "Change lending policy", description: "Rates, limits, grace days and branch details. Owner only", ownerOnly: true },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["key"];
export const ALL_PERMISSIONS: Permission[] = PERMISSIONS.map((p) => p.key);
const OWNER_ONLY = new Set<string>(PERMISSIONS.filter((p) => "ownerOnly" in p && p.ownerOnly).map((p) => p.key));
export const GRANTABLE: Permission[] = ALL_PERMISSIONS.filter((k) => !OWNER_ONLY.has(k));
export const isPermission = (k: string): k is Permission => (ALL_PERMISSIONS as string[]).includes(k);

export const DEFAULT_ROLE_PERMISSIONS: Record<"manager" | "officer", Permission[]> = {
  manager: GRANTABLE.filter((k) => k !== "borrowers.delete"),
  officer: ["borrowers.manage", "documents.review", "borrowers.chat", "valuations.confirm", "vault.manage", "loans.capture", "payments.record", "payments.confirm", "reports.view"],
};

export type RoleDefaults = Record<"manager" | "officer", Permission[]>;

export function roleDefaults(stored: Record<string, string[]> | null | undefined): RoleDefaults {
  const pick = (role: "manager" | "officer") => {
    const list = stored?.[role];
    return list ? GRANTABLE.filter((k) => list.includes(k)) : DEFAULT_ROLE_PERMISSIONS[role];
  };
  return { manager: pick("manager"), officer: pick("officer") };
}

/** What this person can actually do. */
export function effectivePermissions(
  user: { role: string; permissionGrants?: string[] | null; permissionRevokes?: string[] | null },
  defaults: RoleDefaults,
): Permission[] {
  if (user.role === "admin") return [...ALL_PERMISSIONS];
  if (user.role !== "manager" && user.role !== "officer") return [];
  const set = new Set<Permission>(defaults[user.role]);
  for (const g of user.permissionGrants ?? []) if (isPermission(g) && !OWNER_ONLY.has(g)) set.add(g);
  for (const r of user.permissionRevokes ?? []) if (isPermission(r)) set.delete(r);
  return ALL_PERMISSIONS.filter((k) => set.has(k));
}

export const permissionLabel = (k: string) => PERMISSIONS.find((p) => p.key === k)?.label ?? k;
