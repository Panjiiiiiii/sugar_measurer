import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  createGoogleSignupToken,
  GoogleConfigError,
  verifyGoogleCredential,
} from "@/lib/auth/google";
import {
  findUserByEmail,
  inactiveStatusMessage,
  JwtSecretMissingError,
  publicUser,
  setSessionCookie,
} from "@/lib/auth/session";
import { firstIssue, readJson } from "@/lib/auth/validation";

const bodySchema = z.object({
  credential: z.string({ error: "Credential Google wajib diisi" }).min(1).max(4096),
});

export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return Response.json({ message: firstIssue(parsed.error) }, { status: 400 });
    }

    const identity = await verifyGoogleCredential(parsed.data.credential);
    if (!identity) {
      return Response.json(
        { message: "Login Google tidak valid atau email belum terverifikasi" },
        { status: 401 }
      );
    }

    const existing =
      (await prisma.user.findUnique({ where: { google_sub: identity.sub } })) ??
      (await findUserByEmail(identity.email));

    if (existing) {
      // An account already linked to a different Google identity must not be
      // taken over by another Google account that happens to share the email.
      if (existing.google_sub && existing.google_sub !== identity.sub) {
        return Response.json(
          { message: "Akun ini terhubung dengan akun Google lain" },
          { status: 409 }
        );
      }

      if (existing.status !== "active") {
        return Response.json(
          { message: inactiveStatusMessage(existing.status), status: existing.status },
          { status: 403 }
        );
      }

      // Link the Google identity to an existing local account on first Google login.
      const user = existing.google_sub
        ? existing
        : await prisma.user.update({
            where: { id: existing.id },
            data: {
              google_sub: identity.sub,
              email_verified_at: existing.email_verified_at ?? new Date(),
            },
          });

      await setSessionCookie(user);

      return Response.json(
        {
          statusCode: 200,
          message: "Login successful",
          data: publicUser(user),
          role: user.role,
        },
        { status: 200 }
      );
    }

    const signup_token = await createGoogleSignupToken(identity);

    return Response.json(
      {
        statusCode: 200,
        needs_profile: true,
        email: identity.email,
        name: identity.name,
        signup_token,
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof GoogleConfigError || error instanceof JwtSecretMissingError) {
      console.error("Google auth misconfigured:", error.message);
      return Response.json({ message: "Login Google belum dikonfigurasi" }, { status: 500 });
    }
    console.error("Google start error:", error);
    return Response.json({ message: "Terjadi kesalahan server" }, { status: 500 });
  }
}
