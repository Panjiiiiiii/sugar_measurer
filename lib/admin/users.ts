import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { locationIdSchema, nameSchema } from "@/lib/auth/validation";

/** Roles an admin can assign (registration only offers the first three). */
export const ADMIN_ASSIGNABLE_ROLES = ["operator", "finance", "manager", "admin"] as const;
export const adminRoleSchema = z.enum(ADMIN_ASSIGNABLE_ROLES, { error: "Role tidak valid" });

export const USER_STATUSES = ["pending", "active", "disabled"] as const;
export const userStatusSchema = z.enum(USER_STATUSES, { error: "Status tidak valid" });

export { locationIdSchema, nameSchema };

/** Fields returned to the admin UI. Never includes the password hash. */
export const adminUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  status: true,
  auth_provider: true,
  email_verified_at: true,
  must_change_password: true,
  location_id: true,
  created_at: true,
  updated_at: true,
  location: { select: { id: true, name: true } },
} satisfies Prisma.userSelect;

/** Active admins other than `excludeId`. Used to protect the last admin. */
export function countOtherActiveAdmins(excludeId: string, db: Prisma.TransactionClient = prisma) {
  return db.user.count({
    where: { role: "admin", status: "active", NOT: { id: excludeId } },
  });
}

export async function locationExists(id: string) {
  return (await prisma.location.count({ where: { id } })) > 0;
}

export function json(body: unknown, status = 200, headers?: HeadersInit) {
  return Response.json(body, { status, headers });
}

export function serverError(context: string, error: unknown) {
  console.error(`${context}:`, error);
  return json({ message: "Terjadi kesalahan server" }, 500);
}
