/**
 * Build dist/scale-bridge.cjs (one bundled file) and, unless --bundle-only,
 * dist/scale-bridge.exe as a Node.js Single Executable Application (SEA).
 *
 * Windows only for the .exe step. Requires: esbuild, postject (devDependencies).
 *   npm install
 *   npm run build:exe
 */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const bundleOnly = process.argv.includes("--bundle-only");

mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [join(root, "src", "cli.ts")],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs", // SEA requires a single CommonJS script
  outfile: join(dist, "scale-bridge.cjs"),
  legalComments: "none",
  logLevel: "info",
});
copyFileSync(join(root, "scale-bridge.config.example.json"), join(dist, "scale-bridge.config.example.json"));

if (bundleOnly) process.exit(0);
if (process.platform !== "win32") {
  console.error("The .exe step must run on Windows (it copies this machine's node.exe).");
  process.exit(1);
}

const seaConfig = join(dist, "sea-config.json");
const blob = join(dist, "sea-prep.blob");
const exe = join(dist, "scale-bridge.exe");
writeFileSync(
  seaConfig,
  JSON.stringify({ main: join(dist, "scale-bridge.cjs"), output: blob, disableExperimentalSEAWarning: true, useCodeCache: false }, null, 2),
);
execFileSync(process.execPath, ["--experimental-sea-config", seaConfig], { stdio: "inherit" });
if (existsSync(exe)) rmSync(exe);
copyFileSync(process.execPath, exe);

// node.exe is Authenticode-signed; injecting invalidates the signature. Remove it if signtool exists.
try {
  execFileSync("signtool", ["remove", "/s", exe], { stdio: "ignore" });
} catch {
  console.warn("signtool not found: the exe keeps an invalid signature (works, but some antivirus tools may complain).");
}

const require = createRequire(import.meta.url);
const postjectCli = require.resolve("postject/dist/cli.js");
execFileSync(
  process.execPath,
  [postjectCli, exe, "NODE_SEA_BLOB", blob, "--sentinel-fuse", "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2", "--overwrite"],
  { stdio: "inherit" },
);
rmSync(blob);
rmSync(seaConfig);
console.log(`Built ${exe}`);
