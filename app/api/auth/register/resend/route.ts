import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { findUserByEmail } from "@/lib/auth/session";
import {
  issueErrorResponse,
  issueRegisterOtp,
  pendingRegistrationSchema,
} from "@/lib/auth/register-otp";
import { emailSchema, firstIssue, readJson } from "@/lib/auth/validation";

const bodySchema = z.object({ email: emailSchema });

/** A pending registration older than this must be restarted from the form. */
const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const GENERIC_MESSAGE =
  "Jika ada pendaftaran yang menunggu verifikasi, kode baru telah dikirim ke email tersebut.";

export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return Response.json({ message: firstIssue(parsed.error) }, { status: 400 });
    }
    const { email } = parsed.data;

    // Reuse the pending data from the most recent registration attempt.
    const latest = await prisma.otp_code.findFirst({
      where: {
        email,
        purpose: "register",
        created_at: { gte: new Date(Date.now() - PENDING_MAX_AGE_MS) },
      },
      orderBy: { created_at: "desc" },
    });

    const payload = pendingRegistrationSchema.safeParse(latest?.payload);
    if (!latest || !payload.success || (await findUserByEmail(email))) {
      return Response.json({ statusCode: 200, message: GENERIC_MESSAGE }, { status: 200 });
    }

    const result = await issueRegisterOtp(email, payload.data);
    if (!result.ok) return issueErrorResponse(result);

    return Response.json({ statusCode: 200, message: GENERIC_MESSAGE }, { status: 200 });
  } catch (error) {
    console.error("Register resend error:", error);
    return Response.json({ message: "Terjadi kesalahan server" }, { status: 500 });
  }
}
