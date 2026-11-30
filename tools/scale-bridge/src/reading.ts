/**
 * Pure functions that turn a vendor JSON body into a bridge reading.
 * No I/O and no clock access: `now` is passed in, so tests need no timers.
 */
import { UNIT_TO_KG, type BridgeConfig, type FlagValue } from "./config.ts";

export type RejectReason = "not_stable" | "stale_reading" | "stable_flag_missing" | "below_minimum";

export interface WeightReading {
  ok: true;
  accepted: boolean;
  weight: number;
  unit: "kg";
  stable: boolean;
  timestamp: string | null;
  ageSeconds: number | null;
  unchangedForSeconds: number | null;
  reason?: RejectReason;
  source: "vendor";
}

/** Thrown when the vendor body has no usable weight; mapped to 502. */
export class InvalidVendorResponse extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "InvalidVendorResponse";
  }
}

/** Read a dot path such as "data.weight" or "items.0.value". */
export function getPath(obj: unknown, path: string): unknown {
  if (path === "") return undefined;
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    if (!Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/**
 * Accept a finite number, or a numeric string with ONE decimal separator
 * ("12340", "12,5", "12.5", " 12340 "). Rejects NaN, Infinity, negatives
 * and ambiguous strings such as "1.234,5". Returns null when unusable.
 */
export function parseWeightValue(v: unknown): number | null {
  let n: number;
  if (typeof v === "number") {
    n = v;
  } else if (typeof v === "string") {
    // No unit suffixes: a "g" in the string must never be silently read as kg.
    const m = /^\s*([+-]?\d+(?:[.,]\d+)?)\s*$/.exec(v);
    if (!m) return null;
    n = Number(m[1].replace(",", "."));
  } else {
    return null;
  }
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

export function toKg(raw: number, cfg: Pick<BridgeConfig, "inputUnit" | "multiplier" | "decimals">): number {
  const kg = raw * UNIT_TO_KG[cfg.inputUnit] * cfg.multiplier;
  const f = 10 ** cfg.decimals;
  // Round half away from zero; weights are never negative here.
  const rounded = Math.round((kg + Number.EPSILON) * f) / f;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function flagMatches(value: unknown, list: FlagValue[]): boolean {
  return list.some((x) => x === value || (typeof value === "string" && typeof x === "string" && x === value.trim()));
}

/** true / false, or null when the flag is missing or not recognised. */
export function readStable(body: unknown, cfg: BridgeConfig): boolean | null {
  if (cfg.stableField === "") return null;
  const v = getPath(body, cfg.stableField);
  if (v === undefined || v === null) return null;
  if (flagMatches(v, cfg.stableTrueValues)) return true;
  if (cfg.stableFalseValues.length === 0) return false;
  if (flagMatches(v, cfg.stableFalseValues)) return false;
  return null;
}

/**
 * Parse ISO strings, epoch seconds or epoch milliseconds (number or numeric
 * string). A string without a zone is read in the PC's local time zone.
 */
export function parseTimestamp(v: unknown): Date | null {
  if (typeof v === "number" || (typeof v === "string" && /^\s*\d{9,13}(\.\d+)?\s*$/.test(v))) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return null;
    const ms = n < 1e11 ? n * 1000 : n; // < 1e11 → seconds
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof v === "string" && v.trim() !== "") {
    const d = new Date(v.trim().replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, "$1T$2"));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Remembers when the weight value last changed (used when there is no vendor timestamp). */
export class ChangeTracker {
  private lastValue: number | null = null;
  private lastChangeAt = 0;

  /** Record a fresh vendor observation. */
  observe(weight: number, nowMs: number): void {
    if (this.lastValue === null || weight !== this.lastValue) {
      this.lastValue = weight;
      this.lastChangeAt = nowMs;
    }
  }

  unchangedForSeconds(nowMs: number): number | null {
    if (this.lastValue === null) return null;
    return Math.max(0, Math.round((nowMs - this.lastChangeAt) / 100) / 10);
  }
}

/**
 * Build the bridge response for one vendor body. `tracker` must already have
 * observed this body's weight if it came from a fresh vendor call.
 */
export function evaluateReading(body: unknown, cfg: BridgeConfig, nowMs: number, tracker: ChangeTracker): WeightReading {
  if (body === null || typeof body !== "object") {
    throw new InvalidVendorResponse("vendor body is not a JSON object");
  }
  const rawWeight = getPath(body, cfg.weightField);
  if (rawWeight === undefined) throw new InvalidVendorResponse(`field "${cfg.weightField}" not found`);
  const parsed = parseWeightValue(rawWeight);
  if (parsed === null) throw new InvalidVendorResponse(`field "${cfg.weightField}" is not a usable weight`);
  const weight = toKg(parsed, cfg);

  const stableFlag = readStable(body, cfg);
  const stable = stableFlag === true;

  let timestamp: string | null = null;
  let ageSeconds: number | null = null;
  let stale = false;
  if (cfg.timestampField !== "") {
    const ts = parseTimestamp(getPath(body, cfg.timestampField));
    if (ts === null) {
      // Configured but unreadable: we cannot prove freshness, so do not accept.
      stale = true;
    } else {
      timestamp = ts.toISOString();
      ageSeconds = Math.round((nowMs - ts.getTime()) / 100) / 10;
      // Also refuse readings dated far in the future (clock problems).
      stale = ageSeconds > cfg.maxAgeSeconds || ageSeconds < -cfg.maxAgeSeconds;
    }
  }

  const unchangedForSeconds = tracker.unchangedForSeconds(nowMs);
  if (cfg.timestampField === "" && cfg.maxUnchangedSeconds > 0 && unchangedForSeconds !== null) {
    stale = unchangedForSeconds > cfg.maxUnchangedSeconds;
  }

  let reason: RejectReason | undefined;
  if (cfg.requireStable && stableFlag === null) reason = "stable_flag_missing";
  else if (cfg.requireStable && !stable) reason = "not_stable";
  else if (stale) reason = "stale_reading";
  else if (cfg.rejectBelowKg > 0 && weight < cfg.rejectBelowKg) reason = "below_minimum";

  const out: WeightReading = {
    ok: true,
    accepted: reason === undefined,
    weight,
    unit: "kg",
    stable,
    timestamp,
    ageSeconds,
    unchangedForSeconds,
    source: "vendor",
  };
  if (reason) out.reason = reason;
  return out;
}
