import bcrypt from "bcrypt";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { findValidResetToken } from "@/lib/auth/password-reset";
import { firstIssue, PASSWORD_MISMATCH, passwordSchema, readJson } from "@/lib/auth/validation";

// Token-based reset only. The old email-only reset no longer exists.

const INVALID = "Token reset tidak valid atau sudah kedaluwarsa";

const bodySchema = z
  .object({
    token: z.string({ error: INVALID }).min(1, { error: INVALID }),
    new_password: passwordSchema,
    confirm_password: z.string({ error: "Konfirmasi password wajib diisi" }),
  })
  .refine((d) => d.new_password === d.confirm_password, {
    error: PASSWORD_MISMATCH,
    path: ["confirm_password"],
  });

class TokenAlreadyUsed extends Error {}

export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return Response.json({ message: firstIssue(parsed.error) }, { status: 400 });
    }
    const { token, new_password } = parsed.data;

    const record = await findValidResetToken(token);
    if (!record) {
      return Response.json({ message: INVALID }, { status: 400 });
    }

    const passwordHash = await bcrypt.hash(new_password, 12);
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      // Single use: only one request can flip used_at from null.
      const claimed = await tx.password_reset_token.updateMany({
        where: { id: record.id, used_at: null, expires_at: { gt: now } },
        data: { used_at: now },
      });
      if (claimed.count === 0) throw new TokenAlreadyUsed();

      await tx.user.update({
        where: { id: record.user_id },
        data: { password: passwordHash },
      });

      // Invalidate any other outstanding links for this user.
      await tx.password_reset_token.updateMany({
        where: { user_id: record.user_id, used_at: null },
        data: { used_at: now },
      });
    });

    return Response.json(
      { statusCode: 200, message: "Password berhasil direset" },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof TokenAlreadyUsed) {
      return Response.json({ message: INVALID }, { status: 400 });
    }
    console.error("Reset password error:", error);
    return Response.json({ message: "Terjadi kesalahan server" }, { status: 500 });
  }
}
