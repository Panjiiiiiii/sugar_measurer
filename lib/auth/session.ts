import jwt from "jsonwebtoken";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import type { user, user_status } from "@/generated/prisma";

type SessionUser = Pick<user, "id" | "name" | "email" | "role" | "location_id"> &
  Partial<Pick<user, "must_change_password">>;

export class JwtSecretMissingError extends Error {}

/** Signs the session JWT and sets the httpOnly "token" cookie (shared by password and Google login). */
export async function setSessionCookie(u: SessionUser) {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) throw new JwtSecretMissingError("JWT secret is not configured");

  const token = jwt.sign(
    {
      sub: u.id,
      email: u.email,
      role: u.role,
      location_id: u.location_id,
      // middleware.ts restricts the session to /auth/change-password while set
      ...(u.must_change_password ? { mcp: true } : {}),
    },
    jwtSecret,
    { expiresIn: "7d" }
  );

  const cookieStore = await cookies();
  cookieStore.set("token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 7, // 7 hari
    path: "/",
  });
}

export function publicUser(u: SessionUser) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    location_id: u.location_id,
    must_change_password: u.must_change_password ?? false,
  };
}

/** Message shown when a non-active account tries to log in. */
export function inactiveStatusMessage(status: user_status): string {
  return status === "pending" ? "Akun menunggu persetujuan admin" : "Akun dinonaktifkan";
}

/** Case-insensitive lookup so legacy mixed-case emails still match normalized input. */
export function findUserByEmail(email: string) {
  return prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
  });
}
