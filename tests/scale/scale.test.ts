/**
 * lib/scale.ts + lib/scaleFieldController.ts with a mocked bridge (no network, fake timers).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchScaleWeight,
  parseScaleResponse,
  SCALE_FALLBACK_WEIGHT,
  waitForStableWeight,
  type ScaleReading,
  type WaitOptions,
} from "@/lib/scale";
import { createScaleFieldController, fallbackToastMessage, type ScaleFieldResult, type ScaleFieldStatus } from "@/lib/scaleFieldController";

const URL_ = "http://localhost:17801/weight";

const reading = (o: Record<string, unknown>) => ({ ok: true, unit: "kg", source: "vendor", timestamp: null, ageSeconds: null, unchangedForSeconds: 0, ...o });
const STABLE = (w = 12340) => reading({ accepted: true, weight: w, stable: true });
const MOVING = (w = 12000) => reading({ accepted: false, weight: w, stable: false, reason: "not_stable" });
const STALE = (w = 9000) => reading({ accepted: false, weight: w, stable: true, reason: "stale_reading" });
const NO_FLAG = (w = 9000) => reading({ accepted: false, weight: w, stable: false, reason: "stable_flag_missing" });

type Step = { status?: number; body?: unknown; delayMs?: number } | "offline";

/** Scripted bridge. Each call takes the next step (last step repeats). Honours AbortSignal. */
function scriptedFetch(steps: Step[]) {
  let i = 0;
  let inFlight = 0;
  const stats = { calls: 0, maxInFlight: 0 };
  const impl = ((_url: string, init?: RequestInit) => {
    const step = steps[Math.min(i++, steps.length - 1)];
    stats.calls++;
    inFlight++;
    stats.maxInFlight = Math.max(stats.maxInFlight, inFlight);
    return new Promise<Response>((resolve, reject) => {
      const finish = () => {
        inFlight--;
        if (step === "offline") reject(new TypeError("Failed to fetch"));
        else resolve(new Response(JSON.stringify(step.body), { status: step.status ?? 200 }));
      };
      const t = step !== "offline" && step.delayMs ? setTimeout(finish, step.delayMs) : null;
      init?.signal?.addEventListener("abort", () => {
        if (t) clearTimeout(t);
        inFlight--;
        reject(new DOMException("aborted", "AbortError"));
      });
      if (!t) queueMicrotask(finish);
    });
  }) as unknown as typeof fetch;
  return { impl, stats };
}

const base = (impl: typeof fetch, extra: Partial<WaitOptions> = {}): WaitOptions => ({ url: URL_, fetchImpl: impl, pollIntervalMs: 1000, timeoutMs: 15000, ...extra });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("parseScaleResponse", () => {
  it("bridge shape: accepted / not accepted / error", () => {
    expect(parseScaleResponse(STABLE())).toEqual({ accepted: true, weight: 12340, stable: true, reason: null });
    expect(parseScaleResponse(MOVING())).toEqual({ accepted: false, weight: 12000, stable: false, reason: "not_stable" });
    expect(parseScaleResponse({ ok: false, reason: "vendor_unreachable" })).toEqual({ accepted: false, weight: null, stable: null, reason: "vendor_unreachable" });
    expect(parseScaleResponse({ ok: false, reason: "weird" }).reason).toBe("invalid_response");
  });
  it("legacy vendor shape { data: { weight } } is still accepted", () => {
    expect(parseScaleResponse({ data: { weight: 7000 } })).toMatchObject({ accepted: true, weight: 7000 });
    expect(parseScaleResponse({ data: { weight: "7000" } })).toMatchObject({ accepted: false, reason: "invalid_response" });
    expect(parseScaleResponse(null)).toMatchObject({ accepted: false, reason: "invalid_response" });
  });
});

describe("waitForStableWeight", () => {
  it("stable immediately → weight, no fallback, one request", async () => {
    const { impl, stats } = scriptedFetch([{ body: STABLE() }]);
    await expect(waitForStableWeight(base(impl))).resolves.toEqual({ weight: 12340, isFallback: false, reason: null });
    expect(stats.calls).toBe(1);
  });

  it("becomes stable after N polls; reports live values; never overlaps", async () => {
    const { impl, stats } = scriptedFetch([{ body: MOVING(11000) }, { body: MOVING(12000) }, { body: MOVING(12300) }, { body: STABLE(12340) }]);
    const progress: ScaleReading[] = [];
    const p = waitForStableWeight(base(impl, { onProgress: (r) => progress.push(r) }));
    await vi.advanceTimersByTimeAsync(3000);
    await expect(p).resolves.toEqual({ weight: 12340, isFallback: false, reason: null });
    expect(stats.calls).toBe(4);
    expect(stats.maxInFlight).toBe(1);
    expect(progress.map((r) => r.weight)).toEqual([11000, 12000, 12300]);
  });

  it("slow bridge answers never overlap", async () => {
    const { impl, stats } = scriptedFetch([{ body: MOVING(), delayMs: 2500 }, { body: MOVING(), delayMs: 2500 }, { body: STABLE(), delayMs: 2500 }]);
    const p = waitForStableWeight(base(impl, { pollIntervalMs: 500 }));
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(p).resolves.toMatchObject({ isFallback: false });
    expect(stats.maxInFlight).toBe(1);
  });

  it("never stable → timeout → fallback 5 with reason 'timeout'", async () => {
    const { impl, stats } = scriptedFetch([{ body: MOVING() }]);
    const p = waitForStableWeight(base(impl));
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(p).resolves.toEqual({ weight: SCALE_FALLBACK_WEIGHT, isFallback: true, reason: "timeout" });
    expect(stats.calls).toBe(15); // t = 0..14 s
    // nothing keeps running afterwards
    await vi.advanceTimersByTimeAsync(10_000);
    expect(stats.calls).toBe(15);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stable but stale → keeps polling, then fallback with reason stale_reading", async () => {
    const { impl } = scriptedFetch([{ body: STALE() }]);
    const p = waitForStableWeight(base(impl));
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(p).resolves.toEqual({ weight: 5, isFallback: true, reason: "stale_reading" });
  });

  it("stale, then a fresh stable reading arrives → accepted", async () => {
    const { impl } = scriptedFetch([{ body: STALE() }, { body: STALE() }, { body: STABLE(15000) }]);
    const p = waitForStableWeight(base(impl));
    await vi.advanceTimersByTimeAsync(2000);
    await expect(p).resolves.toEqual({ weight: 15000, isFallback: false, reason: null });
  });

  it("stable flag missing → fails fast (config problem)", async () => {
    const { impl, stats } = scriptedFetch([{ body: NO_FLAG() }]);
    await expect(waitForStableWeight(base(impl))).resolves.toEqual({ weight: 5, isFallback: true, reason: "stable_flag_missing" });
    expect(stats.calls).toBe(1);
  });

  it("bridge offline → fails fast with bridge_offline", async () => {
    const { impl } = scriptedFetch(["offline"]);
    await expect(waitForStableWeight(base(impl))).resolves.toEqual({ weight: 5, isFallback: true, reason: "bridge_offline" });
  });

  it("vendor unreachable (503 from bridge) → fails fast", async () => {
    const { impl } = scriptedFetch([{ status: 503, body: { ok: false, reason: "vendor_unreachable" } }]);
    await expect(waitForStableWeight(base(impl))).resolves.toMatchObject({ isFallback: true, reason: "vendor_unreachable" });
  });

  it("vendor timeout (504) is retried", async () => {
    const { impl } = scriptedFetch([{ status: 504, body: { ok: false, reason: "vendor_timeout" } }, { body: STABLE() }]);
    const p = waitForStableWeight(base(impl));
    await vi.advanceTimersByTimeAsync(1000);
    await expect(p).resolves.toMatchObject({ isFallback: false, weight: 12340 });
  });

  it("a hanging request is cut at the overall deadline", async () => {
    const { impl } = scriptedFetch([{ body: STABLE(), delayMs: 60_000 }]);
    const p = waitForStableWeight(base(impl, { timeoutMs: 3000 }));
    await vi.advanceTimersByTimeAsync(3000);
    await expect(p).resolves.toEqual({ weight: 5, isFallback: true, reason: "timeout" });
  });

  it("abort mid-polling → reason 'aborted', no further requests, no timers left", async () => {
    const { impl, stats } = scriptedFetch([{ body: MOVING() }]);
    const ctrl = new AbortController();
    const p = waitForStableWeight(base(impl, { signal: ctrl.signal }));
    await vi.advanceTimersByTimeAsync(2500);
    const before = stats.calls;
    ctrl.abort();
    await expect(p).resolves.toMatchObject({ reason: "aborted" });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(stats.calls).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("no URL configured → not_configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_LOAD_URL", "");
    await expect(waitForStableWeight({ timeoutMs: 1000 })).resolves.toMatchObject({ isFallback: true, reason: "not_configured" });
  });

  it("reads interval/timeout from NEXT_PUBLIC_SCALE_* env", async () => {
    vi.stubEnv("NEXT_PUBLIC_SCALE_POLL_INTERVAL_MS", "500");
    vi.stubEnv("NEXT_PUBLIC_SCALE_STABLE_TIMEOUT_MS", "2000");
    const { impl, stats } = scriptedFetch([{ body: MOVING() }]);
    const p = waitForStableWeight({ url: URL_, fetchImpl: impl });
    await vi.advanceTimersByTimeAsync(2000);
    await expect(p).resolves.toMatchObject({ reason: "timeout" });
    expect(stats.calls).toBe(4); // 0, 0.5, 1, 1.5 s
  });
});

describe("fetchScaleWeight (old single-shot callers)", () => {
  it("accepted bridge reading → weight", async () => {
    vi.stubEnv("NEXT_PUBLIC_LOAD_URL", URL_);
    vi.stubGlobal("fetch", scriptedFetch([{ body: STABLE(8000) }]).impl);
    await expect(fetchScaleWeight()).resolves.toEqual({ weight: 8000, isFallback: false });
  });
  it("not accepted / offline / not configured → fallback 5", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("NEXT_PUBLIC_LOAD_URL", URL_);
    vi.stubGlobal("fetch", scriptedFetch([{ body: MOVING() }]).impl);
    await expect(fetchScaleWeight()).resolves.toEqual({ weight: 5, isFallback: true });
    vi.stubGlobal("fetch", scriptedFetch(["offline"]).impl);
    await expect(fetchScaleWeight()).resolves.toEqual({ weight: 5, isFallback: true });
    vi.stubEnv("NEXT_PUBLIC_LOAD_URL", "");
    await expect(fetchScaleWeight()).resolves.toEqual({ weight: 5, isFallback: true });
  });
  it("legacy direct vendor URL ({ data: { weight } }) still works", async () => {
    vi.stubEnv("NEXT_PUBLIC_LOAD_URL", "http://localhost:5101/api/weight/last");
    vi.stubGlobal("fetch", scriptedFetch([{ body: { status: "success", data: { weight: 4321 } } }]).impl);
    await expect(fetchScaleWeight()).resolves.toEqual({ weight: 4321, isFallback: false });
  });
});

describe("scale field controller (what the Bruto/Tara fields do)", () => {
  function setup(steps: Step[]) {
    const { impl, stats } = scriptedFetch(steps);
    const statuses: ScaleFieldStatus[] = [];
    const results: ScaleFieldResult[] = [];
    const c = createScaleFieldController({
      onStatus: (s) => statuses.push(s),
      onResult: (r) => results.push(r),
      waitOptions: { url: URL_, fetchImpl: impl, pollIntervalMs: 1000, timeoutMs: 15000 },
    });
    return { c, stats, statuses, results, last: () => statuses[statuses.length - 1] };
  }

  it("shows waiting + live value, then fills only the accepted weight", async () => {
    const { c, statuses, results, last } = setup([{ body: MOVING(11800) }, { body: STABLE(12340) }]);
    c.start();
    expect(last()).toEqual({ phase: "waiting", live: null, reason: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toEqual({ phase: "waiting", live: 11800, reason: "not_stable" });
    expect(results).toEqual([]); // live value is never committed
    await vi.advanceTimersByTimeAsync(1000);
    expect(results).toEqual([{ weight: 12340, isFallback: false, reason: null, keepValue: false }]);
    expect(last().phase).toBe("accepted");
    expect(statuses.some((s) => s.phase === "fallback")).toBe(false);
  });

  it("never stable → fallback 5 (field unlocked by the page) with reason; toast text", async () => {
    const { c, results, last } = setup([{ body: MOVING() }]);
    c.start();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(results).toEqual([{ weight: 5, isFallback: true, reason: "timeout", keepValue: false }]);
    expect(last()).toEqual({ phase: "fallback", live: null, reason: "timeout" });
    expect(fallbackToastMessage("Berat", results[0])).toBe("Timbangan belum stabil dalam batas waktu. Berat diisi default 5 Kg, mohon periksa/ubah manual.");
  });

  it("'Ambil ulang' after a fallback restarts polling and can then fill", async () => {
    const { c, results, stats } = setup(["offline", { body: STABLE(9999) }]);
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(results[0]).toMatchObject({ isFallback: true, reason: "bridge_offline" });
    c.start(); // retry button
    await vi.advanceTimersByTimeAsync(0);
    expect(results[1]).toMatchObject({ isFallback: false, weight: 9999 });
    expect(stats.calls).toBe(2);
  });

  it("retry while already polling restarts without overlapping requests", async () => {
    const { c, stats, results } = setup([{ body: MOVING(), delayMs: 800 }, { body: STABLE(5000), delayMs: 800 }]);
    c.start();
    await vi.advanceTimersByTimeAsync(400);
    c.start();
    await vi.advanceTimersByTimeAsync(2000);
    expect(stats.maxInFlight).toBe(1);
    expect(results).toEqual([{ weight: 5000, isFallback: false, reason: null, keepValue: false }]);
  });

  it("unmount (dispose) mid-polling → no result, no more requests, no timers", async () => {
    const { c, stats, results } = setup([{ body: MOVING() }]);
    c.start();
    await vi.advanceTimersByTimeAsync(2500);
    const n = stats.calls;
    c.dispose();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(stats.calls).toBe(n);
    expect(results).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("operator edits the field mid-polling → polling stops, value is never overwritten", async () => {
    const { c, stats, results, last } = setup([{ body: MOVING() }, { body: MOVING() }, { body: STABLE(12340) }]);
    c.start();
    await vi.advanceTimersByTimeAsync(1500);
    c.markEdited();
    expect(last().phase).toBe("edited");
    const n = stats.calls;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(results).toEqual([]);
    expect(stats.calls).toBe(n);
  });

  it("edit during an in-flight request: the late answer is ignored", async () => {
    const { c, results } = setup([{ body: STABLE(12340), delayMs: 2000 }]);
    c.start();
    await vi.advanceTimersByTimeAsync(1000);
    c.markEdited();
    await vi.advanceTimersByTimeAsync(5000);
    expect(results).toEqual([]);
  });

  it("a later fallback keeps an edited/confirmed/accepted value (keepValue)", async () => {
    const edited = setup(["offline"]);
    edited.c.markEdited();
    edited.c.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(edited.results[0]).toMatchObject({ isFallback: true, keepValue: true });
    expect(fallbackToastMessage("Tara", edited.results[0])).toMatch(/Tara yang sudah diisi tidak diubah/);

    const confirmed = setup(["offline"]);
    confirmed.c.markConfirmed(); // e.g. value loaded from the DB
    confirmed.c.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(confirmed.results[0]).toMatchObject({ keepValue: true });

    const accepted = setup([{ body: STABLE(7000) }, "offline"]);
    accepted.c.start();
    await vi.advanceTimersByTimeAsync(0);
    accepted.c.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(accepted.results.map((r) => r.keepValue)).toEqual([false, true]);
  });

  it("React StrictMode: dispose then attach keeps the controller usable", async () => {
    const { c, results } = setup([{ body: STABLE(4000) }]);
    c.start();
    c.dispose();
    c.attach();
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(results).toEqual([{ weight: 4000, isFallback: false, reason: null, keepValue: false }]);
  });

  it("setOnResult swaps the handler (latest React closure)", async () => {
    const { c, results } = setup([{ body: STABLE(4000) }]);
    const other: ScaleFieldResult[] = [];
    c.setOnResult((r) => other.push(r));
    c.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(results).toEqual([]);
    expect(other).toHaveLength(1);
  });
});
