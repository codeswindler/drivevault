/**
 * Minimal client for the DriveVault API. It signs in as a staff user, so the API's own
 * permission checks decide what the assistant may read; this process has no database
 * access. Every request carries X-Client so the API logs show where reads came from.
 */
export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export interface StaffUser {
  id: number;
  email: string;
  fullName: string;
  role: string;
  customerId: number | null;
  permissions: string[];
}

export class DriveVaultApi {
  private cookie = "";
  user: StaffUser | null = null;

  constructor(private readonly baseUrl: string, private readonly email: string, private readonly password: string) {}

  async signIn(): Promise<StaffUser> {
    const res = await fetch(`${this.baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-client": "drivevault-mcp" },
      body: JSON.stringify({ email: this.email, password: this.password }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string } & Partial<StaffUser>;
    if (!res.ok) throw new ApiError(res.status, body.error ?? `sign-in failed (${res.status})`);
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0]!;
    if (body.customerId != null || body.role === "borrower") throw new ApiError(403, "the MCP server must sign in as a staff user, not a borrower");
    this.user = body as StaffUser;
    return this.user;
  }

  async get<T>(path: string, retried = false): Promise<T> {
    if (!this.cookie) await this.signIn();
    const res = await fetch(`${this.baseUrl}${path}`, { headers: { cookie: this.cookie, "x-client": "drivevault-mcp" } });
    if (res.status === 401 && !retried) {
      // Session expired: sign in again once.
      this.cookie = "";
      return this.get<T>(path, true);
    }
    const body = (await res.json().catch(() => null)) as T & { error?: string };
    if (!res.ok) throw new ApiError(res.status, (body as { error?: string } | null)?.error ?? `request failed (${res.status})`);
    return body;
  }

  can(permission: string) {
    return this.user?.role === "admin" || !!this.user?.permissions.includes(permission);
  }
}
