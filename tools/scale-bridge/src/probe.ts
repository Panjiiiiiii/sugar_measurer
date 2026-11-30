/**
 * `scale-bridge probe`: call the vendor once, print everything, and guess
 * which JSON fields hold the weight / stable flag / timestamp / unit / id.
 */
import { parseTimestamp, parseWeightValue } from "./reading.ts";

export interface Candidate {
  kind: "weight" | "stable" | "timestamp" | "unit" | "id";
  path: string;
  value: unknown;
  score: number;
}

function flatten(v: unknown, prefix: string, out: [string, unknown][], depth: number) {
  if (depth > 8) return;
  if (v !== null && typeof v === "object") {
    const entries = Array.isArray(v) ? v.slice(0, 20).map((x, i) => [String(i), x] as const) : Object.entries(v);
    for (const [k, child] of entries) flatten(child, prefix ? `${prefix}.${k}` : k, out, depth + 1);
  } else {
    out.push([prefix, v]);
  }
}

export function detectCandidates(body: unknown): Candidate[] {
  const leaves: [string, unknown][] = [];
  flatten(body, "", leaves, 0);
  const found: Candidate[] = [];
  for (const [path, value] of leaves) {
    const key = (path.split(".").pop() ?? "").toLowerCase();
    const isNum = parseWeightValue(value) !== null;

    if (typeof value === "boolean" || /stab|steady|lock|motion|settled/.test(key)) {
      found.push({ kind: "stable", path, value, score: (/stab|steady|lock|settled/.test(key) ? 2 : 0) + (typeof value === "boolean" ? 1 : 0) });
    }
    const looksTime = /time|date|^ts$|_at$|at$|stamp/.test(key);
    if ((looksTime && parseTimestamp(value)) || (typeof value === "string" && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value))) {
      found.push({ kind: "timestamp", path, value, score: looksTime ? 2 : 1 });
      continue;
    }
    if (/^(unit|units|satuan|uom)$/.test(key) || (typeof value === "string" && /^(kg|g|t|ton|kw|kuintal|lb)$/i.test(value))) {
      found.push({ kind: "unit", path, value, score: 2 });
      continue;
    }
    if (/^(id|seq|sequence|no|nomor|counter|count|index|serial)$|_id$|id$/.test(key) && value !== null && typeof value !== "boolean") {
      found.push({ kind: "id", path, value, score: 1 });
      continue;
    }
    if (isNum && typeof value !== "boolean") {
      const score = (/weight|berat|bruto|gross|netto|net|value|kg|nilai|load/.test(key) ? 2 : 0) + (typeof value === "number" ? 1 : 0);
      found.push({ kind: "weight", path, value, score });
    }
  }
  return found.sort((a, b) => b.score - a.score);
}

export async function runProbe(url: string, timeoutMs: number, print: (s: string) => void = console.log): Promise<number> {
  print(`Probing vendor: GET ${url}`);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let status: number;
  let headers: [string, string][];
  let text: string;
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    status = res.status;
    headers = [...res.headers.entries()];
    text = await res.text();
  } catch (e) {
    print(ctrl.signal.aborted ? `FAILED: no answer within ${timeoutMs} ms (vendor_timeout)` : `FAILED: cannot connect (${(e as { cause?: { code?: string } }).cause?.code ?? "network error"}) - is the vendor program running?`);
    return 1;
  } finally {
    clearTimeout(timer);
  }

  print(`\nHTTP status: ${status}`);
  print("Headers:");
  for (const [k, v] of headers) print(`  ${k}: ${v}`);
  print(`\nRaw body (${text.length} chars):`);
  print(text.length > 4000 ? `${text.slice(0, 4000)}\n... (truncated)` : text);

  let body: unknown;
  try {
    body = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    print("\nThe body is NOT JSON. The bridge cannot use this endpoint as is; ask the vendor for the JSON format.");
    return 2;
  }

  const cands = detectCandidates(body);
  print("\nCandidate fields (best guess first):");
  const kinds: Candidate["kind"][] = ["weight", "stable", "timestamp", "unit", "id"];
  for (const kind of kinds) {
    const list = cands.filter((c) => c.kind === kind);
    print(`  ${kind.padEnd(9)} ${list.length ? list.map((c) => `${c.path} = ${JSON.stringify(c.value)}`).join(" | ") : "(none found)"}`);
  }
  const best = (k: Candidate["kind"]) => cands.find((c) => c.kind === k)?.path ?? "";
  print("\nSuggested config lines (check them against the vendor documentation!):");
  print(`  "weightField": ${JSON.stringify(best("weight"))},`);
  print(`  "stableField": ${JSON.stringify(best("stable"))},`);
  print(`  "timestampField": ${JSON.stringify(best("timestamp"))},`);
  print("\nTip: run probe again with a truck on the scale, while it settles, and with the scale empty, and compare the values.");
  return 0;
}
