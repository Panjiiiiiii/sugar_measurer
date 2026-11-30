# Scale Bridge: report

Branch: `feat/scale-bridge` (from `origin/main` @ `b89bc28`). Nothing is pushed.
Scope: weighing scale → web app. Dot-matrix printing is out of scope and was not touched.

## 1. Summary

The vendor program on each weighing PC serves the weight at `http://localhost:5101/api/weight/last`
without CORS headers, so the HTTPS web app cannot read it. This branch adds:

1. **`tools/scale-bridge/`**: a small Windows program (Node.js 22 + TypeScript, no runtime dependencies,
   packaged as one `.exe` with Node SEA). It listens on `127.0.0.1:17801` only and reads the vendor JSON.
   On `GET /weight` it answers with a normalized kg reading plus `accepted: true` **only** when the reading is
   stable and fresh. CORS uses an exact-origin allowlist. It also has `probe` (shows the vendor JSON and guesses
   the fields) and `check` (validates the config). `install.ps1` / `uninstall.ps1` set it up as a boot-time
   Task Scheduler task with automatic restart and rotating logs. There is a README in Indonesian for operators.
2. **Web app**: `waitForStableWeight()` polls the bridge until it accepts a reading. The Bruto/Tara fields on the
   *timbangan add* and *antrian* pages now show "Menunggu timbangan stabil..." with the live value, are filled only
   with an accepted weight, fall back to 5 kg with the field unlocked as before, and have an **Ambil ulang** button.
   Polling stops on unmount and when the operator types in the field. No calculation, price, receipt or unit logic
   changed.

`NEXT_PUBLIC_LOAD_URL` must now be `http://localhost:17801/weight` on every deployment (the same URL for every
branch). **`NEXT_PUBLIC_*` values are baked in at build time, so changing them needs a rebuild/redeploy.**
The local `.env` was updated. `.env.example` documents the new variables.

## 2. Phase 1 findings (before the change)

| Item | Finding |
|---|---|
| URL | `process.env.NEXT_PUBLIC_LOAD_URL`. If unset, it returns the fallback immediately. |
| Accepted shape | Only `{ data: { weight: <number> } }`. A string or NaN gives the fallback. |
| Timeout | axios `timeout: 5000`, `withCredentials: false`, never throws |
| Fallback | `SCALE_FALLBACK_WEIGHT = 5`. The page sets `locked = !isFallback`, so a fallback means the field is unlocked, plus a warning toast. `brutoFallback`/`taraFallback` mark the receipt while the value is still exactly 5. |
| Add page | Bruto is fetched automatically on mount. The lock buttons unlock (if locked) or fetch again. |
| Antrian page | Bruto comes from the DB (locked). Tara is fetched automatically after the DB load if tara ≤ 0. |
| Unit | **kg**. Submit uses `parseInt` (integer kg). Netto = `(bruto − tara) / 100` kuintal. Price = `nettoKw × 100 × harga` (per kg). The bridge therefore sends integer kg (`decimals: 0`). |

## 3. Files

**New**
- `tools/scale-bridge/package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`
- `tools/scale-bridge/src/`: `cli.ts` (run / probe / check / supervise), `server.ts` (HTTP, CORS, token, Host guard, rate limit), `config.ts` (validation), `reading.ts` (field extraction, units, stable/fresh rules), `vendor.ts` (timeout, cache, coalescing), `cors.ts`, `rateLimit.ts`, `logger.ts` (rotation), `probe.ts`, `version.ts`
- `tools/scale-bridge/scripts/build.mjs` (esbuild bundle + Node SEA .exe), `scripts/mock-vendor.ts`
- `tools/scale-bridge/test/`: `reading.test.ts`, `vendor.test.ts`, `server.test.ts`, `browser.test.ts`, `helpers.ts`
- `tools/scale-bridge/install.ps1`, `uninstall.ps1`, `scale-bridge.config.example.json`, `README.md` (Indonesian)
- `lib/scaleFieldController.ts`: per-field state machine (framework-free, unit tested)
- `lib/useScaleField.ts`: thin React hook around it
- `components/timbangan/ScaleStatus.tsx`: status line + "Ambil ulang"
- `tests/scale/scale.test.ts`
- `SCALE_BRIDGE_REPORT.md`

**Modified**
- `lib/scale.ts`: `fetchScaleWeight()` kept (single shot, same signature, never throws). Added `readScaleOnce`, `parseScaleResponse` (new shape + legacy `data.weight`), `waitForStableWeight`, `scaleReasonMessage`. Uses `fetch` instead of axios (needed for AbortSignal).
- `app/[role]/timbangan/add/page.tsx`, `app/[role]/timbangan/antrian/[id]/page.tsx`: the single fetch was replaced with the polling hook, and a status line was added under Bruto/Tara.
- `tsconfig.json` (exclude `tools/scale-bridge`), `eslint.config.mjs` (ignore `tools/scale-bridge/**`), `next.config.ts` (`outputFileTracingExcludes` for `tools/**`, see §8)
- `.env.example` (new variables). The local `.env` (gitignored) now has the new `NEXT_PUBLIC_LOAD_URL`.

## 4. Bridge design choices

- **Runtime: Node.js + TypeScript, no runtime dependencies.** It uses the built-in `http`, `fetch`, `crypto` and `fs`. This is the same language as the web app (same team, same tooling). There are no third-party packages on the weighing PCs, so there is nothing to patch there. Node's HTTP server is enough for a loopback-only JSON relay.
- **Packaging: Node.js Single Executable Application (SEA)**, Node's own official mechanism. esbuild bundles to one CJS file, which `postject` injects into a copy of `node.exe`. *Limits:* about 82 MB per exe, because it contains the full Node runtime. The exe's Authenticode signature becomes invalid unless `signtool` removes or replaces it, and some antivirus tools may flag unsigned binaries, so signing with a company certificate is recommended. The build must run on Windows with the target Node major version. On Node ≥ 25.5 the `postject` step can be replaced by `node --build-sea`. Alternatives that were not chosen: `pkg` (archived/unmaintained), `nexe` (slow-moving), Bun/Deno compile (a different runtime from the one that was tested).
- **Autostart: Task Scheduler + built-in supervisor**, not NSSM. This needs no third-party binary. The task runs at startup as `NT AUTHORITY\LOCAL SERVICE` (least privilege), with **no execution time limit** (the Task Scheduler default of 72 h would kill it), `RestartCount 999` / 1 min, and `StartWhenAvailable`. The exe runs `supervise`, which starts the bridge as a child process and restarts it with backoff (1 s → 30 s, and 30 s for config errors so a fixed config is picked up). It also writes `logs\scale-bridge.log`, rotated at 1 MB with 5 old files kept. If the supervisor is killed, the child exits too because it watches its stdin, so the port is freed. This was verified with the built exe (§6).
- **Acceptance**: `accepted` is true only if the reading is stable, fresh and (when configured) at least `rejectBelowKg`. The order of reasons is `stable_flag_missing` → `not_stable` → `stale_reading` → `below_minimum`. The weight, flags, `ageSeconds` and `unchangedForSeconds` are always returned so the UI can show progress.
  - If a timestamp is configured but missing or unreadable, the result is `stale_reading`, because freshness cannot be proven. A timestamp further than `maxAgeSeconds` in the future is also `stale_reading` (clock problem).
  - With no timestamp, the bridge tracks when the value last **changed**. `maxUnchangedSeconds` is off by default because a truck standing still legitimately gives the same number. This trade-off is explained in the README.
  - `rejectBelowKg` is off by default because a very light tare is legitimate. This trade-off is also explained in the README.
- **Extra config fields** (beyond the brief, all optional): `stableFalseValues` makes "unrecognized flag" detectable, and `rateLimitPerSecond` defaults to 20.
- **Numeric strings**: one decimal separator, comma or dot (`"12,5"`). Ambiguous `"1.234,5"`, unit suffixes (`"12 kg"`), negatives and NaN are rejected, giving a 502 `vendor_invalid_response`. Suffixes are rejected on purpose so that grams are never silently read as kg.
- **Security**: bound to `127.0.0.1` (hard-coded, asserted in a test). GET/OPTIONS only (otherwise 405). There is a **Host header check** (only `localhost:<port>` / `127.0.0.1:<port>`) against DNS rebinding, a token-bucket rate limit (20/s, burst 40, 429), request/header timeouts, and timing-safe token comparison. Log lines contain the timestamp, method, path, status, result and duration, never the token or origin values. Responses never include stack traces.
- **CORS**: exact allowlist and `Vary: Origin` on every response. There is never a `*` and never `Allow-Credentials`. A disallowed origin gets 403 on `/weight` with no CORS headers, and the vendor is not even called. A preflight gets `Allow-Methods: GET, OPTIONS`. `Allow-Headers` is sent only for headers the app may send (none by default, `x-bridge-token` if a token is set). `Allow-Private-Network: true` is sent only when the request carries `Access-Control-Request-Private-Network: true`. `/health` answers without an Origin. Optional preview wildcards (`https://app-*.vercel.app`) only work with `allowPreviewOrigins: true`, and the `*` is limited to one DNS label.
- **Token**: it is visible in the browser bundle (`NEXT_PUBLIC_SCALE_BRIDGE_TOKEN`), so it is **not a secret**. CORS already keeps other websites out. The token only stops casual local tools or other browser profiles that know the URL but not the token. It also adds a preflight to every request. Recommendation: leave it off unless there is a specific reason.

### Config reference

All fields are documented in Indonesian in `tools/scale-bridge/README.md` §2. Defaults are shown in
`tools/scale-bridge/scale-bridge.config.example.json`. Run `scale-bridge check` to print, in plain words, what a given config will do.

## 5. Web app integration

- `waitForStableWeight({ signal, pollIntervalMs, timeoutMs, onProgress })` returns `{ weight, isFallback, reason }`. It polls `NEXT_PUBLIC_LOAD_URL` sequentially (no overlapping requests), every `NEXT_PUBLIC_SCALE_POLL_INTERVAL_MS` (default 1000), until `NEXT_PUBLIC_SCALE_STABLE_TIMEOUT_MS` (default 15000). Each request is capped at 5 s and at the remaining time. The function never throws, clears every timer and listener, and returns `reason: "aborted"` on abort.
  - It **keeps polling** on `not_stable`, `stale_reading`, `below_minimum`, `vendor_timeout`, `rate_limited` and a request timeout.
  - It **fails fast** on `bridge_offline`, `vendor_unreachable`, `vendor_invalid_response`, `stable_flag_missing`, `origin_not_allowed`, `invalid_token` and `not_configured`. These do not fix themselves within 15 s, and the operator gets the unlocked field immediately.
  - On a timeout the reason is `timeout` (if it was still settling), or else the last problem, for example `stale_reading`.
- `fetchScaleWeight()` keeps working for single-shot callers. It returns a weight only for an *accepted* bridge reading or the legacy `{data:{weight:number}}` shape, and otherwise returns `{ weight: 5, isFallback: true }`.
- Pages: while waiting, the line under the field shows "Menunggu timbangan stabil... Terbaca 12.340 kg". The live value is display-only and is never written to the form. An accepted reading fills and locks the field as before. A fallback writes 5, unlocks the field, and shows a toast and a status line with the reason in Indonesian plus **Ambil ulang**. Typing in the field stops polling immediately, so a late answer is ignored. The lock-button behavior (unlock if locked, fetch if unlocked) is unchanged.

**Behavior changes to review**

1. **A fallback no longer overwrites a value the operator edited or confirmed.** If the field holds an operator-typed value, a value loaded from the DB (antrian Bruto, or antrian Tara > 0), or a weight already accepted from the scale, a later failed read leaves the value as is. The field is still unlocked, `brutoFallback`/`taraFallback` are not set, and the toast says "... yang sudah diisi tidak diubah". Before, a failed manual fetch replaced, for example, the DB Bruto with 5. An empty or fallback field still gets 5 exactly as before. This follows the rule "never overwrite a value the operator already edited or confirmed".
2. Toast text now starts with the specific reason instead of always "Timbangan tidak terhubung".
3. Reading can take up to 15 s instead of one 5 s attempt. The field stays editable while waiting.

**UI ideas not built** (left for you to decide): disable **Simpan** while a field is still waiting; show the live weight larger in the "Output Timbangan" card; add a small "terhubung / tidak terhubung" bridge indicator using `/health` on page load; make "Ambil ulang" available while the field is locked with an accepted value (today the lock button unlocks first, which is a deliberate extra click).

## 6. Test results

| Area | Test | Result |
|---|---|---|
| Bridge: rules (`reading.test.ts`, 23) | normal JSON; numeric string with comma; nested field; array path; wrong field; non-object; NaN/negative/ambiguous strings; stable now; not stable; stable flag missing; unrecognized flag; requireStable=false; stable but stale (timestamp); timestamp missing; timestamp in the future; no timestamp + unchanged value over time (off by default, enforced with `maxUnchangedSeconds`); below minimum; unit conversion g/kuintal/ton/multiplier; decimals; config errors/warnings; preview wildcard safety | **PASS** |
| Bridge: vendor client (`vendor.test.ts`, 4) | slow vendor → `vendor_timeout` (fake timers); vendor down → `vendor_unreachable`; non-JSON / empty / HTTP 500 → `vendor_invalid_response`; cache + single in-flight request | **PASS** |
| Bridge: HTTP (`server.test.ts`, 31) | all of the above end to end against a mock vendor HTTP server (no CORS); 502/503/504 bodies; slow vendor 504 with fake timers; cache stops polling from hammering the vendor; no stack traces; token never logged; `/health` | **PASS** |
| CORS (in `server.test.ts`) | allowed origin reflected + `Vary: Origin` + no credentials; disallowed origin → 403 with no CORS headers and no vendor call; never `*`; preflight with and without `Access-Control-Request-Private-Network`; disallowed preflight; unlisted header/method refused; POST/PUT/DELETE/PATCH/HEAD → 405; token required on `/weight` when configured (401), not on `/health`, allowed in preflight | **PASS** |
| Binding/security (in `server.test.ts`) | listens on `127.0.0.1` IPv4 only; foreign Host header → 403; rate limit 40 burst then 429, refills; unknown path 404 | **PASS** |
| Browser (`browser.test.ts`, 4): Chrome via playwright-core, self-signed HTTPS origin | HTTPS page → bridge succeeds; with `X-Bridge-Token` a real CORS preflight passes; HTTPS page → vendor-like server **without CORS** fails (`TypeError: Failed to fetch`); non-allowed origin → bridge fails | **PASS** |
| Web app (`tests/scale/scale.test.ts`, 29) | stable immediately; stable after N polls (live values, never overlapping, also with slow answers); never stable → timeout → fallback 5; stable but stale → `stale_reading`; stale then fresh; flag missing (fail fast); bridge offline; vendor unreachable; vendor timeout retried; hanging request cut at deadline; abort → no requests, no timers; env config; **Ambil ulang** after fallback; retry while polling; unmount mid-poll; value edited mid-polling not overwritten (also with an in-flight answer); fallback keeps edited/DB/accepted value; StrictMode dispose+attach; old `fetchScaleWeight` callers (bridge shape, legacy shape, offline, unset URL) | **PASS** |
| Existing app tests | `tests/print/*` (117) | **PASS** (146/146 total app tests) |
| `tsc --noEmit` (app) | | **PASS** |
| `tsc` (bridge, own tsconfig) | | **PASS** |
| ESLint on changed app files | 0 new findings (see §8 for existing ones) | **PASS** |
| `next build` | compiled; `tools/` no longer copied into `.next/standalone` | **PASS** |
| `.exe` build (Node 22.21.1 SEA) + smoke test | `--version`, `check`, `supervise` against the mock vendor: `/health`, not_stable → accepted, 403 evil origin, 502 garbage; killed child is restarted in 1 s; killed supervisor → child exits, port freed | **PASS** (manual run, logged) |
| `install.ps1` / `uninstall.ps1` | parse-checked in PowerShell 7 and Windows PowerShell 5.1. **Not executed**: they need admin rights and change Task Scheduler on this PC | **CANNOT VERIFY LOCALLY** |
| Public HTTPS site → `http://localhost` in Chrome (Local Network Access permission prompt / policy) | Locally the page also resolves to 127.0.0.1, so Chrome sees loopback → loopback and never prompts | **CANNOT VERIFY LOCALLY** |
| Real vendor JSON / field names / lock delay / stale behavior | no device access (mock only) | **CANNOT VERIFY LOCALLY** |
| Visual check of the status line on the real pages | the pages need login + DB; the logic is covered by the controller tests | **CANNOT VERIFY LOCALLY** |

Commands: `npx vitest run` (root, 146 tests), `npx vitest run` in `tools/scale-bridge` (62 tests),
`npx tsc --noEmit`, `npx eslint <changed files>`, `npx next build`, `node tools/scale-bridge/scripts/build.mjs`.

## 7. Chrome: a public HTTPS page calling `http://localhost`

| Statement | Status | Source |
|---|---|---|
| Chrome replaced the Private Network Access preflights with a **Local Network Access (LNA) permission prompt**, launched in **Chrome 142**. Prompt text: "Look for and connect to any device on your local network". | Verified (official Chrome blog, update note dated 2025‑09‑29) | [developer.chrome.com/blog/local-network-access](https://developer.chrome.com/blog/local-network-access) |
| Under LNA, requests to `localhost` / `127.0.0.1` are "loopback" requests. LNA gates them with a permission, not with preflights, so `Access-Control-Request-Private-Network` is generally no longer sent. The bridge still answers it for older Chrome/Edge versions. | Verified (explainer) | [WICG LNA explainer](https://github.com/WICG/local-network-access/blob/main/explainer.md) |
| `http://localhost` from an HTTPS page is not blocked as mixed content (localhost is treated as potentially trustworthy). The browser test confirms this for a locally served HTTPS origin. | Verified locally for loopback origins; for a public origin see below | explainer + `browser.test.ts` |
| Chrome 145 split loopback from LAN: loopback appears in site settings as **"Apps on device"**. Chrome 147 extended the prompt to WebSockets. Chrome 156 (stable 2026‑10‑20) removed the last enterprise opt-out. | **UNVERIFIED**: from third-party articles only; the official pages could not be read | [OpenReplay](https://blog.openreplay.com/chrome-local-network-access-lna-permission/), [superchargebrowser](https://www.superchargebrowser.com/library/chrome-156-local-network-access/), [dev.to](https://dev.to/azeem_ullah/agent-not-running-when-it-is-running-chromes-local-network-prompt-and-localhost-helpers-4nll) |
| Enterprise policies to pre-allow the web app: **`LocalNetworkAccessAllowedForUrls`** (since 140) and **`LoopbackNetworkAllowedForUrls`** (≥ 146, loopback = 127.0.0.1/::1/localhost; takes precedence). Chrome registry path `HKLM\SOFTWARE\Policies\Google\Chrome\`. | **Partly verified**: from Microsoft Edge docs (the same Chromium policy names) and Microsoft's eCDN guide; the Chrome Enterprise policy page could not be read | [Edge: LoopbackNetworkAllowedForUrls](https://learn.microsoft.com/en-my/deployEdge/microsoft-edge-policies/loopbacknetworkallowedforurls), [Edge: LocalNetworkAccessAllowedForUrls](https://learn.microsoft.com/deployedge/microsoft-edge-browser-policies/localnetworkaccessallowedforurls), [Microsoft eCDN LNA policy guide](https://learn.microsoft.com/ecdn/how-to/configure-local-network-access-policy) |

**Practical consequence:** on current Chrome, operators will probably see a one-time permission prompt per
site and Chrome profile, and must click **Allow**. If they click Block, every read fails as `bridge_offline`
and the field falls back to 5. The fix is Site settings → Local network access / Apps on device → Allow.
For many branch PCs, push `LoopbackNetworkAllowedForUrls` (or `LocalNetworkAccessAllowedForUrls` on older
versions) with the production origin through GPO or the registry, so nobody is ever prompted. Confirm the exact policy name on
the Chrome version installed, under `chrome://policy`. The test procedure below includes a check with a clean profile.

## 8. Existing findings (not caused by this branch)

- **ESLint** on the two pages: 18 × `@typescript-eslint/no-explicit-any`, plus unused `useSearchParams`, `error` and `showErrorToast` (warnings). The baseline on main had 18 errors and 5 warnings. After this branch there are 18 errors and 3 warnings: the old `exhaustive-deps` warning on the Tara effect is now an explained disable, and nothing new was added.
- **`next build`**: "Encountered unexpected file in NFT list … the whole project was traced unintentionally" (import trace `generated/prisma/index.js` ← `app/api/admin/users/[id]/recovery/route.ts`). Because of this, **`.next/standalone` contains the whole repo, including `.env`, `backups/` (DB backups that, according to `.gitignore`, contain password hashes), `tests/` and `print-test-output/`**. I only excluded `tools/**`, which was new from this branch and 83 MB. The remaining over-trace is worth fixing separately, especially if the standalone folder is shipped as is.
- `middleware.ts` deprecation warning (Next 16 renamed it to `proxy`).
- Antrian page: the initial form state contains placeholder data (`"N 1234 AC"`, `"Abah"`, bruto `100`). If the transaction request fails, these stay visible and can be saved.
- Submit uses `parseInt` for weights (decimals are truncated). This is why the bridge default is `decimals: 0`.

## 9. Manual test on a real weighing PC (Chrome)

Prerequisites: staging is deployed with `NEXT_PUBLIC_LOAD_URL=http://localhost:17801/weight` (**rebuild needed**), and you have
`scale-bridge.exe`, the example config and `install.ps1` from `tools/scale-bridge/dist` + the folder.

1. **Probe**: with the vendor program running, run `scale-bridge.exe probe`: (a) scale empty, (b) truck driving on (moving), (c) truck standing still, (d) a few seconds after the truck leaves. Save the outputs. Note which field changes for "stable", whether there is a timestamp or sequence number, the unit, and how many seconds the lock takes.
2. **Config**: run `install.ps1` as admin, then edit `C:\ScaleBridge\scale-bridge.config.json`: `allowedOrigins` (staging + production), `weightField`, `stableField`, `stableTrueValues`, `timestampField` if there is one, and `inputUnit`. Run `scale-bridge.exe check` and restart the task.
3. **Health**: Chrome → `http://localhost:17801/health` should show `vendorReachable: true`. `http://localhost:17801/weight` should show a reading.
4. **Truck on the scale**: open staging → Timbangan → Input. Bruto shows "Menunggu timbangan stabil... Terbaca …" and then fills and locks after the lock delay. Compare the value with the vendor display. Repeat for Tara on an antrian entry.
5. **Scale empty**: expect a waiting state, then either 0 accepted (if `rejectBelowKg` is 0) or `below_minimum` → fallback 5. Decide whether `rejectBelowKg` should be set.
6. **Bridge stopped** (`Stop-ScheduledTask ScaleBridge`): Input page → immediate fallback 5, field unlocked, "Bridge timbangan tidak terhubung". Then start it again and click **Ambil ulang**: the field fills.
7. **Vendor stopped**: close the vendor program → "Program timbangan vendor tidak berjalan", fallback 5 unlocked. `/health` shows `vendorReachable:false`.
8. **Leftover weight from the previous truck (stale)**: weigh a truck, let it leave, then open a new Input page before the next truck arrives. Check whether the old weight is accepted. If it is, the stable flag does not reset: configure `timestampField` (preferred) or `maxUnchangedSeconds`, or ask the vendor (§10).
9. **Edit while waiting**: start a read, then type into Bruto before it stabilizes. Polling must stop and your value must stay.
10. **Clean Chrome profile** (new profile, or Settings → Privacy → Site settings → remove the staging site's permissions): open staging Input. Record whether a prompt appears ("…look for and connect to any device on your local network" / "Apps on device"), its exact text, and what happens on **Allow** (the field fills) and on **Block** (fallback 5, `bridge_offline`). Then check `chrome://policy` and whether the IT policy from §7 removes the prompt.
11. Check `C:\ScaleBridge\logs\scale-bridge.log` for one line per request. Reboot the PC and confirm `/health` answers without anyone logging in.

## 10. Questions for the vendor

1. The exact JSON format of `/api/weight/last`: all field names and types (example bodies for moving, stable, and empty scale).
2. The unit of the weight value (kg, g, kuintal?) and whether it is ever sent as a string or with decimals.
3. How often the value is updated (Hz), and whether "last" means *last stored transaction* or *current live reading*.
4. How many seconds the device needs to lock a stable weight.
5. Does the stable flag reset to false when the truck leaves? Does the weight return to 0?
6. Is there a timestamp or sequence/ID number per reading? Which clock and time zone?
7. Is there a separate *live* endpoint (current weight + motion flag)?
8. Does the service run as a Windows service (starts before login, restarts on failure)? Which port, and can it change?
9. What does the service return when the scale or cable is disconnected?

## 11. Risks and maintenance

- **Chrome LNA prompt / policy** (§7): the biggest rollout risk. Plan the GPO/registry policy or operator training before go-live.
- **Stale readings**: without a vendor timestamp or sequence number, the bridge cannot tell a leftover reading from a truck that is standing still. Until the vendor answers, keep `requireStable: true` and test step 8.
- **Updates across branch PCs**: each PC needs the new exe plus `install.ps1` (the config is preserved). Keep a list of PCs with their bridge version (`/health` shows it). The URL and port must stay `17801` everywhere, because the web app has it baked in.
- **Web app config is build-time**: changing the bridge URL, poll interval, timeout or token requires a redeploy.
- **Exe signing / antivirus**: the SEA exe is unsigned after injection. Sign it with a company certificate, or whitelist `C:\ScaleBridge\scale-bridge.exe`.
- **Node version**: the exe embeds Node 22.21.1. Rebuild it when Node 22 security releases matter (the exposure is low because it only listens on loopback).
- **Port conflict**: if something else uses 17801, the bridge logs "port … already in use" and the supervisor retries.
- **Vendor field changes** after a vendor update show up as `vendor_invalid_response` / `stable_flag_missing`. Run `probe` again and update the config.
- **`localhost` resolution**: the bridge listens on IPv4 `127.0.0.1`. Chrome tries `::1` and then `127.0.0.1` for `localhost`, which works, as the browser test shows.
