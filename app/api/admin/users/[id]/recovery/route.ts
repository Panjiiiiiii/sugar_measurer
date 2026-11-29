import bcrypt from "bcrypt";
import { z } from "zod";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth/admin";
import { logAdminAction } from "@/lib/admin/audit";
import { adminUserSelect, json, serverError } from "@/lib/admin/users";
import { generateTemporaryPassword } from "@/lib/auth/temp-password";
import {
  emailSchema,
  firstIssue,
  PASSWORD_MISMATCH,
  passwordSchema,
  readJson,
} from "@/lib/auth/validation";

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z
  .object({
    email: emailSchema.optional(),
    new_password: passwordSchema.optional(),
    confirm_password: z.string().optional(),
    generate_password: z.boolean().optional(),
  })
  .refine((d) => d.email || d.new_password || d.generate_password, {
    error: "Isi email baru, password baru, atau pilih buat password sementara",
  })
  .refine((d) => !(d.new_password && d.generate_password), {
    error: "Pilih salah satu: password baru atau password sementara",
  })
  .refine((d) => !d.new_password || d.new_password === d.confirm_password, {
    error: PASSWORD_MISMATCH,
    path: ["confirm_password"],
  });

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * POST /api/admin/users/[id]/recovery
 * Account recovery for a user who forgot their password and/or email:
 *  - email: change it (must stay unique), marks email_verified_at = now
 *  - new_password: set a password chosen by the admin
 *  - generate_password: create a strong temporary password, returned ONCE in
 *    this response, and force a change on next login
 * Outstanding reset links are invalidated whenever the password changes.
 */
export async function POST(request: Request, { params }: Ctx) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const { id } = await params;
    if (id === guard.admin.id) {
      return json({ message: "Gunakan halaman profil untuk mengubah akun sendiri" }, 400);
    }

    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) return json({ message: firstIssue(parsed.error) }, 400);
    const { email, new_password, generate_password } = parsed.data;

    const target = await prisma.user.findUnique({ where: { id }, select: adminUserSelect });
    if (!target) return json({ message: "User tidak ditemukan" }, 404);

    const emailChanged = email !== undefined && email !== target.email.toLowerCase();
    if (emailChanged) {
      const taken = await prisma.user.findFirst({
        where: { email: { equals: email, mode: "insensitive" }, NOT: { id } },
        select: { id: true },
      });
      if (taken) return json({ message: "Email sudah digunakan pengguna lain" }, 409);
    }

    const temporaryPassword = generate_password ? generateTemporaryPassword() : undefined;
    const plainPassword = new_password ?? temporaryPassword;
    const passwordHash = plainPassword ? await bcrypt.hash(plainPassword, 12) : undefined;

    if (!emailChanged && !passwordHash) {
      return json({ message: "Email baru sama dengan email saat ini" }, 400);
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: {
          ...(emailChanged ? { email, email_verified_at: now } : {}),
          ...(passwordHash
            ? { password: passwordHash, must_change_password: Boolean(temporaryPassword) }
            : {}),
        },
        select: adminUserSelect,
      });

      if (passwordHash) {
        await tx.password_reset_token.updateMany({
          where: { user_id: id, used_at: null },
          data: { used_at: now },
        });
      }

      await logAdminAction(tx, {
        adminId: guard.admin.id,
        action: "user.recovery",
        targetUserId: id,
        // No secrets in the audit log: only what kind of change happened.
        details: {
          ...(emailChanged ? { email: { from: target.email, to: email } } : {}),
          ...(passwordHash ? { password: temporaryPassword ? "generated_temporary" : "set_by_admin" } : {}),
        },
      });
      return user;
    });

    const parts = [
      emailChanged ? "email diperbarui" : null,
      temporaryPassword ? "password sementara dibuat" : new_password ? "password diperbarui" : null,
    ].filter(Boolean);

    return json(
      {
        statusCode: 200,
        message: `Akun dipulihkan: ${parts.join(", ")}`,
        data: updated,
        // Shown to the admin once; it is not stored anywhere in plaintext.
        ...(temporaryPassword ? { temporary_password: temporaryPassword } : {}),
      },
      200,
      NO_STORE
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return json({ message: "Email sudah digunakan pengguna lain" }, 409);
    }
    return serverError("Admin recovery error", error);
  }
}
