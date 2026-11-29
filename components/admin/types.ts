export type AdminRole = "operator" | "finance" | "manager" | "admin";
export type UserStatus = "pending" | "active" | "disabled";

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  status: UserStatus;
  auth_provider: "local" | "google";
  email_verified_at: string | null;
  must_change_password: boolean;
  location_id: string;
  created_at: string;
  location: { id: string; name: string } | null;
}

export interface LocationOption {
  id: string;
  name: string;
  sugar_price?: number;
}

export const ROLE_OPTIONS: { value: AdminRole; label: string }[] = [
  { value: "operator", label: "Operator" },
  { value: "finance", label: "Finance" },
  { value: "manager", label: "Manager" },
  { value: "admin", label: "Admin" },
];

export const STATUS_OPTIONS: { value: UserStatus; label: string }[] = [
  { value: "pending", label: "Menunggu" },
  { value: "active", label: "Aktif" },
  { value: "disabled", label: "Nonaktif" },
];

export function roleLabel(role: string) {
  return ROLE_OPTIONS.find((r) => r.value === role)?.label ?? role;
}

export function statusLabel(status: string) {
  return STATUS_OPTIONS.find((s) => s.value === status)?.label ?? status;
}

/** Error message from a JSON API response, with a fallback. */
export async function apiError(res: Response, fallback: string) {
  try {
    const body = await res.json();
    return typeof body?.message === "string" ? body.message : fallback;
  } catch {
    return fallback;
  }
}
