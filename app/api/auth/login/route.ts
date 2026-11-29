import { prisma } from "@/lib/prisma";
import bcrypt from "bcrypt";
import {
  inactiveStatusMessage,
  JwtSecretMissingError,
  publicUser,
  setSessionCookie,
} from "@/lib/auth/session";

export async function POST(request: Request) {
  try {
    const { email, password } = await request.json();

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email ||
      !password
    ) {
      return Response.json(
        { message: "Email and password are required", data: null },
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      return Response.json(
        { message: "Invalid email or password", data: null },
        { status: 401 }
      );
    }

    const isValidPassword = await bcrypt.compare(password, user.password);

    if (!isValidPassword) {
      return Response.json(
        { message: "Invalid email or password", data: null },
        { status: 401 }
      );
    }

    // Checked only after the password matches, so the account status is not
    // disclosed to someone who does not know the password.
    if (user.status !== "active") {
      return Response.json(
        { message: inactiveStatusMessage(user.status), data: null },
        { status: 403 }
      );
    }

    // Set httpOnly cookie — aman dari XSS
    await setSessionCookie(user);

    // Return info user (tanpa token di body) untuk keperluan redirect di client
    return Response.json(
      {
        statusCode: 200,
        message: "Login successful",
        data: publicUser(user),
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof JwtSecretMissingError) {
      return Response.json(
        { message: "JWT secret is not configured", data: null },
        { status: 500 }
      );
    }
    console.error("Login error:", error);
    return Response.json(
      { message: "An error occurred during login", data: null },
      { status: 500 }
    );
  }
}
