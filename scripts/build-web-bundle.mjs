#!/usr/bin/env node
/**
 * Unified web production build for Vercel: builds all three static Vite apps against VITE_API_URL
 * and merges them into `dist-web/` with the exact base paths they are configured for:
 *   /         apps/attendee/dist
 *   /admin/   apps/admin/dist
 *   /scan/    apps/scanner/dist
 */
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT } from "./lib/util.mjs";

const OUT = join(ROOT, "dist-web");

function runBuild(filter) {
  const res = spawnSync(process.execPath, [join(ROOT, "scripts/lib/pnpm.mjs"), "--filter", filter, "run", "build"], {
    cwd: ROOT,
    stdio: "inherit",
    env: process.env,
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

if (!process.env.VITE_API_URL) {
  console.warn("[build-web-bundle] WARNING: VITE_API_URL is unset — web apps will build in mock/demo mode.");
} else {
  console.log(`[build-web-bundle] building web apps for API: ${process.env.VITE_API_URL}`);
}

runBuild("@synan/attendee");
runBuild("@synan/admin");
runBuild("@synan/scanner");

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

cpSync(join(ROOT, "apps/attendee/dist"), OUT, { recursive: true });
cpSync(join(ROOT, "apps/admin/dist"), join(OUT, "admin"), { recursive: true });
cpSync(join(ROOT, "apps/scanner/dist"), join(OUT, "scan"), { recursive: true });

for (const required of ["index.html", "sw.js", "admin/index.html", "scan/index.html"]) {
  if (!existsSync(join(OUT, required))) {
    console.error(`[build-web-bundle] missing expected output: dist-web/${required}`);
    process.exit(1);
  }
}
console.log("[build-web-bundle] assembled dist-web/ (/, /admin/, /scan/) successfully.");
