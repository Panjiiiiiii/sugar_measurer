/**
 * The bridge HTTP server. Always bound to 127.0.0.1 (not configurable).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { timingSafeEqual } from "node:crypto";
import type { LoadedConfig } from "./config.ts";
import { allowedRequestHeaders, checkRequestedHeaders, isOriginAllowed } from "./cors.ts";
import { RateLimiter } from "./rateLimit.ts";
import { ChangeTracker, evaluateReading, getPath, InvalidVendorResponse, parseWeightValue, toKg } from "./reading.ts";
import { STATUS_FOR_REASON, VendorClient } from "./vendor.ts";
import { VERSION } from "./version.ts";

export const BIND_HOST = "127.0.0.1";

export interface BridgeDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
  log?: (line: string) => void;
  /** Override the configured port (tests use 0 for a free port). */
  port?: number;
}

export interface Bridge {
  server: Server;
  listen(): Promise<AddressInfo>;
  close(): Promise<void>;
}

type Json = Record<string, unknown>;

export function createBridge(loaded: LoadedConfig, deps: BridgeDeps = {}): Bridge {
  const cfg = loaded.config;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line: string) => console.log(line));
  const vendor = new VendorClient({
    url: cfg.vendorUrl,
    timeoutMs: cfg.vendorTimeoutMs,
    cacheMs: cfg.cacheMs,
    fetchImpl: deps.fetchImpl,
    now,
  });
  const tracker = new ChangeTracker();
  const limiter = new RateLimiter(cfg.rateLimitPerSecond, now);
  const tokenBuf = cfg.token ? Buffer.from(cfg.token, "utf8") : null;
  const allowedHeaders = allowedRequestHeaders(tokenBuf !== null);
  let boundPort = deps.port ?? cfg.bridgePort;

  /** Vendor call shared by /weight and /health; every fresh answer feeds the change tracker. */
  async function readVendor() {
    const r = await vendor.get();
    if (r.ok && r.fresh) {
      const w = parseWeightValue(getPath(r.body, cfg.weightField));
      if (w !== null) tracker.observe(toKg(w, cfg), r.fetchedAt);
    }
    return r;
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      // Never leak details; the log line is written by send().
      if (!res.headersSent) send(req, res, 500, { ok: false, reason: "internal_error" }, null, Date.now());
      else res.destroy();
    });
  });
  // Request timeouts: a slow or idle client cannot hold the bridge.
  server.requestTimeout = 10_000;
  server.headersTimeout = 5_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 50;

  function send(req: IncomingMessage, res: ServerResponse, status: number, body: Json | null, corsOrigin: string | null, started: number, extra: Record<string, string> = {}) {
    res.statusCode = status;
    res.setHeader("Vary", "Origin");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (corsOrigin) res.setHeader("Access-Control-Allow-Origin", corsOrigin);
    for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
    if (body) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(body));
    } else {
      res.end();
    }
    const path = (req.url ?? "").split("?")[0].slice(0, 64);
    const result = body
      ? body.accepted === true
        ? `accepted weight=${body.weight}`
        : String(body.reason ?? (body.ok ? "ok" : "error")) + (typeof body.weight === "number" ? ` weight=${body.weight}` : "")
      : "-";
    log(`${new Date(now()).toISOString()} ${req.method} ${path} ${status} ${result} ${Math.max(0, now() - started)}ms`);
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const started = now();
    const method = req.method ?? "";
    const originHeader = req.headers.origin;
    const origin = typeof originHeader === "string" ? originHeader : null;
    const allowed = origin !== null && isOriginAllowed(origin, loaded);
    const cors = allowed ? origin : null;

    // DNS-rebinding guard: only answer requests addressed to this PC's loopback.
    const host = (req.headers.host ?? "").toLowerCase();
    if (host !== `localhost:${boundPort}` && host !== `127.0.0.1:${boundPort}`) {
      return send(req, res, 403, { ok: false, reason: "host_not_allowed" }, null, started);
    }

    let path: string;
    try {
      path = new URL(req.url ?? "/", "http://localhost").pathname;
    } catch {
      return send(req, res, 400, { ok: false, reason: "bad_request" }, null, started);
    }

    if (!limiter.take()) {
      return send(req, res, 429, { ok: false, reason: "rate_limited" }, cors, started, { "Retry-After": "1" });
    }

    if (method === "OPTIONS") return preflight(req, res, path, origin, allowed, started);
    if (method !== "GET") {
      return send(req, res, 405, { ok: false, reason: "method_not_allowed" }, cors, started, { Allow: "GET, OPTIONS" });
    }

    if (path === "/health") {
      const r = await readVendor();
      const vendorReachable = r.ok || r.reason === "vendor_invalid_response";
      return send(req, res, 200, { ok: true, version: VERSION, vendorReachable }, cors, started);
    }

    if (path !== "/weight") return send(req, res, 404, { ok: false, reason: "not_found" }, cors, started);

    if (origin !== null && !allowed) {
      return send(req, res, 403, { ok: false, reason: "origin_not_allowed" }, null, started);
    }
    if (tokenBuf) {
      const given = req.headers["x-bridge-token"];
      const givenBuf = Buffer.from(typeof given === "string" ? given : "", "utf8");
      if (givenBuf.length !== tokenBuf.length || !timingSafeEqual(givenBuf, tokenBuf)) {
        return send(req, res, 401, { ok: false, reason: "invalid_token" }, cors, started);
      }
    }

    const r = await readVendor();
    if (!r.ok) {
      return send(req, res, STATUS_FOR_REASON[r.reason], { ok: false, reason: r.reason }, cors, started);
    }
    try {
      const reading = evaluateReading(r.body, cfg, now(), tracker);
      return send(req, res, 200, reading as unknown as Json, cors, started);
    } catch (e) {
      if (e instanceof InvalidVendorResponse) {
        return send(req, res, 502, { ok: false, reason: "vendor_invalid_response" }, cors, started);
      }
      throw e;
    }
  }

  function preflight(req: IncomingMessage, res: ServerResponse, path: string, origin: string | null, allowed: boolean, started: number) {
    if (origin === null) {
      return send(req, res, 204, null, null, started, { Allow: "GET, OPTIONS" });
    }
    if (!allowed) return send(req, res, 403, { ok: false, reason: "origin_not_allowed" }, null, started);
    if (path !== "/weight" && path !== "/health") return send(req, res, 404, { ok: false, reason: "not_found" }, null, started);

    const reqMethod = req.headers["access-control-request-method"];
    if (typeof reqMethod === "string" && reqMethod.toUpperCase() !== "GET") {
      return send(req, res, 405, { ok: false, reason: "method_not_allowed" }, null, started, { Allow: "GET, OPTIONS" });
    }
    const reqHeaders = req.headers["access-control-request-headers"];
    const echo = checkRequestedHeaders(typeof reqHeaders === "string" ? reqHeaders : undefined, allowedHeaders);
    if (echo === null) return send(req, res, 403, { ok: false, reason: "header_not_allowed" }, null, started);

    const extra: Record<string, string> = {
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Max-Age": "600",
    };
    if (echo.length > 0) extra["Access-Control-Allow-Headers"] = echo.join(", ");
    if (String(req.headers["access-control-request-private-network"]).toLowerCase() === "true") {
      extra["Access-Control-Allow-Private-Network"] = "true";
    }
    return send(req, res, 204, null, origin, started, extra);
  }

  return {
    server,
    listen: () =>
      new Promise<AddressInfo>((resolve, reject) => {
        server.once("error", reject);
        server.listen(boundPort, BIND_HOST, () => {
          server.off("error", reject);
          const addr = server.address() as AddressInfo;
          boundPort = addr.port;
          resolve(addr);
        });
      }),
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
