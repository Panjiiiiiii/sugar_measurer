import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";

const PUBLIC_PATHS = [
  "/auth/login",
  "/auth/forgot-password",
  "/auth/reset-password",
  "/api/auth/login",
  "/api/auth/forgot-password",
  "/api/auth/reset-password", // also covers /api/auth/reset-password/validate
  "/auth/register",
  "/api/auth/register/",
  "/api/auth/google/",
  "/api/auth/locations", // { id, name } only, for the register form
  "/403",
  "/404",
  "/505",
];

const ROLE_PREFIX_MAP: Record<string, string[]> = {
  operator: ["/operator", "/api/branch", "/api/print"], // /api/print: keep in sync with PRINT_ROLES (lib/auth/role.ts)
  master:   ["/master",   "/api/branch", "/api/owner", "/api/truck", "/api/location", "/api/user", "/api/history"],
  finance:  ["/finance",  "/api/finance", "/api/history", "/api/location", "/api/history/transfer"],
  manager:  ["/manager",  "/api/finance", "/api/history", "/api/location", "/api/history/transfer", "/api/user"],
  admin:    ["/admin",    "/api/admin", "/api/finance", "/api/history", "/api/location", "/api/user", "/api/owner", "/api/truck"],
};

// While the session carries mcp (must change password), only these paths work.
const MUST_CHANGE_PASSWORD_ALLOWED = [
  "/auth/change-password",
  "/api/auth/change-password",
  "/api/auth/me",
  "/api/auth/logout",
];

// Path yang boleh diakses semua role yang sudah login
const SHARED_API = [
  "/api/location",
  "/api/owner",
  "/api/truck",
  "/api/history",
  "/api/auth/me",
  "/api/auth/logout",
  "/api/auth/profile",
  "/api/notification/",
  "/api/notification",
  "/auth/change-password",
  "/api/auth/change-password",
];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  

  // Bypass public paths
  if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  // Bypass static files & next internals
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname.startsWith("/public") ||
    pathname === "/sw.js"
  ) {
    return NextResponse.next();
  }

  const token = request.cookies.get("token")?.value;

  if (!token) {
    // API routes → 401
    if (pathname.startsWith("/api/")) {
      return Response.json({ message: "Unauthorized" }, { status: 401 });
    }
    // Page routes → redirect login
    return NextResponse.redirect(new URL("/auth/login", request.url));
  }

  // Verify JWT
  let payload: { sub: string; role: string; location_id: string; email: string; mcp?: boolean };
  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload: decoded } = await jwtVerify(token, secret);
    payload = decoded as typeof payload;
  } catch {
    // Token invalid/expired
    const response = pathname.startsWith("/api/")
      ? Response.json({ message: "Token expired or invalid" }, { status: 401 })
      : NextResponse.redirect(new URL("/403", request.url));

    // Clear cookie
    if (response instanceof NextResponse) {
      response.cookies.delete("token");
    }
    return response;
  }

  const { role, location_id } = payload;

  // Inject user info ke header biar API routes bisa baca tanpa decode ulang
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-user-id", payload.sub);
  requestHeaders.set("x-user-role", role);
  requestHeaders.set("x-user-location-id", location_id ?? "");
  requestHeaders.set("x-user-email", payload.email ?? "");

  const response = NextResponse.next({ request: { headers: requestHeaders } });

  // Temporary password issued by an admin: force a password change first.
  if (payload.mcp === true && !MUST_CHANGE_PASSWORD_ALLOWED.some((p) => pathname.startsWith(p))) {
    if (pathname.startsWith("/api/")) {
      return Response.json(
        { message: "Password harus diganti terlebih dahulu", must_change_password: true },
        { status: 403 }
      );
    }
    return NextResponse.redirect(new URL("/auth/change-password", request.url));
  }

  // ── Role-based access control ───────────────────────────────────────────────

  // Root redirect: "/" → ke dashboard role masing-masing
  if (pathname === "/") {
    return NextResponse.redirect(new URL(roleDashboard(role), request.url));
  }

  // Cek apakah path diizinkan untuk role ini
  const allowedPrefixes = ROLE_PREFIX_MAP[role] ?? [];
  const isSharedApi = SHARED_API.some((p) => pathname.startsWith(p));
  const isAllowed =
    isSharedApi ||
    allowedPrefixes.some((prefix) => pathname.startsWith(prefix));

  if (!isAllowed) {
    if (pathname.startsWith("/api/")) {
      return Response.json({ message: "Forbidden" }, { status: 403 });
    }
    return NextResponse.redirect(new URL("/403", request.url));
  }

  return response;
}

function roleDashboard(role: string) {
  if (role === "finance") return "/finance/dashboard";
  if (role === "manager") return "/manager/dashboard";
  if (role === "admin") return "/admin/dashboard";
  if (role === "master") return "/master";
  return "/operator";
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};