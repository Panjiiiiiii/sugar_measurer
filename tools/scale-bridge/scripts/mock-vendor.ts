/**
 * Mock of the vendor endpoint for local testing (NO CORS headers, like the real one).
 *
 *   npx tsx scripts/mock-vendor.ts [port]        default port 5101
 *
 * Control it from another terminal / the browser:
 *   GET /api/weight/last                 current reading
 *   GET /set?weight=12340&stable=1       change the reading (stable=0 for moving)
 *   GET /set?mode=down|slow|garbage|ok   simulate failures
 */
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 5101);
let weight = 0;
let stable = false;
let mode: "ok" | "down" | "slow" | "garbage" = "ok";
let updatedAt = new Date();

createServer((req, res) => {
  const u = new URL(req.url ?? "/", "http://localhost");
  if (u.pathname === "/set") {
    if (u.searchParams.has("weight")) weight = Number(u.searchParams.get("weight"));
    if (u.searchParams.has("stable")) stable = u.searchParams.get("stable") === "1";
    if (u.searchParams.has("mode")) mode = u.searchParams.get("mode") as typeof mode;
    updatedAt = new Date();
    res.end(JSON.stringify({ weight, stable, mode }));
    return;
  }
  if (u.pathname !== "/api/weight/last") {
    res.statusCode = 404;
    res.end();
    return;
  }
  if (mode === "down") return req.socket.destroy();
  if (mode === "slow") return; // never answers
  res.setHeader("Content-Type", "application/json");
  if (mode === "garbage") return res.end("<html>error</html>");
  res.end(JSON.stringify({ status: "success", data: { weight, stable, unit: "kg", timestamp: updatedAt.toISOString() } }));
}).listen(port, "127.0.0.1", () => console.log(`mock vendor on http://127.0.0.1:${port}/api/weight/last`));
