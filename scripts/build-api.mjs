#!/usr/bin/env node
/**
 * Compiles Synan's backend entrypoints (@synan/db and @synan/api) into standalone Node 24 ESM
 * bundles in packages/db/dist/ and apps/api/dist/ so production containers run directly on
 * `node` without tsx, pnpm, or corepack overhead (~150–250 MB RAM saved on e2-micro).
 *
 * Workspace code (@synan/contracts) is resolved directly from packages/contracts/package.json
 * exports and bundled inline (works without pnpm workspace symlinks inside minimal Docker builds);
 * third-party runtime packages remain external and resolve from production node_modules.
 */
import { readFileSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const requireFromApi = createRequire(join(ROOT, "apps/api/package.json"));
const esbuild = requireFromApi(process.env.ESBUILD_PATH || "esbuild");

const dbDist = join(ROOT, "packages/db/dist");
const apiDist = join(ROOT, "apps/api/dist");

rmSync(dbDist, { recursive: true, force: true });
rmSync(apiDist, { recursive: true, force: true });

const contractsPkg = JSON.parse(readFileSync(join(ROOT, "packages/contracts/package.json"), "utf8"));
const contractsExports = contractsPkg.exports ?? {};

/** Resolve @synan/contracts and subpaths directly from packages/contracts/src without workspace symlinks. */
const resolveContractsPlugin = {
  name: "resolve-synan-contracts",
  setup(build) {
    build.onResolve({ filter: /^@synan\/contracts(\/.*)?$/ }, (args) => {
      const sub = args.path === "@synan/contracts" ? "." : `.${args.path.slice("@synan/contracts".length)}`;
      const target = contractsExports[sub];
      if (typeof target !== "string") return null;
      return { path: join(ROOT, "packages/contracts", target) };
    });
  },
};

const DB_EXTERNALS = [
  "drizzle-orm",
  "drizzle-orm/*",
  "pg",
  "pg-boss",
  "@electric-sql/pglite",
  "@electric-sql/pglite/*",
];

const API_EXTERNALS = [
  ...DB_EXTERNALS,
  "express",
  "fflate",
  "jose",
  "ws",
  "zod",
  "zod/*",
  "@synan/db/testing",
];

/** Rewrite @synan/db imports inside apps/api/dist/* to the compiled packages/db/dist/index.mjs. */
const linkCompiledDbPlugin = {
  name: "link-compiled-synan-db",
  setup(build) {
    build.onResolve({ filter: /^@synan\/db$/ }, () => ({
      path: "../../../packages/db/dist/index.mjs",
      external: true,
    }));
  },
};

const common = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  splitting: true,
  sourcemap: true,
  outExtension: { ".js": ".mjs" },
  logLevel: "info",
};

await esbuild.build({
  ...common,
  entryPoints: {
    index: join(ROOT, "packages/db/src/index.ts"),
    "init-prod": join(ROOT, "packages/db/src/cli/init-prod.ts"),
  },
  outdir: dbDist,
  external: DB_EXTERNALS,
  plugins: [resolveContractsPlugin],
});

await esbuild.build({
  ...common,
  entryPoints: {
    main: join(ROOT, "apps/api/src/main.ts"),
    worker: join(ROOT, "apps/api/src/worker.ts"),
    "bootstrap-admin": join(ROOT, "apps/api/src/tasks/bootstrap-admin.ts"),
    secrets: join(ROOT, "apps/api/src/tasks/secrets.ts"),
  },
  outdir: apiDist,
  external: API_EXTERNALS,
  plugins: [resolveContractsPlugin, linkCompiledDbPlugin],
});

const outputs = [
  "packages/db/dist/index.mjs",
  "packages/db/dist/init-prod.mjs",
  "apps/api/dist/main.mjs",
  "apps/api/dist/worker.mjs",
  "apps/api/dist/bootstrap-admin.mjs",
  "apps/api/dist/secrets.mjs",
];

for (const rel of outputs) {
  const bytes = statSync(join(ROOT, rel)).size;
  console.log(`Built ${rel} (${(bytes / 1024).toFixed(1)} KB)`);
}
