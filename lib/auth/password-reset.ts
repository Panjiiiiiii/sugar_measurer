import { prisma } from "@/lib/prisma";
import { sendResetEmail } from "@/lib/mailer";
import { rateLimit } from "@/lib/rate-limit";
import { generateResetToken, sha256Hex } from "@/lib/auth/crypto";
import { findUserByEmail } from "@/lib/auth/session";

const RESET_TTL_MS = 30 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;
const PER_EMAIL_LIMIT = 3;
const PER_IP_LIMIT = 10;

/** Raw tokens are base64url of 32 bytes (43 chars); reject anything implausible before hashing. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

function appBaseUrl(): string {
  const url = process.env.APP_BASE_URL?.replace(/\/+$/, "");
  if (url) return url;
  // Never derive links from the request Host header (host-header injection).
  if (process.env.NODE_ENV === "production") {
    throw new Error("APP_BASE_URL is not configured");
  }
  return "http://localhost:3000";
}

/**
 * Runs after the generic response has been sent (see forgot-password route),
 * so neither the response body nor its timing reveal whether the email exists.
 */
export async function processForgotPassword(email: string, ip: string) {
  const ipLimit = await rateLimit({ key: `forgot:ip:${ip}`, limit: PER_IP_LIMIT, windowMs: WINDOW_MS });
  if (!ipLimit.allowed) return;
  const emailLimit = await rateLimit({
    key: `forgot:email:${email}`,
    limit: PER_EMAIL_LIMIT,
    windowMs: WINDOW_MS,
  });
  if (!emailLimit.allowed) return;

  const user = await findUserByEmail(email);
  if (!user || user.status !== "active") return;

  const token = generateResetToken();
  const now = new Date();

  await prisma.$transaction([
    // Only the newest link works.
    prisma.password_reset_token.updateMany({
      where: { user_id: user.id, used_at: null },
      data: { used_at: now },
    }),
    prisma.password_reset_token.create({
      data: {
        user_id: user.id,
        token_hash: sha256Hex(token),
        expires_at: new Date(now.getTime() + RESET_TTL_MS),
      },
    }),
  ]);

  const link = `${appBaseUrl()}/auth/reset-password?token=${encodeURIComponent(token)}`;
  await sendResetEmail(user.email, link);
}

/** Returns the token row if it is unused, unexpired and belongs to an active user. */
export async function findValidResetToken(rawToken: string | null | undefined) {
  if (!rawToken || !TOKEN_PATTERN.test(rawToken)) return null;

  const record = await prisma.password_reset_token.findUnique({
    where: { token_hash: sha256Hex(rawToken) },
    include: { user: { select: { id: true, status: true } } },
  });

  if (!record || record.used_at || record.expires_at <= new Date()) return null;
  if (record.user.status !== "active") return null;
  return record;
}
