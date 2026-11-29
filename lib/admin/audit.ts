import type { Prisma } from "@/generated/prisma";

export type AdminAuditAction =
  | "user.create"
  | "user.update"
  | "user.approve"
  | "user.reject"
  | "user.delete"
  | "user.disable_instead_of_delete"
  | "user.recovery";

/**
 * Records an admin write. Call inside the same transaction as the write so
 * the change and its audit row commit (or roll back) together.
 * Never put passwords, hashes or tokens in `details`.
 */
export async function logAdminAction(
  tx: Prisma.TransactionClient,
  entry: {
    adminId: string;
    action: AdminAuditAction;
    targetUserId?: string | null;
    details?: Prisma.InputJsonValue;
  }
) {
  await tx.admin_audit_log.create({
    data: {
      admin_id: entry.adminId,
      action: entry.action,
      target_user_id: entry.targetUserId ?? null,
      details: entry.details,
    },
  });
}
