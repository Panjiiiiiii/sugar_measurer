import { z } from "zod";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { safeEqualHex, sha256Hex } from "@/lib/auth/crypto";
import { OTP_MAX_ATTEMPTS, pendingRegistrationSchema } from "@/lib/auth/register-otp";
import { emailSchema, firstIssue, readJson } from "@/lib/auth/validation";

const bodySchema = z.object({
  email: emailSchema,
  code: z
    .string({ error: "Kode verifikasi wajib diisi" })
    .trim()
    .regex(/^\d{6}$/, { error: "Kode verifikasi harus 6 digit angka" }),
});

const INVALID = "Kode verifikasi tidak valid atau sudah kedaluwarsa";

class OtpAlreadyConsumed extends Error {}

export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return Response.json({ message: firstIssue(parsed.error) }, { status: 400 });
    }
    const { email, code } = parsed.data;
    const now = new Date();

    // Only the most recent code is live; /start and /resend consume older ones.
    const otp = await prisma.otp_code.findFirst({
      where: { email, purpose: "register", consumed_at: null },
      orderBy: { created_at: "desc" },
    });

    if (!otp || otp.expires_at <= now) {
      return Response.json({ message: INVALID }, { status: 400 });
    }

    // Count the attempt atomically before comparing, so parallel guesses
    // cannot exceed the limit.
    const counted = await prisma.otp_code.updateMany({
      where: { id: otp.id, consumed_at: null, attempts: { lt: OTP_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (counted.count === 0) {
      return Response.json(
        { message: "Terlalu banyak percobaan. Silakan minta kode baru." },
        { status: 429 }
      );
    }

    if (!safeEqualHex(sha256Hex(code), otp.code_hash)) {
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - (otp.attempts + 1));
      return Response.json(
        {
          message:
            remaining > 0
              ? `Kode verifikasi salah. Sisa percobaan: ${remaining}`
              : "Kode verifikasi salah. Silakan minta kode baru.",
        },
        { status: 400 }
      );
    }

    const pending = pendingRegistrationSchema.safeParse(otp.payload);
    if (!pending.success) {
      return Response.json({ message: INVALID }, { status: 400 });
    }
    const { name, role, location_id, password_hash } = pending.data;

    await prisma.$transaction(async (tx) => {
      // Single use: only one request can flip consumed_at from null.
      const consumed = await tx.otp_code.updateMany({
        where: { id: otp.id, consumed_at: null },
        data: { consumed_at: now },
      });
      if (consumed.count === 0) throw new OtpAlreadyConsumed();

      await tx.user.create({
        data: {
          name,
          email,
          role,
          location_id,
          password: password_hash,
          status: "pending",
          auth_provider: "local",
          email_verified_at: now,
        },
      });
    });

    // Not logged in: the account must be approved by an admin first.
    return Response.json(
      {
        statusCode: 200,
        message: "Email berhasil diverifikasi. Akun menunggu persetujuan admin.",
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof OtpAlreadyConsumed) {
      return Response.json({ message: INVALID }, { status: 400 });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return Response.json(
          { message: "Email tidak dapat digunakan untuk pendaftaran" },
          { status: 409 }
        );
      }
      if (error.code === "P2003") {
        return Response.json({ message: "Lokasi tidak valid" }, { status: 400 });
      }
    }
    console.error("Register verify error:", error);
    return Response.json({ message: "Terjadi kesalahan server" }, { status: 500 });
  }
}
