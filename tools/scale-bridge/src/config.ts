/**
 * Config file loading and validation. Zero dependencies: every field is checked
 * by hand so the operator gets one clear message per mistake.
 */
import { readFileSync } from "node:fs";

export type InputUnit = "kg" | "g" | "kuintal" | "ton";
export type FlagValue = string | number | boolean;

export interface BridgeConfig {
  bridgePort: number;
  vendorUrl: string;
  vendorTimeoutMs: number;
  weightField: string;
  stableField: string;
  stableTrueValues: FlagValue[];
  /** Values that mean "not stable". Empty = anything not in stableTrueValues is "not stable". */
  stableFalseValues: FlagValue[];
  requireStable: boolean;
  timestampField: string;
  maxAgeSeconds: number;
  maxUnchangedSeconds: number;
  rejectBelowKg: number;
  inputUnit: InputUnit;
  multiplier: number;
  decimals: number;
  cacheMs: number;
  allowedOrigins: string[];
  allowPreviewOrigins: boolean;
  token: string;
  rateLimitPerSecond: number;
}

export const DEFAULT_CONFIG: BridgeConfig = {
  bridgePort: 17801,
  vendorUrl: "http://localhost:5101/api/weight/last",
  vendorTimeoutMs: 3000,
  weightField: "data.weight",
  stableField: "data.stable",
  stableTrueValues: [true, 1, "1", "true", "stable", "STABLE"],
  stableFalseValues: [],
  requireStable: true,
  timestampField: "",
  maxAgeSeconds: 10,
  maxUnchangedSeconds: 0,
  rejectBelowKg: 0,
  inputUnit: "kg",
  multiplier: 1,
  decimals: 0,
  cacheMs: 400,
  allowedOrigins: [],
  allowPreviewOrigins: false,
  token: "",
  rateLimitPerSecond: 20,
};

export const UNIT_TO_KG: Record<InputUnit, number> = { kg: 1, g: 0.001, kuintal: 100, ton: 1000 };

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Config tidak valid / invalid config:\n  - ${problems.join("\n  - ")}`);
    this.name = "ConfigError";
  }
}

export interface LoadedConfig {
  config: BridgeConfig;
  warnings: string[];
  /** Origins that are matched exactly. */
  exactOrigins: Set<string>;
  /** Wildcard origins (only when allowPreviewOrigins is true), compiled. */
  previewPatterns: RegExp[];
}

const KNOWN_KEYS = new Set(Object.keys(DEFAULT_CONFIG));

function describe(v: unknown): string {
  return JSON.stringify(v) ?? String(v);
}

/** Validate a parsed JSON object. Throws ConfigError with every problem found. */
export function validateConfig(raw: unknown): LoadedConfig {
  const problems: string[] = [];
  const warnings: string[] = [];

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new ConfigError(["the config file must contain a JSON object { ... }"]);
  }
  const input = raw as Record<string, unknown>;
  for (const key of Object.keys(input)) {
    if (!KNOWN_KEYS.has(key) && !key.startsWith("_")) {
      warnings.push(`unknown key "${key}" is ignored (typo?)`);
    }
  }

  const cfg: BridgeConfig = { ...DEFAULT_CONFIG };
  const has = (k: keyof BridgeConfig) => input[k] !== undefined;

  const int = (k: keyof BridgeConfig, min: number, max: number) => {
    if (!has(k)) return;
    const v = input[k];
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
      problems.push(`"${k}" must be a whole number between ${min} and ${max} (got ${describe(v)})`);
    } else (cfg as unknown as Record<string, unknown>)[k] = v;
  };
  const num = (k: keyof BridgeConfig, min: number, max: number) => {
    if (!has(k)) return;
    const v = input[k];
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
      problems.push(`"${k}" must be a number between ${min} and ${max} (got ${describe(v)})`);
    } else (cfg as unknown as Record<string, unknown>)[k] = v;
  };
  const bool = (k: keyof BridgeConfig) => {
    if (!has(k)) return;
    const v = input[k];
    if (typeof v !== "boolean") problems.push(`"${k}" must be true or false (got ${describe(v)})`);
    else (cfg as unknown as Record<string, unknown>)[k] = v;
  };
  const str = (k: keyof BridgeConfig, allowEmpty: boolean) => {
    if (!has(k)) return;
    const v = input[k];
    if (typeof v !== "string" || (!allowEmpty && v.trim() === "")) {
      problems.push(`"${k}" must be ${allowEmpty ? "a" : "a non-empty"} text value in quotes (got ${describe(v)})`);
    } else (cfg as unknown as Record<string, unknown>)[k] = v.trim();
  };
  const flags = (k: "stableTrueValues" | "stableFalseValues") => {
    if (!has(k)) return;
    const v = input[k];
    if (!Array.isArray(v) || v.some((x) => !["string", "number", "boolean"].includes(typeof x))) {
      problems.push(`"${k}" must be a list like [true, 1, "1", "stable"] (got ${describe(v)})`);
    } else cfg[k] = v as FlagValue[];
  };

  int("bridgePort", 1024, 65535);
  str("vendorUrl", false);
  int("vendorTimeoutMs", 100, 60_000);
  str("weightField", false);
  str("stableField", true);
  flags("stableTrueValues");
  flags("stableFalseValues");
  bool("requireStable");
  str("timestampField", true);
  num("maxAgeSeconds", 1, 86_400);
  num("maxUnchangedSeconds", 0, 86_400);
  num("rejectBelowKg", 0, 1_000_000);
  num("multiplier", 0.000001, 1_000_000);
  int("decimals", 0, 3);
  int("cacheMs", 0, 10_000);
  bool("allowPreviewOrigins");
  str("token", true);
  int("rateLimitPerSecond", 1, 1000);

  if (has("inputUnit")) {
    const v = input.inputUnit;
    if (typeof v !== "string" || !(v in UNIT_TO_KG)) {
      problems.push(`"inputUnit" must be one of ${Object.keys(UNIT_TO_KG).join(", ")} (got ${describe(v)})`);
    } else cfg.inputUnit = v as InputUnit;
  }

  if (has("vendorUrl") && typeof cfg.vendorUrl === "string") {
    try {
      const u = new URL(cfg.vendorUrl);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error();
    } catch {
      problems.push(`"vendorUrl" must be a full http:// URL (got ${describe(input.vendorUrl)})`);
    }
  }

  for (const k of ["weightField", "stableField", "timestampField"] as const) {
    if (/[<>]/.test(cfg[k])) problems.push(`"${k}" still contains a placeholder (${cfg[k]}); run "scale-bridge probe" and fill the real field path`);
  }

  if (cfg.stableField === "" && cfg.requireStable) {
    problems.push(`"stableField" is empty but "requireStable" is true; set the field path or set requireStable to false`);
  }

  // ── Origins ──
  const exactOrigins = new Set<string>();
  const previewPatterns: RegExp[] = [];
  if (has("allowedOrigins")) {
    const v = input.allowedOrigins;
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) {
      problems.push(`"allowedOrigins" must be a list of origins like ["https://app.example.com"]`);
    } else {
      cfg.allowedOrigins = v as string[];
      for (const entry of cfg.allowedOrigins) {
        const o = entry.trim();
        if (/[<>]/.test(o)) {
          warnings.push(`origin ${describe(o)} is still a placeholder and is ignored`);
          continue;
        }
        if (o === "*" || o === "null") {
          problems.push(`origin ${describe(o)} is not allowed; list exact origins only`);
          continue;
        }
        if (o.includes("*")) {
          const m = /^https:\/\/([a-z0-9-]*\*[a-z0-9-]*)((?:\.[a-z0-9-]+){2,})(:\d+)?$/i.exec(o);
          if (!m || (m[1].match(/\*/g) ?? []).length !== 1) {
            problems.push(`preview origin ${describe(o)} must look like "https://myapp-*.vercel.app" (one * in the first label, https only)`);
            continue;
          }
          if (!cfg.allowPreviewOrigins) {
            warnings.push(`preview origin ${describe(o)} is ignored because "allowPreviewOrigins" is false`);
            continue;
          }
          const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const label = m[1].split("*").map(esc).join("[a-z0-9-]+");
          previewPatterns.push(new RegExp(`^https://${label}${esc(m[2].toLowerCase())}${esc(m[3] ?? "")}$`, "i"));
          continue;
        }
        let url: URL;
        try {
          url = new URL(o);
        } catch {
          problems.push(`origin ${describe(o)} is not a valid URL`);
          continue;
        }
        if (url.origin.toLowerCase() !== o.replace(/\/$/, "").toLowerCase()) {
          problems.push(`origin ${describe(o)} must be scheme + host (+ port) only, e.g. "${url.origin}"`);
          continue;
        }
        if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
          warnings.push(`origin ${describe(o)} is not https; only use this for local development`);
        }
        exactOrigins.add(url.origin);
      }
    }
  }
  if (exactOrigins.size === 0 && previewPatterns.length === 0 && problems.length === 0) {
    warnings.push(`no usable allowedOrigins: browsers will get 403 on /weight until you add the web app's origin`);
  }

  if (cfg.token !== "" && cfg.token.length < 16) {
    problems.push(`"token" must be empty (off) or at least 16 characters`);
  }

  if (problems.length > 0) throw new ConfigError(problems);
  return { config: cfg, warnings, exactOrigins, previewPatterns };
}

export function loadConfigFile(path: string): LoadedConfig {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    throw new ConfigError([
      code === "ENOENT"
        ? `config file not found: ${path} (copy scale-bridge.config.example.json to scale-bridge.config.json)`
        : `cannot read config file ${path} (${code ?? "error"})`,
    ]);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^﻿/, "")); // Notepad may add a BOM
  } catch (e) {
    throw new ConfigError([`config file ${path} is not valid JSON: ${(e as Error).message} (check commas and quotes)`]);
  }
  return validateConfig(parsed);
}
