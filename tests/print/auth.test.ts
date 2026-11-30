/**
 * Access to POST /api/print/receipt: middleware (role prefix map) and the
 * route's own requireRole check. Prisma and the cookie store are mocked; no
 * database, no printer (PRINT_DRY_RUN and a send() that throws if reached).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";
import { NextRequest } from "next/server";

const SECRET = "vitest-print-auth-secret-0123456789abcdef";

const mocks = vi.hoisted(() => ({
  token: undefined as string | undefined,
  user: null as null | { id: string; role: string; status: string },
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "token" && mocks.token ? { name, value: mocks.token } : undefined),
  }),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: vi.fn(async () => mocks.user) } },
}));

vi.mock("@/lib/dotMatrixPrinter", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dotMatrixPrinter")>();
  return {
    ...actual,
    sendToDotMatrixPrinter: vi.fn(async () => {
      throw new Error("TEST: must never send to a printer");
    }),
  };
});

import { middleware } from "@/middleware";
import { POST } from "@/app/api/print/receipt/route";
import { PRINT_ROLES } from "@/lib/auth/role";

const ROLES = ["operator", "manager", "finance", "admin"] as const;
const ALLOWED = new Set<string>(PRINT_ROLES);

async function tokenFor(role: string, extra: Record<string, unknown> = {}) {
  return new SignJWT({ role, location_id: "", email: `${role}@example.invalid`, ...extra })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(`user-${role}`)
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(SECRET));
}

const printRequest = (token?: string) =>
  new NextRequest("http://localhost/api/print/receipt", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { cookie: `token=${token}` } : {}) },
    body: JSON.stringify({ text: "TEST RECEIPT" }),
  });

const routeRequest = () =>
  new Request("http://localhost/api/print/receipt", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "TEST RECEIPT" }),
  });

beforeAll(() => {
  process.env.JWT_SECRET = SECRET;
  process.env.PRINT_DRY_RUN = "true";
});

afterAll(() => {
  delete process.env.JWT_SECRET;
  delete process.env.PRINT_DRY_RUN;
});

beforeEach(() => {
  mocks.token = undefined;
  mocks.user = null;
});

describe("PRINT_ROLES", () => {
  it("is operator only (the role whose navigation reaches ReceiptModal)", () => {
    expect([...PRINT_ROLES]).toEqual(["operator"]);
  });
});

describe("middleware: /api/print/receipt", () => {
  it("no token -> 401", async () => {
    const res = await middleware(printRequest());
    expect(res.status).toBe(401);
  });

  it.each(ROLES.map((r) => [r]))("%s", async (role) => {
    const res = await middleware(printRequest(await tokenFor(role)));
    if (ALLOWED.has(role)) {
      // NextResponse.next(): passes through to the route
      expect(res.status).toBe(200);
      expect(res.headers.get("x-middleware-next")).toBe("1");
    } else {
      expect(res.status).toBe(403);
    }
  });

  it("/api/print prefix covers other print routes too (operator allowed, admin denied)", async () => {
    const req = (t: string) => new NextRequest("http://localhost/api/print/other", { method: "POST", headers: { cookie: `token=${t}` } });
    expect((await middleware(req(await tokenFor("operator")))).status).toBe(200);
    expect((await middleware(req(await tokenFor("admin")))).status).toBe(403);
  });

  it("operator with must-change-password -> 403", async () => {
    const res = await middleware(printRequest(await tokenFor("operator", { mcp: true })));
    expect(res.status).toBe(403);
  });
});

describe("route: requireRole(PRINT_ROLES) independent of middleware", () => {
  it("no token -> 401", async () => {
    const res = await POST(routeRequest());
    expect(res.status).toBe(401);
  });

  it.each(ROLES.map((r) => [r]))("%s (active user in DB)", async (role) => {
    mocks.token = await tokenFor(role);
    mocks.user = { id: `user-${role}`, role, status: "active" };
    const res = await POST(routeRequest());
    if (ALLOWED.has(role)) {
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.message).toMatch(/Dry run/);
    } else {
      expect(res.status).toBe(403);
    }
  });

  it("a token that says operator but a DB role of admin -> 403 (role is re-read)", async () => {
    mocks.token = await tokenFor("operator");
    mocks.user = { id: "user-operator", role: "admin", status: "active" };
    expect((await POST(routeRequest())).status).toBe(403);
  });

  it("an inactive operator -> 403", async () => {
    mocks.token = await tokenFor("operator");
    mocks.user = { id: "user-operator", role: "operator", status: "inactive" };
    expect((await POST(routeRequest())).status).toBe(403);
  });

  it("a forged token (wrong secret) -> 401", async () => {
    mocks.token = await new SignJWT({ role: "operator" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user-operator")
      .setExpirationTime("10m")
      .sign(new TextEncoder().encode("some-other-secret-0123456789abcdef"));
    mocks.user = { id: "user-operator", role: "operator", status: "active" };
    expect((await POST(routeRequest())).status).toBe(401);
  });
});
