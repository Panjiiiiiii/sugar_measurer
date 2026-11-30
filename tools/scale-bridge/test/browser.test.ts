/**
 * Real-browser CORS check with the installed Chrome (or Edge), via playwright-core.
 *
 * A minimal page is served over HTTPS (self-signed, generated with openssl) at
 * https://app.scale-test.example:<port>, mapped to 127.0.0.1 with
 * --host-resolver-rules. From that page:
 *   1. fetch(bridge /weight)            → succeeds (allowed origin)
 *   2. fetch(bridge) with X-Bridge-Token → succeeds after a real CORS preflight
 *   3. fetch(vendor-like server directly, no CORS headers) → fails
 *   4. same bridge call from a non-allowed origin → fails
 *
 * NOT covered (cannot be reproduced locally): Chrome Local Network Access, i.e. a
 * PUBLIC site calling localhost. Here the page itself resolves to 127.0.0.1, so
 * Chrome sees loopback → loopback and never shows the permission prompt.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpsServer, type Server as HttpsServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser } from "playwright-core";
import { startBridge, startMockVendor, type MockVendor } from "./helpers.ts";

const APP_HOST = "app.scale-test.example";
const EVIL_HOST = "evil.scale-test.example";

function hasOpenssl(): boolean {
  try {
    execFileSync("openssl", ["version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const CAN_RUN = hasOpenssl() && process.env.SKIP_BROWSER_TEST !== "1";

describe.skipIf(!CAN_RUN)("browser CORS (Chrome/Edge via playwright-core)", () => {
  let dir: string;
  let https: HttpsServer;
  let pagePort: number;
  let vendor: MockVendor;
  let browser: Browser;
  const closers: (() => Promise<void>)[] = [];
  let bridgePort: number;
  let tokenBridgePort: number;
  const TOKEN = "browser-test-token-0123456789";

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "scale-bridge-e2e-"));
    // Own minimal config: a machine-wide OPENSSL_CONF may point to a missing file.
    const cnf = join(dir, "openssl.cnf");
    writeFileSync(cnf, "[req]\ndistinguished_name = dn\n[dn]\n");
    execFileSync(
      "openssl",
      ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-config", cnf, "-subj", `/CN=${APP_HOST}`,
        "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem")],
      { stdio: "pipe", env: { ...process.env, OPENSSL_CONF: cnf, MSYS2_ARG_CONV_EXCL: "*" } },
    );
    https = createHttpsServer({ key: readFileSync(join(dir, "key.pem")), cert: readFileSync(join(dir, "cert.pem")) }, (_req, res) => {
      res.setHeader("Content-Type", "text/html");
      res.end("<!doctype html><title>scale test</title><p>scale test page</p>");
    });
    await new Promise<void>((r) => https.listen(0, "127.0.0.1", r));
    pagePort = (https.address() as AddressInfo).port;

    vendor = await startMockVendor();
    vendor.set({ status: "success", data: { weight: 12340, stable: true } });

    const allowed = [`https://${APP_HOST}:${pagePort}`];
    const b1 = await startBridge({ vendorUrl: vendor.url, allowedOrigins: allowed });
    const b2 = await startBridge({ vendorUrl: vendor.url, allowedOrigins: allowed, token: TOKEN });
    bridgePort = b1.port;
    tokenBridgePort = b2.port;
    closers.push(() => b1.bridge.close(), () => b2.bridge.close(), () => vendor.close());

    const args = [`--host-resolver-rules=MAP ${APP_HOST} 127.0.0.1, MAP ${EVIL_HOST} 127.0.0.1`];
    let lastErr: unknown;
    for (const channel of ["chrome", "msedge"]) {
      try {
        browser = await chromium.launch({ channel, args });
        break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (!browser) throw lastErr;
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    for (const c of closers) await c();
    await new Promise<void>((r) => (https ? https.close(() => r()) : r()));
    if (dir && existsSync(dir)) rmSync(dir, { recursive: true, force: true });
  });

  async function pageAt(host: string) {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await ctx.newPage();
    await page.goto(`https://${host}:${pagePort}/`);
    expect(await page.evaluate(() => window.isSecureContext)).toBe(true);
    return { page, ctx };
  }

  const browserFetch = (url: string, headers?: Record<string, string>) =>
    `(async () => {
      try {
        const r = await fetch(${JSON.stringify(url)}, { cache: "no-store", credentials: "omit"${headers ? `, headers: ${JSON.stringify(headers)}` : ""} });
        return { ok: true, status: r.status, body: await r.json() };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    })()`;

  it("HTTPS page → bridge: succeeds and reads the weight", async () => {
    const { page, ctx } = await pageAt(APP_HOST);
    const r = await page.evaluate(browserFetch(`http://localhost:${bridgePort}/weight`));
    expect(r).toMatchObject({ ok: true, status: 200, body: { accepted: true, weight: 12340, unit: "kg" } });
    await ctx.close();
  });

  it("HTTPS page → bridge with X-Bridge-Token: real CORS preflight passes", async () => {
    const { page, ctx } = await pageAt(APP_HOST);
    const r = await page.evaluate(browserFetch(`http://localhost:${tokenBridgePort}/weight`, { "X-Bridge-Token": TOKEN }));
    expect(r).toMatchObject({ ok: true, status: 200, body: { accepted: true } });
    await ctx.close();
  });

  it("HTTPS page → vendor-like server directly (no CORS headers): fails", async () => {
    const { page, ctx } = await pageAt(APP_HOST);
    const r = await page.evaluate(browserFetch(`http://localhost:${vendor.port}/api/weight/last`));
    expect(r).toMatchObject({ ok: false });
    expect(String((r as { error: string }).error)).toMatch(/TypeError|Failed to fetch/);
    await ctx.close();
  });

  it("non-allowed origin → bridge: fails in the browser", async () => {
    const { page, ctx } = await pageAt(EVIL_HOST);
    const r = await page.evaluate(browserFetch(`http://localhost:${bridgePort}/weight`));
    expect(r).toMatchObject({ ok: false });
    await ctx.close();
  });
});
