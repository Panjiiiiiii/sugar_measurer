import { afterEach, describe, expect, it, vi } from "vitest";
import { VendorClient } from "../src/vendor.ts";

afterEach(() => vi.useRealTimers());

/** fetch stub that never answers but honours AbortSignal (a slow vendor). */
function hangingFetch() {
  const calls: number[] = [];
  const impl = ((_url: string, init?: RequestInit) => {
    calls.push(1);
    return new Promise((_res, rej) => {
      init?.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
    });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const okFetch = (body: string, status = 200) => vi.fn(async () => new Response(body, { status })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

describe("VendorClient", () => {
  it("slow vendor → vendor_timeout after vendorTimeoutMs (fake timers)", async () => {
    vi.useFakeTimers();
    const { impl } = hangingFetch();
    const c = new VendorClient({ url: "http://x", timeoutMs: 3000, cacheMs: 0, fetchImpl: impl });
    const p = c.get();
    await vi.advanceTimersByTimeAsync(2999);
    let settled = false;
    p.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toMatchObject({ ok: false, reason: "vendor_timeout" });
  });

  it("connection refused → vendor_unreachable", async () => {
    const impl = (async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    }) as unknown as typeof fetch;
    const c = new VendorClient({ url: "http://x", timeoutMs: 3000, cacheMs: 0, fetchImpl: impl });
    expect(await c.get()).toMatchObject({ ok: false, reason: "vendor_unreachable", detail: "ECONNREFUSED" });
  });

  it("non-JSON, empty body and HTTP 500 → vendor_invalid_response", async () => {
    for (const [body, status] of [["<html>", 200], ["", 200], ["   ", 200], ['{"a":1}', 500]] as const) {
      const c = new VendorClient({ url: "http://x", timeoutMs: 3000, cacheMs: 0, fetchImpl: okFetch(body, status) });
      expect(await c.get()).toMatchObject({ ok: false, reason: "vendor_invalid_response" });
    }
  });

  it("caches for cacheMs and shares one in-flight request", async () => {
    let t = 1000;
    const f = okFetch('{"data":{"weight":1}}');
    const c = new VendorClient({ url: "http://x", timeoutMs: 3000, cacheMs: 400, fetchImpl: f, now: () => t });
    const [a, b] = await Promise.all([c.get(), c.get()]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(a).toMatchObject({ ok: true, fresh: true });
    expect(b).toMatchObject({ ok: true, fresh: false });
    t += 399;
    await c.get();
    expect(f).toHaveBeenCalledTimes(1);
    t += 1;
    expect(await c.get()).toMatchObject({ fresh: true });
    expect(f).toHaveBeenCalledTimes(2);
  });
});
