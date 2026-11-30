import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BIND_HOST } from "../src/server.ts";
import { deadPort, http, makeClock, ORIGIN, startBridge, startMockVendor, type MockVendor } from "./helpers.ts";

let vendor: MockVendor;
const cleanups: (() => Promise<void>)[] = [];
beforeEach(async () => {
  vendor = await startMockVendor();
  cleanups.push(() => vendor.close());
});
afterEach(async () => {
  vi.useRealTimers();
  while (cleanups.length) await cleanups.pop()!();
});

async function bridgeFor(over: Record<string, unknown> = {}, deps = {}) {
  const b = await startBridge({ vendorUrl: vendor.url, ...over }, deps);
  cleanups.push(() => b.bridge.close());
  return b;
}
const withOrigin = { Origin: ORIGIN };

describe("GET /weight against the mock vendor", () => {
  it("normal JSON → 200 accepted with the documented shape", async () => {
    vendor.set({ status: "success", data: { weight: 12340, stable: true } });
    const { port } = await bridgeFor();
    const r = await http(port, { headers: withOrigin });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: true, accepted: true, weight: 12340, unit: "kg", stable: true, timestamp: null, ageSeconds: null, source: "vendor" });
    expect(r.body).toHaveProperty("unchangedForSeconds");
  });
  it("numeric string with comma", async () => {
    vendor.set({ data: { weight: "12340,4", stable: "1" } });
    const { port } = await bridgeFor({ decimals: 1 });
    expect((await http(port)).body).toMatchObject({ accepted: true, weight: 12340.4 });
  });
  it("nested field", async () => {
    vendor.set({ payload: { reading: { kg: 500, flags: { stable: "STABLE" } } } });
    const { port } = await bridgeFor({ weightField: "payload.reading.kg", stableField: "payload.reading.flags.stable" });
    expect((await http(port)).body).toMatchObject({ accepted: true, weight: 500 });
  });
  it("wrong field → 502 vendor_invalid_response", async () => {
    vendor.set({ data: { berat: 1, stable: true } });
    const { port } = await bridgeFor();
    expect(await http(port)).toMatchObject({ status: 502, body: { ok: false, reason: "vendor_invalid_response" } });
  });
  it("non-JSON → 502", async () => {
    vendor.setRaw("<html>Internal error</html>");
    const { port } = await bridgeFor();
    expect(await http(port)).toMatchObject({ status: 502, body: { ok: false, reason: "vendor_invalid_response" } });
  });
  it("empty body → 502", async () => {
    vendor.setRaw("");
    const { port } = await bridgeFor();
    expect(await http(port)).toMatchObject({ status: 502, body: { reason: "vendor_invalid_response" } });
  });
  it("vendor down → 503 vendor_unreachable", async () => {
    const { port } = await bridgeFor({ vendorUrl: `http://127.0.0.1:${await deadPort()}/api/weight/last` });
    expect(await http(port)).toMatchObject({ status: 503, body: { ok: false, reason: "vendor_unreachable" } });
  });
  it("slow vendor → 504 vendor_timeout (fake timers)", async () => {
    let called!: () => void;
    const fetchCalled = new Promise<void>((r) => (called = r));
    const hanging = ((_u: string, init?: RequestInit) => {
      called();
      return new Promise((_res, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("aborted"))));
    }) as unknown as typeof fetch;
    const { port } = await bridgeFor({ vendorTimeoutMs: 3000 }, { fetchImpl: hanging });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pending = http(port);
    await fetchCalled;
    await vi.advanceTimersByTimeAsync(3000);
    expect(await pending).toMatchObject({ status: 504, body: { ok: false, reason: "vendor_timeout" } });
  });
  it("not stable → 200 accepted:false with weight for progress", async () => {
    vendor.set({ data: { weight: 11990, stable: false } });
    const { port } = await bridgeFor();
    expect((await http(port)).body).toMatchObject({ ok: true, accepted: false, reason: "not_stable", weight: 11990, stable: false });
  });
  it("stable flag missing → stable_flag_missing", async () => {
    vendor.set({ data: { weight: 11990 } });
    const { port } = await bridgeFor();
    expect((await http(port)).body).toMatchObject({ accepted: false, reason: "stable_flag_missing" });
  });
  it("stable but stale vendor timestamp → stale_reading", async () => {
    const clock = makeClock();
    vendor.set({ data: { weight: 9000, stable: true, at: new Date(clock.now() - 120_000).toISOString() } });
    const { port } = await bridgeFor({ timestampField: "data.at", maxAgeSeconds: 10 }, { now: clock.now });
    expect((await http(port)).body).toMatchObject({ accepted: false, reason: "stale_reading", stable: true, ageSeconds: 120 });
  });
  it("no timestamp: unchanged value over time, with maxUnchangedSeconds", async () => {
    const clock = makeClock();
    vendor.set({ data: { weight: 9000, stable: true } });
    const { port } = await bridgeFor({ maxUnchangedSeconds: 30 }, { now: clock.now });
    expect((await http(port)).body).toMatchObject({ accepted: true, unchangedForSeconds: 0 });
    clock.advance(20_000);
    expect((await http(port)).body).toMatchObject({ accepted: true, unchangedForSeconds: 20 });
    clock.advance(15_000);
    expect((await http(port)).body).toMatchObject({ accepted: false, reason: "stale_reading", unchangedForSeconds: 35 });
    vendor.set({ data: { weight: 9100, stable: true } });
    clock.advance(1000);
    expect((await http(port)).body).toMatchObject({ accepted: true, unchangedForSeconds: 0 });
  });
  it("below minimum → below_minimum", async () => {
    vendor.set({ data: { weight: 3, stable: true } });
    const { port } = await bridgeFor({ rejectBelowKg: 50 });
    expect((await http(port)).body).toMatchObject({ accepted: false, reason: "below_minimum", weight: 3 });
  });
  it("unit conversion (g → kg) and decimals", async () => {
    vendor.set({ data: { weight: 12345678, stable: true } });
    const { port } = await bridgeFor({ inputUnit: "g", decimals: 1 });
    expect((await http(port)).body).toMatchObject({ accepted: true, weight: 12345.7 });
  });
  it("caches the vendor for cacheMs (polling does not hammer the vendor)", async () => {
    const clock = makeClock();
    vendor.set({ data: { weight: 1, stable: true } });
    const { port } = await bridgeFor({ cacheMs: 400 }, { now: clock.now });
    await http(port);
    await http(port);
    await http(port);
    expect(vendor.hits).toBe(1);
    clock.advance(400);
    await http(port);
    expect(vendor.hits).toBe(2);
  });
  it("never leaks stack traces and logs only timestamp + result (no token)", async () => {
    vendor.setRaw("garbage");
    const token = "s3cret-token-0123456789";
    const { port, logs } = await bridgeFor({ token });
    const r = await http(port, { headers: { "X-Bridge-Token": token } });
    expect(r.text).not.toMatch(/at .*\.ts|Error:|stack/i);
    expect(logs.join("\n")).not.toContain(token);
    expect(logs[0]).toMatch(/^\d{4}-\d{2}-\d{2}T\S+Z GET \/weight 502 vendor_invalid_response \d+ms$/);
  });
});

describe("GET /health", () => {
  it("answers without an Origin and reports vendor reachability", async () => {
    vendor.set({ data: { weight: 1, stable: true } });
    const { port } = await bridgeFor();
    expect(await http(port, { path: "/health" })).toMatchObject({ status: 200, body: { ok: true, version: "1.0.0", vendorReachable: true } });
  });
  it("vendorReachable false when the vendor is down", async () => {
    const { port } = await bridgeFor({ vendorUrl: `http://127.0.0.1:${await deadPort()}/x` });
    expect((await http(port, { path: "/health" })).body).toMatchObject({ ok: true, vendorReachable: false });
  });
});

describe("CORS", () => {
  it("allowed origin gets the exact origin reflected, Vary: Origin, no credentials", async () => {
    vendor.set({ data: { weight: 1, stable: true } });
    const { port } = await bridgeFor();
    const r = await http(port, { headers: withOrigin });
    expect(r.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(r.headers["vary"]).toBe("Origin");
    expect(r.headers["access-control-allow-credentials"]).toBeUndefined();
  });
  it("disallowed origin → 403 on /weight with no CORS headers", async () => {
    vendor.set({ data: { weight: 1, stable: true } });
    const { port } = await bridgeFor();
    const r = await http(port, { headers: { Origin: "https://evil.example.net" } });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ ok: false, reason: "origin_not_allowed" });
    expect(Object.keys(r.headers).filter((h) => h.startsWith("access-control-"))).toEqual([]);
    expect(vendor.hits).toBe(0);
  });
  it("never answers with a wildcard, whatever the origin", async () => {
    vendor.set({ data: { weight: 1, stable: true } });
    const { port } = await bridgeFor();
    for (const o of [ORIGIN, "null", "https://evil.example.net", "*"]) {
      for (const method of ["GET", "OPTIONS"]) {
        const r = await http(port, { method, headers: { Origin: o, "Access-Control-Request-Method": "GET" } });
        expect(r.headers["access-control-allow-origin"]).not.toBe("*");
      }
    }
  });
  it("preflight for an allowed origin without Private Network header", async () => {
    const { port } = await bridgeFor();
    const r = await http(port, { method: "OPTIONS", headers: { ...withOrigin, "Access-Control-Request-Method": "GET" } });
    expect(r.status).toBe(204);
    expect(r.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(r.headers["access-control-allow-methods"]).toBe("GET, OPTIONS");
    expect(r.headers["access-control-allow-headers"]).toBeUndefined();
    expect(r.headers["access-control-allow-private-network"]).toBeUndefined();
  });
  it("preflight with Access-Control-Request-Private-Network: true", async () => {
    const { port } = await bridgeFor();
    const r = await http(port, {
      method: "OPTIONS",
      headers: { ...withOrigin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Private-Network": "true" },
    });
    expect(r.status).toBe(204);
    expect(r.headers["access-control-allow-private-network"]).toBe("true");
  });
  it("preflight from a disallowed origin → 403 without CORS headers", async () => {
    const { port } = await bridgeFor();
    const r = await http(port, { method: "OPTIONS", headers: { Origin: "https://evil.example.net", "Access-Control-Request-Method": "GET", "Access-Control-Request-Private-Network": "true" } });
    expect(r.status).toBe(403);
    expect(r.headers["access-control-allow-origin"]).toBeUndefined();
    expect(r.headers["access-control-allow-private-network"]).toBeUndefined();
  });
  it("preflight asking for an unlisted header or method is refused", async () => {
    const { port } = await bridgeFor();
    expect((await http(port, { method: "OPTIONS", headers: { ...withOrigin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization" } })).status).toBe(403);
    expect((await http(port, { method: "OPTIONS", headers: { ...withOrigin, "Access-Control-Request-Method": "POST" } })).status).toBe(405);
  });
  it("non-GET methods → 405 with Allow header", async () => {
    const { port } = await bridgeFor();
    for (const method of ["POST", "PUT", "DELETE", "PATCH", "HEAD"]) {
      const r = await http(port, { method, headers: withOrigin });
      expect(r.status).toBe(405);
      expect(r.headers["allow"]).toBe("GET, OPTIONS");
    }
  });
  it("token: required on /weight when configured, allowed in preflight, not needed for /health", async () => {
    vendor.set({ data: { weight: 1, stable: true } });
    const token = "0123456789abcdef-token";
    const { port } = await bridgeFor({ token });
    expect((await http(port, { headers: withOrigin })).status).toBe(401);
    expect((await http(port, { headers: { ...withOrigin, "X-Bridge-Token": "wrong-token-wrong-tok" } })).status).toBe(401);
    expect((await http(port, { headers: { ...withOrigin, "X-Bridge-Token": token } })).status).toBe(200);
    expect((await http(port, { path: "/health" })).status).toBe(200);
    const pre = await http(port, { method: "OPTIONS", headers: { ...withOrigin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "x-bridge-token" } });
    expect(pre.status).toBe(204);
    expect(pre.headers["access-control-allow-headers"]).toBe("x-bridge-token");
  });
});

describe("security", () => {
  it("listens on loopback 127.0.0.1 only", async () => {
    const { bridge } = await bridgeFor();
    const addr = bridge.server.address();
    expect(BIND_HOST).toBe("127.0.0.1");
    expect(addr).toMatchObject({ address: "127.0.0.1", family: "IPv4" });
  });
  it("rejects a foreign Host header (DNS rebinding)", async () => {
    vendor.set({ data: { weight: 1, stable: true } });
    const { port } = await bridgeFor();
    expect((await http(port, { headers: { Host: "attacker.example.com" } })).status).toBe(403);
    expect((await http(port, { headers: { Host: `127.0.0.1:${port}` } })).status).toBe(200);
  });
  it("rate limits bursts (about 20 req/s)", async () => {
    const clock = makeClock();
    vendor.set({ data: { weight: 1, stable: true } });
    const { port } = await bridgeFor({ cacheMs: 1000 }, { now: clock.now });
    const statuses: number[] = [];
    for (let i = 0; i < 45; i++) statuses.push((await http(port)).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(40); // burst = 2 × 20
    expect(statuses.filter((s) => s === 429)).toHaveLength(5);
    clock.advance(1000);
    expect((await http(port)).status).toBe(200);
  });
  it("unknown path → 404", async () => {
    const { port } = await bridgeFor();
    expect((await http(port, { path: "/admin" })).status).toBe(404);
  });
});
