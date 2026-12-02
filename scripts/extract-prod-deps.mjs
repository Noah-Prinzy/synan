#!/usr/bin/env node
/**
 * Extracts exact locked versions of Synan's 8 backend production runtime dependencies
 * (drizzle-orm, express, fflate, jose, pg, pg-boss, ws, zod) from pnpm-lock.yaml and writes a
 * minimal root package.json for fast, low-memory Docker runtime builds on GCP e2-micro.
 *
 * Avoids pulling 450+ Expo / React Native / Babel / PGlite / test packages from the monorepo
 * lockfile into the backend container image.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outPath = process.argv[2] ? resolve(process.argv[2]) : join(ROOT, "deploy/runtime-package.json");

const RUNTIME_PACKAGES = [
  "drizzle-orm",
  "express",
  "fflate",
  "jose",
  "pg",
  "pg-boss",
  "ws",
  "zod",
];

const lockText = readFileSync(join(ROOT, "pnpm-lock.yaml"), "utf8");
const importerSections = ["apps/api:", "packages/db:", "packages/contracts:"];

const pinned = {};
for (const pkg of RUNTIME_PACKAGES) {
  let version = null;
  for (const section of importerSections) {
    const start = lockText.indexOf(`\n  ${section}\n`);
    if (start < 0) continue;
    const nextSection = lockText.indexOf("\n  apps/", start + section.length + 4);
    const nextPkg = lockText.indexOf("\n  packages/", start + section.length + 4);
    const nextPackagesBlock = lockText.indexOf("\npackages:\n", start + section.length + 4);
    const ends = [nextSection, nextPkg, nextPackagesBlock].filter((i) => i > start);
    const slice = lockText.slice(start, ends.length ? Math.min(...ends) : undefined);
    const escaped = pkg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = new RegExp(`\\n      ${escaped}:\\n        specifier: [^\\n]+\\n        version: ([^\\s(]+)`).exec(slice);
    if (m) {
      version = m[1].replace(/^['"]|['"]$/g, "");
      break;
    }
  }
  if (!version) throw new Error(`Could not resolve locked version for ${pkg} in pnpm-lock.yaml`);
  pinned[pkg] = version;
}

const manifest = {
  name: "synan-backend-runtime",
  private: true,
  type: "module",
  dependencies: pinned,
};

writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`Wrote ${outPath} with ${Object.keys(pinned).length} locked runtime deps:`, pinned);
