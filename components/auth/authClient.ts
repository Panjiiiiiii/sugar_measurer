/** Small fetch helpers for the auth pages. They never throw. */

export type ApiResult<T = Record<string, unknown>> = {
  ok: boolean;
  status: number;
  data: T & { message?: string };
  headers: Headers | null;
};

const NETWORK_ERROR = "Tidak dapat terhubung ke server. Periksa koneksi Anda lalu coba lagi.";

async function request<T>(url: string, init: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, { credentials: "include", ...init });
    let data: unknown = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    const body = (data && typeof data === "object" ? data : {}) as T & { message?: string };
    if (!res.ok && typeof body.message !== "string") {
      body.message = "Terjadi kesalahan server. Silakan coba lagi.";
    }
    return { ok: res.ok, status: res.status, data: body, headers: res.headers };
  } catch {
    return { ok: false, status: 0, data: { message: NETWORK_ERROR } as T & { message?: string }, headers: null };
  }
}

export function postJson<T = Record<string, unknown>>(url: string, body: unknown) {
  return request<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function getJson<T = Record<string, unknown>>(url: string) {
  return request<T>(url, { method: "GET", cache: "no-store" });
}

/** Dashboard path for a logged-in user (same mapping as the login form). */
export function roleHome(role: string | undefined, mustChangePassword?: boolean): string {
  if (mustChangePassword) return "/auth/change-password";
  if (role === "admin") return "/admin/dashboard";
  if (role === "finance") return "/finance/dashboard";
  if (role === "manager") return "/manager/dashboard";
  if (role === "master") return "/master";
  return "/operator";
}

/** Response of POST /api/auth/google/start when the Google account has no user yet. */
export type GoogleSignup = {
  signup_token: string;
  email: string;
  name: string;
};

/** Response body of POST /api/auth/google/start. */
export type GoogleStartBody = {
  needs_profile?: boolean;
  signup_token?: string;
  email?: string;
  name?: string;
  data?: { role?: string; must_change_password?: boolean };
};

export const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
