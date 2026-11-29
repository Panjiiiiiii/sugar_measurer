import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { prisma } from "@/lib/prisma";
import type { user } from "@/generated/prisma";

export type AdminUser = Pick<user, "id" | "name" | "email" | "role" | "status">;

export type AdminGuardResult =
  | { ok: true; admin: AdminUser }
  | { ok: false; response: Response };

/**
 * Route-level guard for /api/admin/*, in addition to middleware.
 *
 * Verifies the "token" cookie itself (jose + JWT_SECRET, same as middleware)
 * instead of trusting injected headers, then re-reads the user from the DB so
 * a demoted or disabled admin is rejected even while their JWT is still valid.
 */
export async function requireAdmin(): Promise<AdminGuardResult> {
  const unauthorized = (status: number, message: string) => ({
    ok: false as const,
    response: Response.json({ message }, { status }),
  });

  const token = (await cookies()).get("token")?.value;
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) return unauthorized(401, "Unauthorized");

  let sub: string | undefined;
  let mcp = false;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret));
    sub = typeof payload.sub === "string" ? payload.sub : undefined;
    mcp = payload.mcp === true;
  } catch {
    return unauthorized(401, "Token expired or invalid");
  }
  if (!sub) return unauthorized(401, "Unauthorized");
  if (mcp) return unauthorized(403, "Password harus diganti terlebih dahulu");

  const admin = await prisma.user.findUnique({
    where: { id: sub },
    select: { id: true, name: true, email: true, role: true, status: true },
  });
  if (!admin || admin.role !== "admin" || admin.status !== "active") {
    return unauthorized(403, "Forbidden");
  }

  return { ok: true, admin };
}
