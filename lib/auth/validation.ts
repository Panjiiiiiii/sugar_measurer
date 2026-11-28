import { z } from "zod";

/** Same rules as the existing profile / reset-password UI. */
export const passwordSchema = z
  .string({ error: "Password wajib diisi" })
  .min(8, { error: "Password minimal 8 karakter" })
  .max(128, { error: "Password maksimal 128 karakter" })
  .regex(/[0-9]/, { error: "Password harus mengandung angka" })
  .regex(/[A-Z]/, { error: "Password harus mengandung huruf kapital" })
  .regex(/[^a-zA-Z0-9]/, { error: "Password harus mengandung karakter unik" });

export const emailSchema = z
  .string({ error: "Email wajib diisi" })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "Format email tidak valid" }).max(254));

/** Only the roles the registration page offers. */
export const REGISTRATION_ROLES = ["operator", "finance", "manager"] as const;
export const registrationRoleSchema = z.enum(REGISTRATION_ROLES, {
  error: "Role tidak valid",
});

export const nameSchema = z
  .string({ error: "Nama wajib diisi" })
  .trim()
  .min(1, { error: "Nama wajib diisi" })
  .max(100, { error: "Nama maksimal 100 karakter" });

export const locationIdSchema = z
  .string({ error: "Lokasi wajib dipilih" })
  .trim()
  .min(1, { error: "Lokasi wajib dipilih" });

/** Profile fields shared by form registration and Google sign-up completion. */
export const profileFields = {
  name: nameSchema,
  role: registrationRoleSchema,
  location_id: locationIdSchema,
  password: passwordSchema,
  confirm_password: z.string({ error: "Konfirmasi password wajib diisi" }),
};

export const PASSWORD_MISMATCH = "Konfirmasi password tidak cocok";

/** Returns the first validation message, for the `{ message }` response shape used across the app. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Data tidak valid";
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
