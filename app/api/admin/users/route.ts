import bcrypt from "bcrypt";
import { NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth/admin";
import { logAdminAction } from "@/lib/admin/audit";
import {
  adminRoleSchema,
  adminUserSelect,
  json,
  locationExists,
  locationIdSchema,
  nameSchema,
  serverError,
  userStatusSchema,
} from "@/lib/admin/users";
import { findUserByEmail } from "@/lib/auth/session";
import {
  emailSchema,
  firstIssue,
  PASSWORD_MISMATCH,
  passwordSchema,
  readJson,
} from "@/lib/auth/validation";

const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  role: adminRoleSchema.optional(),
  status: userStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

/** GET /api/admin/users?q=&role=&status=&page=&limit= */
export async function GET(request: NextRequest) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const raw = Object.fromEntries(
      [...request.nextUrl.searchParams.entries()].filter(([, v]) => v !== "")
    );
    const parsed = listQuerySchema.safeParse(raw);
    if (!parsed.success) return json({ message: firstIssue(parsed.error) }, 400);
    const { q, role, status, page, limit } = parsed.data;

    const where: Prisma.userWhereInput = {
      ...(role ? { role } : {}),
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [users, total, pendingCount] = await Promise.all([
      prisma.user.findMany({
        where,
        select: adminUserSelect,
        // pending first so approvals are visible, then newest
        orderBy: [{ status: "asc" }, { created_at: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.user.count({ where }),
      prisma.user.count({ where: { status: "pending" } }),
    ]);

    return json({
      statusCode: 200,
      data: users,
      page: {
        number_page: page,
        total_page: Math.max(1, Math.ceil(total / limit)),
        total_data: total,
        per_page: limit,
      },
      pending_count: pendingCount,
    });
  } catch (error) {
    return serverError("Admin list users error", error);
  }
}

const createSchema = z
  .object({
    name: nameSchema,
    email: emailSchema,
    role: adminRoleSchema,
    location_id: locationIdSchema,
    password: passwordSchema,
    confirm_password: z.string({ error: "Konfirmasi password wajib diisi" }),
  })
  .refine((d) => d.password === d.confirm_password, {
    error: PASSWORD_MISMATCH,
    path: ["confirm_password"],
  });

/** POST /api/admin/users: create an active local user. */
export async function POST(request: Request) {
  const guard = await requireAdmin();
  if (!guard.ok) return guard.response;

  try {
    const parsed = createSchema.safeParse(await readJson(request));
    if (!parsed.success) return json({ message: firstIssue(parsed.error) }, 400);
    const { name, email, role, location_id, password } = parsed.data;

    if (await findUserByEmail(email)) return json({ message: "Email sudah digunakan" }, 409);
    if (!(await locationExists(location_id))) return json({ message: "Lokasi tidak valid" }, 400);

    const passwordHash = await bcrypt.hash(password, 12);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name,
          email,
          role,
          location_id,
          password: passwordHash,
          status: "active",
          auth_provider: "local",
        },
        select: adminUserSelect,
      });
      await logAdminAction(tx, {
        adminId: guard.admin.id,
        action: "user.create",
        targetUserId: user.id,
        details: { name, email, role, location_id },
      });
      return user;
    });

    return json({ statusCode: 201, message: "User berhasil dibuat", data: created }, 201);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return json({ message: "Email sudah digunakan" }, 409);
    }
    return serverError("Admin create user error", error);
  }
}
