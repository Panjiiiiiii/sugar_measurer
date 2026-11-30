import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { validateConfig, type BridgeConfig } from "../src/config.ts";
import { createBridge, type Bridge, type BridgeDeps } from "../src/server.ts";

export const ORIGIN = "https://app.example.com";

/** Mock vendor: plain HTTP, no CORS headers, body/status controlled by the test. */
export interface MockVendor {
  url: string;
  port: number;
  hits: number;
  set(body: unknown, status?: number): void;
  setRaw(text: string, status?: number): void;
  close(): Promise<void>;
}

export async function startMockVendor(): Promise<MockVendor> {
  let text = "{}";
  let status = 200;
  const state = { hits: 0 };
  const server: Server = createServer((_req, res) => {
    state.hits++;
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.end(text);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/api/weight/last`,
    port,
    get hits() {
      return state.hits;
    },
    set(body, s = 200) {
      text = JSON.stringify(body);
      status = s;
    },
    setRaw(t, s = 200) {
      text = t;
      status = s;
    },
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  } as MockVendor;
}

/** A port on which nothing is listening (connection refused). */
export async function deadPort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const p = (s.address() as AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
  return p;
}

export interface Clock {
  now: () => number;
  advance(ms: number): void;
}
export function makeClock(start = Date.parse("2026-11-30T08:00:00Z")): Clock {
  let t = start;
  return { now: () => t, advance: (ms) => void (t += ms) };
}

export async function startBridge(
  overrides: Partial<BridgeConfig> & Record<string, unknown>,
  deps: BridgeDeps = {},
): Promise<{ bridge: Bridge; port: number; logs: string[] }> {
  const logs: string[] = [];
  const loaded = validateConfig({ allowedOrigins: [ORIGIN], cacheMs: 0, ...overrides });
  const bridge = createBridge(loaded, { port: 0, log: (l) => logs.push(l), ...deps });
  const addr = await bridge.listen();
  return { bridge, port: addr.port, logs };
}

export interface Resp {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
  text: string;
}

/** Raw HTTP request (lets the test set Origin/Host freely, unlike fetch). */
export function http(port: number, opts: { method?: string; path?: string; headers?: Record<string, string> } = {}): Promise<Resp> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path ?? "/weight", headers: { Host: `localhost:${port}`, ...opts.headers } },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => {
          let body: unknown = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch {
            body = text;
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body, text });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}
