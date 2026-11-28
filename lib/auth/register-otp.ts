import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rate-limit";
import { sendOtpEmail } from "@/lib/mailer";
import { generateOtpCode, sha256Hex } from "@/lib/auth/crypto";
import { registrationRoleSchema } from "@/lib/auth/validation";

export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
const SEND_LIMIT = 3;
const SEND_WINDOW_MS = 15 * 60 * 1000;

/** Shape stored in otp_code.payload. Contains a bcrypt hash, never the plaintext password. */
export const pendingRegistrationSchema = z.object({
  name: z.string().min(1),
  role: registrationRoleSchema,
  location_id: z.string().min(1),
  password_hash: z.string().min(1),
});
export type PendingRegistration = z.infer<typeof pendingRegistrationSchema>;

export type IssueResult =
  | { ok: true }
  | { ok: false; status: number; message: string; retryAfterSec?: number };

/**
 * Rate-limits (shared by /start and /resend), invalidates any earlier unconsumed
 * code for this email, stores the hash of a fresh 6-digit code and emails it.
 */
export async function issueRegisterOtp(
  email: string,
  payload: PendingRegistration
): Promise<IssueResult> {
  const limit = await rateLimit({
    key: `otp:register:${email}`,
    limit: SEND_LIMIT,
    windowMs: SEND_WINDOW_MS,
  });
  if (!limit.allowed) {
    return {
      ok: false,
      status: 429,
      message: "Terlalu banyak permintaan kode. Silakan coba lagi nanti.",
      retryAfterSec: limit.retryAfterSec,
    };
  }

  const code = generateOtpCode();
  const now = new Date();

  const otp = await prisma.$transaction(async (tx) => {
    await tx.otp_code.updateMany({
      where: { email, purpose: "register", consumed_at: null },
      data: { consumed_at: now },
    });
    return tx.otp_code.create({
      data: {
        email,
        purpose: "register",
        code_hash: sha256Hex(code),
        payload,
        expires_at: new Date(now.getTime() + OTP_TTL_MS),
      },
      select: { id: true },
    });
  });

  try {
    await sendOtpEmail(email, code);
  } catch (error) {
    console.error("Failed to send registration OTP email:", error);
    await prisma.otp_code.update({ where: { id: otp.id }, data: { consumed_at: new Date() } });
    return { ok: false, status: 502, message: "Gagal mengirim email verifikasi. Silakan coba lagi." };
  }

  return { ok: true };
}

export function issueErrorResponse(result: Extract<IssueResult, { ok: false }>) {
  const headers: HeadersInit = result.retryAfterSec
    ? { "Retry-After": String(result.retryAfterSec) }
    : {};
  return Response.json({ message: result.message }, { status: result.status, headers });
}
