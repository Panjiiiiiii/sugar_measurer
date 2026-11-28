import bcrypt from "bcrypt";
import { z } from "zod";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { GoogleConfigError, verifyGoogleSignupToken } from "@/lib/auth/google";
import { findUserByEmail } from "@/lib/auth/session";
import { firstIssue, PASSWORD_MISMATCH, profileFields, readJson } from "@/lib/auth/validation";

const bodySchema = z
  .object({
    signup_token: z.string({ error: "Sesi pendaftaran Google tidak valid" }).min(1).max(4096),
    ...profileFields,
  })
  .refine((d) => d.password === d.confirm_password, {
    error: PASSWORD_MISMATCH,
    path: ["confirm_password"],
  });

const DUPLICATE = "Akun dengan email atau akun Google ini sudah terdaftar";

export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return Response.json({ message: firstIssue(parsed.error) }, { status: 400 });
    }
    const { signup_token, name, role, location_id, password } = parsed.data;

    const identity = await verifyGoogleSignupToken(signup_token);
    if (!identity) {
      return Response.json(
        { message: "Sesi pendaftaran Google tidak valid atau sudah kedaluwarsa. Silakan ulangi." },
        { status: 401 }
      );
    }

    const [byEmail, bySub] = await Promise.all([
      findUserByEmail(identity.email),
      prisma.user.findUnique({ where: { google_sub: identity.sub }, select: { id: true } }),
    ]);
    if (byEmail || bySub) {
      return Response.json({ message: DUPLICATE }, { status: 409 });
    }

    const location = await prisma.location.findUnique({
      where: { id: location_id },
      select: { id: true },
    });
    if (!location) {
      return Response.json({ message: "Lokasi tidak valid" }, { status: 400 });
    }

    // No OTP: Google already verified the email. Status stays "pending"
    // because the user picked their own role and needs admin approval.
    await prisma.user.create({
      data: {
        name,
        email: identity.email,
        role,
        location_id,
        password: await bcrypt.hash(password, 12),
        status: "pending",
        auth_provider: "google",
        google_sub: identity.sub,
        email_verified_at: new Date(),
      },
    });

    return Response.json(
      { statusCode: 200, message: "Pendaftaran berhasil. Akun menunggu persetujuan admin." },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return Response.json({ message: DUPLICATE }, { status: 409 });
    }
    if (error instanceof GoogleConfigError) {
      console.error("Google auth misconfigured:", error.message);
      return Response.json({ message: "Login Google belum dikonfigurasi" }, { status: 500 });
    }
    console.error("Google complete error:", error);
    return Response.json({ message: "Terjadi kesalahan server" }, { status: 500 });
  }
}
