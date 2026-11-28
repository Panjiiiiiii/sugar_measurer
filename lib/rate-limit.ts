import { prisma } from "@/lib/prisma";

/**
 * DB-backed sliding-window rate limiter.
 *
 * Chosen over an in-memory limiter because the app is deployed serverless
 * (Vercel): memory is not shared between instances and does not survive cold
 * starts, so an in-memory counter would be trivially bypassed.
 *
 * Each allowed call inserts one row into `rate_limit_hit`. A per-key Postgres
 * advisory lock (held for the transaction) serialises concurrent checks for the
 * same key so parallel requests cannot all slip under the limit.
 */
export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  /** Seconds until the next call would be allowed (0 when allowed). */
  retryAfterSec: number;
};

const CLEANUP_AFTER_MS = 24 * 60 * 60 * 1000;

export async function rateLimit(opts: {
  key: string;
  limit: number;
  windowMs: number;
}): Promise<RateLimitResult> {
  const { key, limit, windowMs } = opts;
  const now = Date.now();
  const windowStart = new Date(now - windowMs);

  return prisma.$transaction(async (tx) => {
    // executeRaw (not queryRaw): pg_advisory_xact_lock returns void, which
    // Prisma cannot deserialize as a row.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;

    const hits = await tx.rate_limit_hit.findMany({
      where: { key, created_at: { gte: windowStart } },
      orderBy: { created_at: "asc" },
      select: { created_at: true },
    });

    if (hits.length >= limit) {
      const oldest = hits[0].created_at.getTime();
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
      };
    }

    await tx.rate_limit_hit.create({ data: { key } });

    // Opportunistic cleanup of this key's stale rows (uses the key index).
    await tx.rate_limit_hit.deleteMany({
      where: { key, created_at: { lt: new Date(now - Math.max(windowMs, CLEANUP_AFTER_MS)) } },
    });

    return { allowed: true, remaining: limit - hits.length - 1, retryAfterSec: 0 };
  });
}
