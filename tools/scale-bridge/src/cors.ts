/**
 * Exact-origin CORS allowlist. Never a wildcard, never credentials.
 */
import type { LoadedConfig } from "./config.ts";

export function isOriginAllowed(origin: string, loaded: Pick<LoadedConfig, "exactOrigins" | "previewPatterns">): boolean {
  if (loaded.exactOrigins.has(origin)) return true;
  return loaded.previewPatterns.some((re) => re.test(origin));
}

/** Headers the web app may send. X-Bridge-Token only when a token is configured. */
export function allowedRequestHeaders(tokenConfigured: boolean): string[] {
  return tokenConfigured ? ["x-bridge-token"] : [];
}

/**
 * Validate the Access-Control-Request-Headers of a preflight.
 * Returns the list to echo back, or null if a header is not allowed.
 */
export function checkRequestedHeaders(requested: string | undefined, allowed: string[]): string[] | null {
  if (!requested || requested.trim() === "") return [];
  const asked = requested
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  for (const h of asked) if (!allowed.includes(h)) return null;
  return asked;
}
