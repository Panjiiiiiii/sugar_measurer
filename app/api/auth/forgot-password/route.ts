import { after } from "next/server";
import { z } from "zod";
import { processForgotPassword } from "@/lib/auth/password-reset";
import { emailSchema, firstIssue, readJson } from "@/lib/auth/validation";
import { getClientIp } from "@/lib/request";

// SECURITY: this endpoint must never reveal whether an email is registered.
// Every well-formed request gets the same 200 response, and the lookup /
// token creation / email sending runs in after() so response timing does not
// differ either. Rate-limited requests are silently dropped for the same reason.

const GENERIC_MESSAGE =
  "Jika email terdaftar, tautan reset password akan dikirim ke email tersebut.";

const bodySchema = z.object({ email: emailSchema });

export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return Response.json({ message: firstIssue(parsed.error) }, { status: 400 });
  }

  const { email } = parsed.data;
  const ip = getClientIp(request);

  after(async () => {
    try {
      await processForgotPassword(email, ip);
    } catch (error) {
      console.error("Forgot password processing error:", error);
    }
  });

  return Response.json({ statusCode: 200, message: GENERIC_MESSAGE }, { status: 200 });
}
