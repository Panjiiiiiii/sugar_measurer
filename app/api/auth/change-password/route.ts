import bcrypt from "bcrypt";
import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { JwtSecretMissingError, publicUser, setSessionCookie } from "@/lib/auth/session";
import { firstIssue, PASSWORD_MISMATCH, passwordSchema, readJson } from "@/lib/auth/validation";

const bodySchema = z
  .object({
    current_password: z
      .string({ error: "Password saat ini wajib diisi" })
      .min(1, { error: "Password saat ini wajib diisi" }),
    new_password: passwordSchema,
    confirm_password: z.string({ error: "Konfirmasi password wajib diisi" }),
  })
  .refine((d) => d.new_password === d.confirm_password, {
    error: PASSWORD_MISMATCH,
    path: ["confirm_password"],
  })
  .refine((d) => d.new_password !== d.current_password, {
    error: "Password baru harus berbeda dari password saat ini",
    path: ["new_password"],
  });

async function currentUserId(): Promise<string | null> {
  const token = (await cookies()).get("token")?.value;
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret));
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

/**
 * Change the logged-in user's password. Used for the forced change after an
 * admin issued a temporary password; also works as a normal password change.
 * On success the session cookie is re-issued without the `mcp` claim.
 */
export async function POST(request: Request) {
  try {
    const userId = await currentUserId();
    if (!userId) return Response.json({ message: "Unauthorized" }, { status: 401 });

    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return Response.json({ message: firstIssue(parsed.error) }, { status: 400 });
    }
    const { current_password, new_password } = parsed.data;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== "active") {
      return Response.json({ message: "Unauthorized" }, { status: 401 });
    }

    if (!(await bcrypt.compare(current_password, user.password))) {
      return Response.json({ message: "Password saat ini salah" }, { status: 400 });
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { password: await bcrypt.hash(new_password, 12), must_change_password: false },
    });

    await setSessionCookie(updated);

    return Response.json(
      { statusCode: 200, message: "Password berhasil diganti", data: publicUser(updated) },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof JwtSecretMissingError) {
      return Response.json({ message: "JWT secret is not configured" }, { status: 500 });
    }
    console.error("Change password error:", error);
    return Response.json({ message: "Terjadi kesalahan server" }, { status: 500 });
  }
}
