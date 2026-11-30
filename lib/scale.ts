// lib/scale.ts
//
// Reads the weighing scale through the local scale-bridge
// (tools/scale-bridge, http://localhost:17801/weight on each weighing PC).
//
// NEXT_PUBLIC_* values are inlined at BUILD time: changing them needs a redeploy.
//   NEXT_PUBLIC_LOAD_URL                 bridge URL, e.g. http://localhost:17801/weight
//   NEXT_PUBLIC_SCALE_POLL_INTERVAL_MS   poll interval while waiting for a stable weight (default 1000)
//   NEXT_PUBLIC_SCALE_STABLE_TIMEOUT_MS  give up and fall back after this long (default 15000)
//   NEXT_PUBLIC_SCALE_BRIDGE_TOKEN       optional; only if the bridge config sets "token"

export const SCALE_FALLBACK_WEIGHT = 5;

const REQUEST_TIMEOUT_MS = 5000;
const DEFAULT_POLL_INTERVAL_MS = 1000;
const DEFAULT_STABLE_TIMEOUT_MS = 15000;

export interface ScaleResult {
  weight: number;
  isFallback: boolean;
}

export type ScaleReason =
  | "not_configured"
  | "bridge_offline"
  | "request_timeout"
  | "timeout"
  | "aborted"
  | "not_stable"
  | "stale_reading"
  | "stable_flag_missing"
  | "below_minimum"
  | "vendor_unreachable"
  | "vendor_timeout"
  | "vendor_invalid_response"
  | "origin_not_allowed"
  | "invalid_token"
  | "rate_limited"
  | "invalid_response";

/** One answer from the bridge (or a legacy endpoint), normalised. */
export interface ScaleReading {
  accepted: boolean;
  /** Current weight in kg, also when not accepted (for live display). */
  weight: number | null;
  stable: boolean | null;
  reason: ScaleReason | null;
}

export interface WaitResult extends ScaleResult {
  /** null when the weight was accepted. */
  reason: ScaleReason | null;
}

const KNOWN_REASONS = new Set<string>([
  "not_stable", "stale_reading", "stable_flag_missing", "below_minimum",
  "vendor_unreachable", "vendor_timeout", "vendor_invalid_response",
  "origin_not_allowed", "invalid_token", "rate_limited",
]);

/** Reasons that may resolve by themselves, so polling continues. Others fail fast. */
const RETRYABLE = new Set<ScaleReason>(["not_stable", "stale_reading", "below_minimum", "vendor_timeout", "rate_limited", "request_timeout"]);

const isWeight = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/**
 * Accepts the bridge shape
 *   { ok, accepted, weight, stable, reason, ... }
 * and the legacy vendor shape { data: { weight: number } } (treated as accepted,
 * exactly as before the bridge existed).
 */
export function parseScaleResponse(body: unknown): ScaleReading {
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    if (typeof b.accepted === "boolean" || b.ok === false) {
      const weight = isWeight(b.weight) ? b.weight : null;
      const stable = typeof b.stable === "boolean" ? b.stable : null;
      if (b.ok !== false && b.accepted === true && weight !== null) {
        return { accepted: true, weight, stable, reason: null };
      }
      const reason = typeof b.reason === "string" && KNOWN_REASONS.has(b.reason) ? (b.reason as ScaleReason) : "invalid_response";
      return { accepted: false, weight, stable, reason };
    }
    const legacy = (b.data as Record<string, unknown> | undefined)?.weight;
    if (typeof legacy === "number" && !Number.isNaN(legacy)) {
      return { accepted: true, weight: legacy, stable: null, reason: null };
    }
  }
  return { accepted: false, weight: null, stable: null, reason: "invalid_response" };
}

function scaleUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_LOAD_URL || undefined;
}

function envNumber(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export interface ReadOnceOptions {
  url?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  token?: string;
}

/** One request to the bridge. Never throws. */
export async function readScaleOnce(opts: ReadOnceOptions = {}): Promise<ScaleReading> {
  const url = opts.url ?? scaleUrl();
  if (!url) return { accepted: false, weight: null, stable: null, reason: "not_configured" };
  if (opts.signal?.aborted) return { accepted: false, weight: null, stable: null, reason: "aborted" };

  const doFetch = opts.fetchImpl ?? fetch;
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, opts.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const onOuterAbort = () => ctrl.abort();
  opts.signal?.addEventListener("abort", onOuterAbort);

  const token = opts.token ?? process.env.NEXT_PUBLIC_SCALE_BRIDGE_TOKEN;
  try {
    const res = await doFetch(url, {
      method: "GET",
      signal: ctrl.signal,
      cache: "no-store",
      credentials: "omit",
      // No custom headers unless a token is configured: keeps the request "simple" (no preflight).
      headers: token ? { "X-Bridge-Token": token } : undefined,
    });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return parseScaleResponse(body);
  } catch {
    if (opts.signal?.aborted) return { accepted: false, weight: null, stable: null, reason: "aborted" };
    if (timedOut) return { accepted: false, weight: null, stable: null, reason: "request_timeout" };
    // Network error: bridge not running, blocked by CORS, or blocked by the browser's local-network permission.
    return { accepted: false, weight: null, stable: null, reason: "bridge_offline" };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onOuterAbort);
  }
}

/**
 * Fetch weight from the weighing scale (single shot).
 * Never throws - returns fallback weight on any error or non-accepted reading.
 */
export async function fetchScaleWeight(): Promise<ScaleResult> {
  const reading = await readScaleOnce();
  if (reading.accepted && reading.weight !== null) {
    return { weight: reading.weight, isFallback: false };
  }
  console.warn("[Scale] No accepted weight, using fallback:", reading.reason);
  return { weight: SCALE_FALLBACK_WEIGHT, isFallback: true };
}

export interface WaitOptions {
  signal?: AbortSignal;
  url?: string;
  pollIntervalMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  token?: string;
  /** Called after every non-accepted reading (live value for display). */
  onProgress?: (reading: ScaleReading) => void;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(t);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const t = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
  });
}

/**
 * Poll the bridge until it reports an accepted (stable + fresh) weight.
 * Requests never overlap. Never throws. On give-up returns the fallback weight
 * with the reason; on abort returns reason "aborted" (callers must ignore it).
 */
export async function waitForStableWeight(opts: WaitOptions = {}): Promise<WaitResult> {
  const interval = opts.pollIntervalMs ?? envNumber(process.env.NEXT_PUBLIC_SCALE_POLL_INTERVAL_MS, DEFAULT_POLL_INTERVAL_MS);
  const timeout = opts.timeoutMs ?? envNumber(process.env.NEXT_PUBLIC_SCALE_STABLE_TIMEOUT_MS, DEFAULT_STABLE_TIMEOUT_MS);
  const deadline = Date.now() + timeout;
  const fallback = (reason: ScaleReason): WaitResult => ({ weight: SCALE_FALLBACK_WEIGHT, isFallback: true, reason });

  let lastReason: ScaleReason | null = null;
  for (;;) {
    if (opts.signal?.aborted) return fallback("aborted");
    const remaining = deadline - Date.now();
    const reading = await readScaleOnce({
      url: opts.url,
      signal: opts.signal,
      fetchImpl: opts.fetchImpl,
      token: opts.token,
      timeoutMs: Math.max(1, Math.min(REQUEST_TIMEOUT_MS, remaining)),
    });
    if (opts.signal?.aborted || reading.reason === "aborted") return fallback("aborted");
    if (reading.accepted && reading.weight !== null) {
      return { weight: reading.weight, isFallback: false, reason: null };
    }
    lastReason = reading.reason ?? "invalid_response";
    opts.onProgress?.(reading);
    if (!RETRYABLE.has(lastReason)) return fallback(lastReason);

    const left = deadline - Date.now();
    if (left <= 0) break;
    await sleep(Math.min(interval, left), opts.signal);
    if (opts.signal?.aborted) return fallback("aborted");
    if (Date.now() >= deadline) break;
  }
  // Ran out of time: "timeout" if it was merely still settling, otherwise the last problem.
  return fallback(lastReason && lastReason !== "not_stable" && lastReason !== "request_timeout" ? lastReason : "timeout");
}

/** Short Indonesian text for the status line / toast. */
export function scaleReasonMessage(reason: ScaleReason | null): string {
  switch (reason) {
    case null:
      return "Berat stabil diambil dari timbangan";
    case "not_configured":
      return "Alamat timbangan belum diatur";
    case "bridge_offline":
      return "Bridge timbangan tidak terhubung (mati atau diblokir browser)";
    case "request_timeout":
      return "Bridge timbangan tidak menjawab";
    case "timeout":
      return "Timbangan belum stabil dalam batas waktu";
    case "not_stable":
      return "Timbangan belum stabil";
    case "stale_reading":
      return "Data timbangan lama (bukan berat saat ini)";
    case "stable_flag_missing":
      return "Status stabil dari timbangan tidak terbaca (cek config bridge)";
    case "below_minimum":
      return "Berat di bawah batas minimum";
    case "vendor_unreachable":
      return "Program timbangan vendor tidak berjalan";
    case "vendor_timeout":
      return "Program timbangan vendor tidak menjawab";
    case "vendor_invalid_response":
      return "Data dari program timbangan tidak dikenali";
    case "origin_not_allowed":
      return "Situs ini belum diizinkan di config bridge";
    case "invalid_token":
      return "Token bridge salah";
    case "rate_limited":
      return "Terlalu banyak permintaan ke bridge";
    case "aborted":
      return "Dibatalkan";
    default:
      return "Jawaban timbangan tidak dikenali";
  }
}
