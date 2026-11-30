import { describe, expect, it } from "vitest";
import { validateConfig, type BridgeConfig } from "../src/config.ts";
import { ChangeTracker, evaluateReading, getPath, InvalidVendorResponse, parseTimestamp, parseWeightValue, toKg } from "../src/reading.ts";

const cfg = (o: Partial<BridgeConfig> = {}) => validateConfig({ allowedOrigins: ["https://a.example.com"], ...o }).config;
const T0 = Date.parse("2026-11-30T08:00:00Z");

function evalOnce(body: unknown, c: BridgeConfig, now = T0, tracker = new ChangeTracker()) {
  const w = parseWeightValue(getPath(body, c.weightField));
  if (w !== null) tracker.observe(toKg(w, c), now);
  return evaluateReading(body, c, now, tracker);
}

describe("value parsing", () => {
  it("accepts numbers and numeric strings with dot or comma", () => {
    expect(parseWeightValue(12340)).toBe(12340);
    expect(parseWeightValue("12340")).toBe(12340);
    expect(parseWeightValue("12,5")).toBe(12.5);
    expect(parseWeightValue(" 12.5 ")).toBe(12.5);
  });
  it("rejects NaN, negatives, ambiguous and non-numeric values", () => {
    for (const v of [NaN, Infinity, -1, "-3", "1.234,5", "abc", "", null, undefined, true, {}, "12 kg"]) {
      expect(parseWeightValue(v)).toBeNull();
    }
  });
  it("reads nested dot paths, including array indexes", () => {
    expect(getPath({ a: { b: [{ c: 7 }] } }, "a.b.0.c")).toBe(7);
    expect(getPath({ a: 1 }, "a.b")).toBeUndefined();
    expect(getPath({ a: 1 }, "")).toBeUndefined();
  });
  it("parses ISO, epoch seconds and epoch milliseconds", () => {
    expect(parseTimestamp("2026-11-30T08:00:00Z")?.getTime()).toBe(T0);
    expect(parseTimestamp(T0 / 1000)?.getTime()).toBe(T0);
    expect(parseTimestamp(T0)?.getTime()).toBe(T0);
    expect(parseTimestamp(String(T0))?.getTime()).toBe(T0);
    expect(parseTimestamp("not a date")).toBeNull();
  });
});

describe("unit conversion and decimals", () => {
  it("converts g, kuintal and ton to kg and rounds", () => {
    expect(toKg(12345, { inputUnit: "g", multiplier: 1, decimals: 0 })).toBe(12);
    expect(toKg(12345, { inputUnit: "g", multiplier: 1, decimals: 2 })).toBe(12.35);
    expect(toKg(123.4, { inputUnit: "kuintal", multiplier: 1, decimals: 0 })).toBe(12340);
    expect(toKg(1.5, { inputUnit: "ton", multiplier: 1, decimals: 0 })).toBe(1500);
    expect(toKg(1234, { inputUnit: "kg", multiplier: 10, decimals: 0 })).toBe(12340);
    expect(toKg(12340.6, { inputUnit: "kg", multiplier: 1, decimals: 0 })).toBe(12341);
  });
  it("applies conversion in a full reading", () => {
    const r = evalOnce({ data: { weight: "123,4", stable: true } }, cfg({ inputUnit: "kuintal" }));
    expect(r).toMatchObject({ accepted: true, weight: 12340, unit: "kg" });
  });
});

describe("acceptance rules", () => {
  it("normal JSON, stable now → accepted", () => {
    const r = evalOnce({ data: { weight: 12340, stable: true } }, cfg());
    expect(r).toEqual({ ok: true, accepted: true, weight: 12340, unit: "kg", stable: true, timestamp: null, ageSeconds: null, unchangedForSeconds: 0, source: "vendor" });
  });
  it("nested custom field paths", () => {
    const r = evalOnce({ result: { scale: { gross: "8000" }, state: "STABLE" } }, cfg({ weightField: "result.scale.gross", stableField: "result.state" }));
    expect(r).toMatchObject({ accepted: true, weight: 8000, stable: true });
  });
  it("not stable → accepted false, reason not_stable, weight still reported", () => {
    const r = evalOnce({ data: { weight: 12000, stable: false } }, cfg());
    expect(r).toMatchObject({ accepted: false, reason: "not_stable", weight: 12000, stable: false });
  });
  it("stable flag missing → stable_flag_missing", () => {
    const r = evalOnce({ data: { weight: 12000 } }, cfg());
    expect(r).toMatchObject({ accepted: false, reason: "stable_flag_missing" });
  });
  it("unrecognised flag value with stableFalseValues set → stable_flag_missing", () => {
    const c = cfg({ stableFalseValues: [false, "MOTION"] });
    expect(evalOnce({ data: { weight: 1, stable: "MOTION" } }, c)).toMatchObject({ reason: "not_stable" });
    expect(evalOnce({ data: { weight: 1, stable: "??" } }, c)).toMatchObject({ reason: "stable_flag_missing" });
  });
  it("requireStable false accepts without a flag", () => {
    const r = evalOnce({ data: { weight: 5000 } }, cfg({ requireStable: false }));
    expect(r).toMatchObject({ accepted: true, stable: false });
  });
  it("stable but stale (vendor timestamp older than maxAgeSeconds) → stale_reading", () => {
    const c = cfg({ timestampField: "data.ts", maxAgeSeconds: 10 });
    const fresh = evalOnce({ data: { weight: 9000, stable: true, ts: new Date(T0 - 3000).toISOString() } }, c);
    expect(fresh).toMatchObject({ accepted: true, ageSeconds: 3 });
    const old = evalOnce({ data: { weight: 9000, stable: true, ts: new Date(T0 - 60_000).toISOString() } }, c);
    expect(old).toMatchObject({ accepted: false, reason: "stale_reading", stable: true, ageSeconds: 60, timestamp: "2026-11-30T07:59:00.000Z" });
  });
  it("timestamp configured but missing/unreadable → stale_reading", () => {
    const c = cfg({ timestampField: "data.ts" });
    expect(evalOnce({ data: { weight: 1, stable: true } }, c)).toMatchObject({ accepted: false, reason: "stale_reading", timestamp: null });
  });
  it("timestamp far in the future → stale_reading", () => {
    const c = cfg({ timestampField: "data.ts", maxAgeSeconds: 10 });
    expect(evalOnce({ data: { weight: 1, stable: true, ts: T0 + 120_000 } }, c)).toMatchObject({ reason: "stale_reading" });
  });
  it("no timestamp: unchangedForSeconds grows while the value stays the same; maxUnchangedSeconds off by default", () => {
    const tracker = new ChangeTracker();
    const body = { data: { weight: 7000, stable: true } };
    expect(evalOnce(body, cfg(), T0, tracker).unchangedForSeconds).toBe(0);
    const later = evalOnce(body, cfg(), T0 + 45_000, tracker);
    expect(later).toMatchObject({ accepted: true, unchangedForSeconds: 45 });
    // value changes → counter resets
    expect(evalOnce({ data: { weight: 7010, stable: true } }, cfg(), T0 + 46_000, tracker).unchangedForSeconds).toBe(0);
  });
  it("no timestamp with maxUnchangedSeconds → stale_reading after the limit", () => {
    const tracker = new ChangeTracker();
    const c = cfg({ maxUnchangedSeconds: 30 });
    const body = { data: { weight: 7000, stable: true } };
    expect(evalOnce(body, c, T0, tracker).accepted).toBe(true);
    expect(evalOnce(body, c, T0 + 29_000, tracker).accepted).toBe(true);
    expect(evalOnce(body, c, T0 + 31_000, tracker)).toMatchObject({ accepted: false, reason: "stale_reading", unchangedForSeconds: 31 });
  });
  it("below minimum → below_minimum (only when rejectBelowKg > 0)", () => {
    expect(evalOnce({ data: { weight: 20, stable: true } }, cfg()).accepted).toBe(true);
    expect(evalOnce({ data: { weight: 20, stable: true } }, cfg({ rejectBelowKg: 50 }))).toMatchObject({ accepted: false, reason: "below_minimum", weight: 20 });
  });
  it("wrong field / non-object body → InvalidVendorResponse", () => {
    expect(() => evalOnce({ data: { berat: 1 } }, cfg())).toThrow(InvalidVendorResponse);
    expect(() => evalOnce({ data: { weight: "abc" } }, cfg())).toThrow(InvalidVendorResponse);
    expect(() => evalOnce({ data: { weight: -5 } }, cfg())).toThrow(InvalidVendorResponse);
    expect(() => evalOnce("12340", cfg())).toThrow(InvalidVendorResponse);
    expect(() => evalOnce(null, cfg())).toThrow(InvalidVendorResponse);
  });
});

describe("config validation", () => {
  it("defaults are valid; placeholder origins become warnings", () => {
    const l = validateConfig({ allowedOrigins: ["https://<production-domain>", "https://app.example.com"] });
    expect([...l.exactOrigins]).toEqual(["https://app.example.com"]);
    expect(l.warnings.join(" ")).toMatch(/placeholder/);
  });
  it("collects clear errors", () => {
    try {
      validateConfig({ bridgePort: "abc", inputUnit: "lbs", allowedOrigins: ["*", "https://x.com/path"], token: "short", weightField: "<field>" });
      throw new Error("expected ConfigError");
    } catch (e) {
      const msg = (e as Error).message;
      expect(msg).toMatch(/"bridgePort" must be a whole number/);
      expect(msg).toMatch(/"inputUnit" must be one of/);
      expect(msg).toMatch(/"\*" is not allowed/);
      expect(msg).toMatch(/scheme \+ host/);
      expect(msg).toMatch(/"token" must be empty/);
      expect(msg).toMatch(/placeholder/);
    }
  });
  it("preview wildcards only work with allowPreviewOrigins", () => {
    const off = validateConfig({ allowedOrigins: ["https://app-*.vercel.app"] });
    expect(off.previewPatterns).toHaveLength(0);
    const on = validateConfig({ allowedOrigins: ["https://app-*.vercel.app"], allowPreviewOrigins: true });
    expect(on.previewPatterns[0].test("https://app-git-feat-x.vercel.app")).toBe(true);
    expect(on.previewPatterns[0].test("https://app-x.evil.vercel.app.attacker.com")).toBe(false);
    expect(on.previewPatterns[0].test("https://evil.com/app-x.vercel.app")).toBe(false);
  });
  it("warns about unknown keys", () => {
    expect(validateConfig({ weigthField: "x" }).warnings.join(" ")).toMatch(/unknown key "weigthField"/);
  });
});
