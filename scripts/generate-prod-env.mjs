#!/usr/bin/env node
/**
 * Generates a ready-to-fill production environment file (deploy/.env.prod) with fresh cryptographic
 * keys and random PostgreSQL role passwords. Never overwrites an existing file unless --force is passed.
 *
 * Usage:
 *   node scripts/generate-prod-env.mjs --api-domain 34-123-45-67.sslip.io --web-origin https://synan.vercel.app
 */
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./lib/util.mjs";

const args = process.argv.slice(2);
const arg = (flag, fallback = "") => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const apiDomain = arg("--api-domain", "REPLACE-WITH-VM-IP.sslip.io").replace(/^https?:\/\//, "").replace(/\/+$/, "");
const webOrigin = arg("--web-origin", "https://REPLACE-WITH-VERCEL-APP.vercel.app").replace(/\/+$/, "");
const outPath = arg("--out", join(ROOT, "deploy", ".env.prod"));
const force = args.includes("--force");

if (existsSync(outPath) && !force) {
  console.error(`Refusing to overwrite existing ${outPath}. Pass --force to regenerate.`);
  process.exit(1);
}

const randPass = () => randomBytes(24).toString("base64url");
const randKey = () => randomBytes(32).toString("base64");

// Ed25519 private JWK for access-token signing (accepted directly by jose importJWK).
const { privateKey } = generateKeyPairSync("ed25519");
const jwk = privateKey.export({ format: "jwk" });
const accessJwk = JSON.stringify({ ...jwk, kid: `tok-${randomBytes(4).toString("hex")}`, alg: "EdDSA", use: "sig" });

const pgAdminPass = randPass();
const pgApiPass = randPass();
const pgVaultPass = randPass();
const pgScanPass = randPass();
const pgJobsPass = randPass();

const dataKey = `k1:${randKey()}`;
const blindKey = `bi1:${randKey()}`;

const content = `# Synan production environment — GENERATED LOCALLY. NEVER COMMIT THIS FILE.
# Fill in BREVO_API_KEY, MAIL_FROM_EMAIL, BOOTSTRAP_ADMIN_EMAIL, and BOOTSTRAP_ADMIN_PASSWORD,
# then copy to your GCP VM at /opt/synan/deploy/.env.prod (chmod 600).

# Public HTTPS hostname served by Caddy on this VM (e.g. 34-123-45-67.sslip.io or api.yourdomain.com)
API_DOMAIN=${apiDomain}

# Public HTTPS origin where the 3 web apps are hosted on Vercel (no trailing slash)
WEB_ORIGIN=${webOrigin}

# Comma-separated CORS / WebSocket origins (add custom domains or preview URLs if needed)
ALLOWED_ORIGINS=${webOrigin}

# PostgreSQL 17 credentials (auto-provisioned by deploy/docker-compose.yml migrate service)
POSTGRES_DB=synan
POSTGRES_USER=synan_admin
POSTGRES_PASSWORD=${pgAdminPass}
PG_API_PASSWORD=${pgApiPass}
PG_VAULT_PASSWORD=${pgVaultPass}
PG_SCAN_PASSWORD=${pgScanPass}
PG_JOBS_PASSWORD=${pgJobsPass}

# Field encryption & blind index keys (AES-256-GCM + HMAC-SHA256)
DB_DATA_KEYS=${dataKey}
DB_DATA_KEY_ACTIVE=k1
DB_BLIND_INDEX_KEYS=${blindKey}
DB_BLIND_INDEX_KEY_ACTIVE=bi1

# Ed25519 access-token signing key (single-line JWK)
ACCESS_TOKEN_PRIVATE_JWK=${accessJwk}

# Password hashing cost (2^16 = 64 MB per concurrent login; balanced for e2-micro 1 GB RAM)
SCRYPT_LOG_N=16

# Transactional email via Brevo HTTP API (port 443; GCP blocks outbound SMTP 25/465/587)
MAIL_TRANSPORT=brevo
BREVO_API_KEY=
MAIL_FROM_EMAIL=
MAIL_FROM_NAME=Synan

# One-time first admin bootstrap (run: docker compose exec api pnpm --filter @synan/api bootstrap:admin)
BOOTSTRAP_ADMIN_EMAIL=
BOOTSTRAP_ADMIN_PASSWORD=
BOOTSTRAP_ADMIN_NAME=Platform Admin
`;

writeFileSync(outPath, content, { mode: 0o600 });
console.log(`Generated ${outPath} (mode 0600). Fill in BREVO_API_KEY, MAIL_FROM_EMAIL, and BOOTSTRAP_ADMIN_* before deploying.`);
