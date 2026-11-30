import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { prisma } from "@/lib/prisma";
import type { role, user } from "@/generated/prisma";

export type RoleUser = Pick<user, "id" | "role" | "status">;

export type RoleGuardResult =
  | { ok: true; user: RoleUser }
  | { ok: false; response: Response };

/**
 * Route-level role guard, in addition to middleware (defense in depth).
 *
 * Same approach as requireAdmin in lib/auth/admin.ts: verifies the "token"
 * cookie itself (jose + JWT_SECRET) instead of trusting injected headers, then
 * re-reads the user from the DB so a demoted or disabled user is rejected even
 * while their JWT is still valid.
 */
export async function requireRole(allowed: readonly role[]): Promise<RoleGuardResult> {
  const deny = (status: number, message: string) => ({
    ok: false as const,
    response: Response.json({ message }, { status }),
  });

  const token = (await cookies()).get("token")?.value;
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) return deny(401, "Unauthorized");

  let sub: string | undefined;
  let mcp = false;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret));
    sub = typeof payload.sub === "string" ? payload.sub : undefined;
    mcp = payload.mcp === true;
  } catch {
    return deny(401, "Token expired or invalid");
  }
  if (!sub) return deny(401, "Unauthorized");
  if (mcp) return deny(403, "Password harus diganti terlebih dahulu");

  const found = await prisma.user.findUnique({
    where: { id: sub },
    select: { id: true, role: true, status: true },
  });
  if (!found || found.status !== "active" || !allowed.includes(found.role)) {
    return deny(403, "Forbidden");
  }

  return { ok: true, user: found };
}

/**
 * Roles allowed to print weighing receipts (POST /api/print/*).
 * Only operator reaches ReceiptModal through the app's navigation
 * (sidebar → Timbangan → add / antrian / edit). Keep in sync with the
 * "/api/print" entry in ROLE_PREFIX_MAP in middleware.ts.
 */
export const PRINT_ROLES = ["operator"] as const satisfies readonly role[];

/** Roles allowed to create, update or delete locations. */
export const LOCATION_WRITE_ROLES = ["finance", "manager", "admin"] as const satisfies readonly role[];
