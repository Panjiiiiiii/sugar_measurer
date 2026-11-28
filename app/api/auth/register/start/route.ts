import bcrypt from "bcrypt";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { findUserByEmail } from "@/lib/auth/session";
import { issueErrorResponse, issueRegisterOtp } from "@/lib/auth/register-otp";
import {
  emailSchema,
  firstIssue,
  PASSWORD_MISMATCH,
  profileFields,
  readJson,
} from "@/lib/auth/validation";

const bodySchema = z
  .object({ ...profileFields, email: emailSchema })
  .refine((d) => d.password === d.confirm_password, {
    error: PASSWORD_MISMATCH,
    path: ["confirm_password"],
  });

export async function POST(request: Request) {
  try {
    const parsed = bodySchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return Response.json({ message: firstIssue(parsed.error) }, { status: 400 });
    }
    const { name, email, role, location_id, password } = parsed.data;

    if (await findUserByEmail(email)) {
      return Response.json(
        { message: "Email tidak dapat digunakan untuk pendaftaran" },
        { status: 409 }
      );
    }

    const location = await prisma.location.findUnique({
      where: { id: location_id },
      select: { id: true },
    });
    if (!location) {
      return Response.json({ message: "Lokasi tidak valid" }, { status: 400 });
    }

    const password_hash = await bcrypt.hash(password, 12);

    const result = await issueRegisterOtp(email, { name, role, location_id, password_hash });
    if (!result.ok) return issueErrorResponse(result);

    return Response.json(
      { statusCode: 200, message: "Kode verifikasi telah dikirim ke email Anda" },
      { status: 200 }
    );
  } catch (error) {
    console.error("Register start error:", error);
    return Response.json({ message: "Terjadi kesalahan server" }, { status: 500 });
  }
}
