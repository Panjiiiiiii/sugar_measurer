import { NextRequest } from "next/server";
import { findValidResetToken } from "@/lib/auth/password-reset";

export async function GET(request: NextRequest) {
  try {
    const token = request.nextUrl.searchParams.get("token");
    const record = await findValidResetToken(token);
    return Response.json(
      { valid: record !== null },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Reset token validate error:", error);
    return Response.json({ valid: false }, { status: 500 });
  }
}
