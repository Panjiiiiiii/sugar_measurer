import { z } from "zod";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth/admin";
import { logAdminAction, type AdminAuditAction } from "@/lib/admin/audit";
import {
  adminRoleSchema,
  adminUserSelect,
  countOtherActiveAdmins,
  json,
  locationExists,
  locationIdSchema,
  nameSchema,
  serverError,
  userStatusSchema,
} from "@/lib/admin/users";
import { firstIssue, readJson } from "@/lib/auth/validation";

type Ctx = { params: Promise<{ id: string }> };

const NOT_FOUND = { message: "User tidak ditemukan" };
const LAST_ADMIN = "Tidak dapat mengubah atau menghapus admin aktif terakhir";

/** GET /api/admin/users/[id] */
export async function GET(_request: Request, { params }: Ctx) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const { id } = await params;
    const user = await prisma.user.findUnique({ where: { id }, select: adminUserSelect });
    if (!user) return json(NOT_FOUND, 404);

    const [transactions, transfers] = await Promise.all([
      prisma.transaction.count({ where: { user_id: id } }),
      prisma.logTransfer.count({ where: { user_id: id } }),
    ]);

    return json({ statusCode: 200, data: { ...user, activity: { transactions, transfers } } });
  } catch (error) {
    return serverError("Admin get user error", error);
  }
}

const updateSchema = z
  .object({
    name: nameSchema.optional(),
    role: adminRoleSchema.optional(),
    location_id: locationIdSchema.optional(),
    status: userStatusSchema.optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), {
    error: "Tidak ada perubahan",
  });

/** PUT /api/admin/users/[id]: name, role, location, status (also approve/reject). */
export async function PUT(request: Request, { params }: Ctx) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const { id } = await params;
    const parsed = updateSchema.safeParse(await readJson(request));
    if (!parsed.success) return json({ message: firstIssue(parsed.error) }, 400);
    const input = parsed.data;

    const before = await prisma.user.findUnique({ where: { id }, select: adminUserSelect });
    if (!before) return json(NOT_FOUND, 404);

    const loseAdmin =
      before.role === "admin" &&
      before.status === "active" &&
      ((input.role !== undefined && input.role !== "admin") ||
        (input.status !== undefined && input.status !== "active"));

    if (loseAdmin && id === guard.admin.id) {
      return json({ message: "Tidak dapat menurunkan role atau menonaktifkan akun sendiri" }, 400);
    }
    if (input.location_id && !(await locationExists(input.location_id))) {
      return json({ message: "Lokasi tidak valid" }, 400);
    }

    // Field-level diff for the audit log.
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of ["name", "role", "location_id", "status"] as const) {
      if (input[key] !== undefined && input[key] !== before[key]) {
        changes[key] = { from: before[key], to: input[key] };
      }
    }
    if (Object.keys(changes).length === 0) {
      return json({ statusCode: 200, message: "Tidak ada perubahan", data: before });
    }

    let action: AdminAuditAction = "user.update";
    const onlyStatus = Object.keys(changes).length === 1 && changes.status;
    if (onlyStatus && before.status === "pending") {
      action = input.status === "active" ? "user.approve" : "user.reject";
    }

    const updated = await prisma.$transaction(async (tx) => {
      // Re-check inside the transaction so two admins cannot both demote the
      // last other admin at the same time.
      if (loseAdmin && (await countOtherActiveAdmins(id, tx)) === 0) {
        throw new LastAdminError();
      }
      const user = await tx.user.update({ where: { id }, data: input, select: adminUserSelect });
      await logAdminAction(tx, {
        adminId: guard.admin.id,
        action,
        targetUserId: id,
        details: { changes } as Prisma.InputJsonValue,
      });
      return user;
    });

    const message =
      action === "user.approve"
        ? "Akun disetujui"
        : action === "user.reject"
          ? "Akun ditolak"
          : "User berhasil diperbarui";
    return json({ statusCode: 200, message, data: updated });
  } catch (error) {
    if (error instanceof LastAdminError) return json({ message: LAST_ADMIN }, 400);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return json(NOT_FOUND, 404);
    }
    return serverError("Admin update user error", error);
  }
}

class LastAdminError extends Error {}

/**
 * DELETE /api/admin/users/[id]
 * Users with transactions or transfers are disabled instead of deleted, so
 * history keeps pointing at a real user.
 */
export async function DELETE(_request: Request, { params }: Ctx) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const { id } = await params;
    if (id === guard.admin.id) {
      return json({ message: "Tidak dapat menghapus akun sendiri" }, 400);
    }

    const target = await prisma.user.findUnique({ where: { id }, select: adminUserSelect });
    if (!target) return json(NOT_FOUND, 404);

    const [transactions, transfers] = await Promise.all([
      prisma.transaction.count({ where: { user_id: id } }),
      prisma.logTransfer.count({ where: { user_id: id } }),
    ]);

    const snapshot = { name: target.name, email: target.email, role: target.role };

    if (transactions > 0 || transfers > 0) {
      const disabled = await prisma.$transaction(async (tx) => {
        if (target.role === "admin" && target.status === "active" &&
            (await countOtherActiveAdmins(id, tx)) === 0) {
          throw new LastAdminError();
        }
        const user = await tx.user.update({
          where: { id },
          data: { status: "disabled" },
          select: adminUserSelect,
        });
        await logAdminAction(tx, {
          adminId: guard.admin.id,
          action: "user.disable_instead_of_delete",
          targetUserId: id,
          details: { ...snapshot, transactions, transfers },
        });
        return user;
      });

      return json({
        statusCode: 200,
        disabled: true,
        message: `User tidak dihapus karena memiliki ${transactions} transaksi dan ${transfers} transfer. Akun dinonaktifkan sebagai gantinya.`,
        data: disabled,
      });
    }

    await prisma.$transaction(async (tx) => {
      if (target.role === "admin" && (await countOtherActiveAdmins(id, tx)) === 0) {
        throw new LastAdminError();
      }
      // Rows that reference the user without cascade. password_reset_token
      // cascades; sugar_price_log.changed_by is SET NULL.
      await tx.notification.deleteMany({ where: { user_id: id } });
      await tx.push_subscription.deleteMany({ where: { user_id: id } });
      await tx.user.delete({ where: { id } });
      await logAdminAction(tx, {
        adminId: guard.admin.id,
        action: "user.delete",
        targetUserId: id,
        details: snapshot,
      });
    });

    return json({ statusCode: 200, deleted: true, message: "User berhasil dihapus" });
  } catch (error) {
    if (error instanceof LastAdminError) return json({ message: LAST_ADMIN }, 400);
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      // A transaction/transfer was created between the check and the delete.
      if (error.code === "P2003") {
        return json({ message: "User memiliki data terkait. Nonaktifkan akun sebagai gantinya." }, 409);
      }
      if (error.code === "P2025") return json(NOT_FOUND, 404);
    }
    return serverError("Admin delete user error", error);
  }
}
