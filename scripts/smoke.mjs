#!/usr/bin/env node
/**
 * Smoke test: boots the real Next.js server (embedded PGlite, no external
 * services) and verifies the HTTP surface: health, auth enforcement, sign-in
 * page, and console redirect. Exit code 0 = smoke passed.
 */
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const server = spawn("npx", ["next", "start", "-p", String(PORT)], {
  env: { ...process.env, GM_DB_DRIVER: "pglite", DATABASE_URL: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function waitForServer(timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return res;
    } catch {
      /* server not up yet */
    }
    await sleep(500);
  }
  return null;
}

async function main() {
  const health = await waitForServer();
  if (!health) {
    console.error("Server did not start. Log:\n" + serverLog.slice(-3000));
    process.exitCode = 1;
    return;
  }
  const healthBody = await health.json();
  check(
    "health endpoint",
    healthBody.status === "ok" && healthBody.driver === "pglite",
    JSON.stringify(healthBody),
  );

  const overview = await fetch(`${BASE}/api/overview`);
  check("auth enforced on /api/overview", overview.status === 401, `status ${overview.status}`);

  const verify = await fetch(`${BASE}/api/audit/verify`);
  check("auth enforced on /api/audit/verify", verify.status === 401, `status ${verify.status}`);

  const sentences = await fetch(`${BASE}/api/sentences`);
  check("auth enforced on /api/sentences", sentences.status === 401, `status ${sentences.status}`);

  const signIn = await fetch(`${BASE}/sign-in`);
  const signInText = await signIn.text();
  check(
    "sign-in page renders",
    signIn.status === 200 && signInText.includes("Greymatter"),
    `status ${signIn.status}`,
  );

  const home = await fetch(`${BASE}/`, { redirect: "manual" });
  check("unauthenticated home redirects to sign-in", [307, 302].includes(home.status), `status ${home.status}`);

  const notFound = await fetch(`${BASE}/api/nonexistent-endpoint`);
  check("unknown API 404s cleanly", notFound.status === 404, `status ${notFound.status}`);
}

main()
  .catch((err) => {
    console.error("Smoke crashed:", err);
    process.exitCode = 1;
  })
  .finally(() => {
    server.kill("SIGTERM");
    const failed = results.filter((r) => !r.ok);
    console.log(`\nSmoke: ${results.length - failed.length}/${results.length} checks passed.`);
    if (failed.length > 0) process.exitCode = 1;
    setTimeout(() => process.exit(process.exitCode ?? 0), 300);
  });
