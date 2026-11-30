/**
 * Calls the vendor endpoint with a timeout, caches the result for `cacheMs`
 * and shares one in-flight request between concurrent callers, so browser
 * polling never hammers the vendor service.
 */
export type VendorErrorReason = "vendor_unreachable" | "vendor_timeout" | "vendor_invalid_response";

export const STATUS_FOR_REASON: Record<VendorErrorReason, number> = {
  vendor_unreachable: 503,
  vendor_timeout: 504,
  vendor_invalid_response: 502,
};

export type VendorResult =
  | { ok: true; body: unknown; fetchedAt: number; fresh: boolean }
  | { ok: false; reason: VendorErrorReason; detail: string; fetchedAt: number };

export interface VendorClientOptions {
  url: string;
  timeoutMs: number;
  cacheMs: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Max bytes accepted from the vendor. */
  maxBodyBytes?: number;
}

export class VendorClient {
  private cached: VendorResult | null = null;
  private inflight: Promise<VendorResult> | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly opts: VendorClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.now = opts.now ?? Date.now;
  }

  /** Returns the cached result if younger than cacheMs, otherwise calls the vendor. */
  async get(): Promise<VendorResult> {
    const c = this.cached;
    if (c && this.now() - c.fetchedAt < this.opts.cacheMs) {
      return c.ok ? { ...c, fresh: false } : c;
    }
    if (this.inflight) {
      const r = await this.inflight;
      return r.ok ? { ...r, fresh: false } : r;
    }
    this.inflight = this.fetchOnce().finally(() => {
      this.inflight = null;
    });
    const r = await this.inflight;
    this.cached = r;
    return r;
  }

  private async fetchOnce(): Promise<VendorResult> {
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, this.opts.timeoutMs);
    try {
      const res = await this.fetchImpl(this.opts.url, {
        method: "GET",
        signal: ctrl.signal,
        headers: { Accept: "application/json" },
        redirect: "error",
      });
      const text = await res.text();
      const fetchedAt = this.now();
      if (!res.ok) {
        return { ok: false, reason: "vendor_invalid_response", detail: `vendor HTTP ${res.status}`, fetchedAt };
      }
      if (text.length > (this.opts.maxBodyBytes ?? 1_000_000)) {
        return { ok: false, reason: "vendor_invalid_response", detail: "vendor body too large", fetchedAt };
      }
      if (text.trim() === "") {
        return { ok: false, reason: "vendor_invalid_response", detail: "vendor body is empty", fetchedAt };
      }
      try {
        return { ok: true, body: JSON.parse(text.replace(/^﻿/, "")), fetchedAt, fresh: true };
      } catch {
        return { ok: false, reason: "vendor_invalid_response", detail: "vendor body is not JSON", fetchedAt };
      }
    } catch (e) {
      const fetchedAt = this.now();
      if (timedOut) return { ok: false, reason: "vendor_timeout", detail: `no answer within ${this.opts.timeoutMs} ms`, fetchedAt };
      const code = errorCode(e);
      return { ok: false, reason: "vendor_unreachable", detail: code ?? "network error", fetchedAt };
    } finally {
      clearTimeout(timer);
    }
  }
}

function errorCode(e: unknown): string | undefined {
  const cause = (e as { cause?: { code?: string; errors?: { code?: string }[] } })?.cause;
  return cause?.code ?? cause?.errors?.[0]?.code ?? (e as { code?: string })?.code;
}
