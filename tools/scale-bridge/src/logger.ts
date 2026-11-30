/**
 * Append-only log file with size-based rotation:
 * scale-bridge.log → scale-bridge.log.1 → … → scale-bridge.log.<keep>.
 */
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname } from "node:path";

export interface FileLoggerOptions {
  path: string;
  maxBytes?: number;
  keep?: number;
  /** Also echo to stdout. */
  echo?: boolean;
}

export function createFileLogger(opts: FileLoggerOptions): (line: string) => void {
  const maxBytes = opts.maxBytes ?? 1_000_000;
  const keep = opts.keep ?? 5;
  mkdirSync(dirname(opts.path), { recursive: true });
  let size = existsSync(opts.path) ? statSync(opts.path).size : 0;

  const rotate = () => {
    rmSync(`${opts.path}.${keep}`, { force: true });
    for (let i = keep - 1; i >= 1; i--) {
      if (existsSync(`${opts.path}.${i}`)) renameSync(`${opts.path}.${i}`, `${opts.path}.${i + 1}`);
    }
    if (existsSync(opts.path)) renameSync(opts.path, `${opts.path}.1`);
    size = 0;
  };

  return (line: string) => {
    const data = line.endsWith("\n") ? line : `${line}\n`;
    try {
      if (size + data.length > maxBytes) rotate();
      appendFileSync(opts.path, data, "utf8");
      size += Buffer.byteLength(data);
    } catch {
      // Logging must never take the bridge down.
    }
    if (opts.echo) process.stdout.write(data);
  };
}
