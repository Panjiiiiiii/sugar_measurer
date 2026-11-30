import { prisma } from "@/lib/prisma";

/**
 * Public location list for the registration form.
 *
 * Returns only id and name. Never add price, account_number or balance here:
 * this route is in PUBLIC_PATHS and is reachable without login.
 */
export async function GET() {
  try {
    const locations = await prisma.location.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });

    return Response.json(
      { statusCode: 200, data: locations },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Public locations error:", error);
    return Response.json({ message: "Gagal memuat daftar lokasi" }, { status: 500 });
  }
}
