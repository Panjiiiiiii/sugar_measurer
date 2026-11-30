/**
 * scale-bridge command line.
 *
 *   scale-bridge [run]      start the bridge (default)
 *   scale-bridge probe      call the vendor once and suggest config fields
 *   scale-bridge check      validate the config and explain what it will do
 *   scale-bridge supervise  run the bridge as a child and restart it if it stops
 *
 * Options: --config <file>  --log-file <file>  --url <vendor url> (probe only)
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ConfigError, DEFAULT_CONFIG, loadConfigFile, type LoadedConfig } from "./config.ts";
import { createFileLogger } from "./logger.ts";
import { runProbe } from "./probe.ts";
import { BIND_HOST, createBridge } from "./server.ts";
import { VERSION } from "./version.ts";

const EXIT_CONFIG = 78;
const CONFIG_NAME = "scale-bridge.config.json";

interface Args {
  command: string;
  config?: string;
  logFile?: string;
  url?: string;
  exitWithParent: boolean;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { command: "run", exitWithParent: false };
  const rest = [...argv];
  if (rest[0] && !rest[0].startsWith("-")) a.command = rest.shift()!;
  while (rest.length) {
    const flag = rest.shift()!;
    const val = () => {
      const v = rest.shift();
      if (!v) fail(`${flag} needs a value`);
      return v!;
    };
    if (flag === "--config") a.config = val();
    else if (flag === "--log-file") a.logFile = val();
    else if (flag === "--url") a.url = val();
    else if (flag === "--exit-with-parent") a.exitWithParent = true;
    else if (flag === "--version" || flag === "-v") a.command = "version";
    else if (flag === "--help" || flag === "-h") a.command = "help";
    else fail(`unknown option ${flag}`);
  }
  return a;
}

function fail(msg: string): never {
  console.error(`scale-bridge: ${msg}`);
  process.exit(2);
}

async function isSea(): Promise<boolean> {
  try {
    const sea = (await import("node:sea")) as { isSea?: () => boolean };
    return sea.isSea?.() ?? false;
  } catch {
    return false;
  }
}

/** Config lives next to the .exe; in development, in the current folder. */
async function defaultConfigPath(): Promise<string> {
  const base = (await isSea()) ? dirname(process.execPath) : process.cwd();
  return join(base, CONFIG_NAME);
}

function loadOrExit(path: string): LoadedConfig {
  try {
    return loadConfigFile(path);
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(e.message);
      process.exit(EXIT_CONFIG);
    }
    throw e;
  }
}

async function cmdRun(args: Args) {
  const cfgPath = resolve(args.config ?? (await defaultConfigPath()));
  const log = args.logFile ? createFileLogger({ path: resolve(args.logFile), echo: true }) : (l: string) => console.log(l);
  const stamp = () => new Date().toISOString();

  let loaded: LoadedConfig;
  try {
    loaded = loadConfigFile(cfgPath);
  } catch (e) {
    if (e instanceof ConfigError) {
      log(`${stamp()} CONFIG ERROR in ${cfgPath}\n${e.message}`);
      process.exit(EXIT_CONFIG);
    }
    throw e;
  }
  for (const w of loaded.warnings) log(`${stamp()} WARNING ${w}`);

  if (args.exitWithParent) {
    // The supervisor holds our stdin; if it dies, stop too so the port is freed.
    process.stdin.on("end", () => process.exit(0));
    process.stdin.on("close", () => process.exit(0));
    process.stdin.resume();
  }
  process.on("uncaughtException", (err) => {
    log(`${stamp()} FATAL ${err.name}: ${err.message}`);
    process.exit(1);
  });

  const bridge = createBridge(loaded, { log });
  try {
    const addr = await bridge.listen();
    log(
      `${stamp()} START scale-bridge ${VERSION} listening on http://${addr.address}:${addr.port} ` +
        `vendor=${loaded.config.vendorUrl} origins=${loaded.exactOrigins.size + loaded.previewPatterns.length} ` +
        `token=${loaded.config.token ? "on" : "off"}`,
    );
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    log(
      code === "EADDRINUSE"
        ? `${stamp()} ERROR port ${loaded.config.bridgePort} is already in use (is another scale-bridge running?)`
        : `${stamp()} ERROR cannot listen: ${code ?? (e as Error).message}`,
    );
    process.exit(1);
  }
  const stop = () => bridge.close().then(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

async function cmdSupervise(args: Args) {
  const cfgPath = resolve(args.config ?? (await defaultConfigPath()));
  const logPath = resolve(args.logFile ?? join(dirname(cfgPath), "logs", "scale-bridge.log"));
  const log = createFileLogger({ path: logPath, echo: true });
  const stamp = () => new Date().toISOString();
  const sea = await isSea();
  // In a SEA the exe is the program; in development re-run the same script.
  const base = sea ? [] : [...process.execArgv, process.argv[1]];

  let delay = 1000;
  let child: ReturnType<typeof spawn> | null = null;
  let stopping = false;

  const start = () => {
    const startedAt = Date.now();
    child = spawn(process.execPath, [...base, "run", "--config", cfgPath, "--exit-with-parent"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const pipe = (stream: NodeJS.ReadableStream | null) => {
      let buf = "";
      stream?.setEncoding("utf8");
      stream?.on("data", (chunk: string) => {
        buf += chunk;
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) {
          log(buf.slice(0, i).replace(/\r$/, ""));
          buf = buf.slice(i + 1);
        }
      });
    };
    pipe(child.stdout);
    pipe(child.stderr);
    child.on("exit", (code) => {
      child = null;
      if (stopping) return;
      if (Date.now() - startedAt > 60_000) delay = 1000; // ran fine for a while: reset backoff
      // Config errors will not fix themselves; retry slowly so an edited config is picked up.
      const wait = code === EXIT_CONFIG ? 30_000 : delay;
      log(`${stamp()} SUPERVISOR bridge exited (code ${code}); restarting in ${Math.round(wait / 1000)} s`);
      setTimeout(start, wait);
      delay = Math.min(delay * 2, 30_000);
    });
  };

  const stop = () => {
    stopping = true;
    child?.kill();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  log(`${stamp()} SUPERVISOR start (config ${cfgPath})`);
  start();
}

async function cmdCheck(args: Args) {
  const cfgPath = resolve(args.config ?? (await defaultConfigPath()));
  console.log(`Config file: ${cfgPath}`);
  const loaded = loadOrExit(cfgPath);
  const c = loaded.config;
  for (const w of loaded.warnings) console.log(`WARNING: ${w}`);
  const lines = [
    `OK - the config is valid.`,
    ``,
    `The bridge will:`,
    `  - listen on http://${BIND_HOST}:${c.bridgePort} (this PC only; open http://localhost:${c.bridgePort}/health to test)`,
    `  - read ${c.vendorUrl} (timeout ${c.vendorTimeoutMs} ms, reuse an answer for ${c.cacheMs} ms)`,
    `  - take the weight from "${c.weightField}" in ${c.inputUnit}, x${c.multiplier}, round to ${c.decimals} decimals, report kg`,
    c.requireStable
      ? `  - only accept when "${c.stableField}" is one of ${JSON.stringify(c.stableTrueValues)}` +
        (c.stableFalseValues.length ? `; ${JSON.stringify(c.stableFalseValues)} means not stable; anything else = stable_flag_missing` : `; anything else = not stable; missing = stable_flag_missing`)
      : `  - NOT require a stable flag (requireStable=false)`,
    c.timestampField
      ? `  - reject readings whose "${c.timestampField}" is older than ${c.maxAgeSeconds} s (stale_reading)`
      : c.maxUnchangedSeconds > 0
        ? `  - no timestamp: reject when the weight has not changed for more than ${c.maxUnchangedSeconds} s (stale_reading)`
        : `  - no timestamp check (timestampField empty, maxUnchangedSeconds 0): a left-over reading cannot be detected`,
    c.rejectBelowKg > 0 ? `  - reject stable readings below ${c.rejectBelowKg} kg (below_minimum)` : `  - no minimum weight`,
    `  - allow browser pages from: ${[...loaded.exactOrigins, ...loaded.previewPatterns.map((r) => `pattern ${r.source}`)].join(", ") || "(none - add the web app origin!)"}`,
    `  - ${c.token ? "require the X-Bridge-Token header on /weight" : "not require a token"}`,
    `  - allow at most ${c.rateLimitPerSecond} requests per second`,
  ];
  console.log(lines.join("\n"));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  switch (args.command) {
    case "run":
      return cmdRun(args);
    case "supervise":
      return cmdSupervise(args);
    case "check":
      return cmdCheck(args);
    case "probe": {
      let url = args.url;
      let timeout = DEFAULT_CONFIG.vendorTimeoutMs;
      if (!url) {
        const cfgPath = resolve(args.config ?? (await defaultConfigPath()));
        if (existsSync(cfgPath)) {
          try {
            const l = loadConfigFile(cfgPath);
            url = l.config.vendorUrl;
            timeout = l.config.vendorTimeoutMs;
          } catch {
            /* fall back to the default URL */
          }
        }
      }
      process.exit(await runProbe(url ?? DEFAULT_CONFIG.vendorUrl, timeout));
    }
    // eslint-disable-next-line no-fallthrough
    case "version":
      console.log(VERSION);
      return;
    case "help":
    default:
      console.log(
        [
          `scale-bridge ${VERSION}`,
          `Usage: scale-bridge [run|probe|check|supervise] [--config file] [--log-file file] [--url vendorUrl]`,
          `  run        start the bridge (default)`,
          `  probe      call the vendor once, print the answer and suggest field names`,
          `  check      validate the config and print what the bridge will do`,
          `  supervise  start the bridge and restart it if it stops (used by install.ps1)`,
        ].join("\n"),
      );
      if (args.command !== "help") process.exit(2);
  }
}

main().catch((e) => {
  console.error(`scale-bridge: unexpected error: ${(e as Error).message}`);
  process.exit(1);
});
