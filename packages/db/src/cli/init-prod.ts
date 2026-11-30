/**
 * One-shot production database initializer:
 *   1. Runs every pending @synan/db migration and installs/upgrades the pg-boss job schema.
 *   2. Idempotently creates (or rotates passwords for) the four least-privilege LOGIN roles:
 *        synan_api   -> app_api
 *        synan_vault -> app_vault
 *        synan_scan  -> app_scan
 *        synan_jobs  -> app_jobs, app_api
 *   3. Verifies role separation with assertRoleSeparation() before exiting.
 *
 * Env:
 *   DATABASE_ADMIN_URL  owner/superuser connection to the target database
 *   PG_API_PASSWORD     login password for synan_api
 *   PG_VAULT_PASSWORD   login password for synan_vault
 *   PG_SCAN_PASSWORD    login password for synan_scan
 *   PG_JOBS_PASSWORD    login password for synan_jobs
 */
import pg from "pg";
import { assertRoleSeparation, createDatabases } from "../client";
import { runMigrations } from "../migrate";

const ROLES = [
  { login: "synan_api", envKey: "PG_API_PASSWORD", groups: ["app_api"] },
  { login: "synan_vault", envKey: "PG_VAULT_PASSWORD", groups: ["app_vault"] },
  { login: "synan_scan", envKey: "PG_SCAN_PASSWORD", groups: ["app_scan"] },
  { login: "synan_jobs", envKey: "PG_JOBS_PASSWORD", groups: ["app_jobs", "app_api"] },
] as const;

function withCredentials(baseUrl: string, username: string, password: string): string {
  const u = new URL(baseUrl);
  u.username = username;
  u.password = password;
  return u.toString();
}

export async function initProductionDatabase(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const adminUrl = env.DATABASE_ADMIN_URL?.trim();
  if (!adminUrl) throw new Error("DATABASE_ADMIN_URL is required");

  const passwords = {} as Record<(typeof ROLES)[number]["login"], string>;
  for (const r of ROLES) {
    const pw = env[r.envKey]?.trim();
    if (!pw || pw.length < 12) throw new Error(`${r.envKey} is required (at least 12 characters)`);
    passwords[r.login] = pw;
  }

  console.log("[db:init] applying migrations and pg-boss schema...");
  await runMigrations(adminUrl);

  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const dbNameRes = await client.query<{ name: string }>("SELECT current_database() AS name");
    const dbIdent = client.escapeIdentifier(dbNameRes.rows[0]!.name);

    for (const r of ROLES) {
      const loginIdent = client.escapeIdentifier(r.login);
      const pwLit = client.escapeLiteral(passwords[r.login]);
      const exists = (await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [r.login])).rowCount;
      if (exists) {
        await client.query(`ALTER ROLE ${loginIdent} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD ${pwLit}`);
      } else {
        await client.query(`CREATE ROLE ${loginIdent} LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD ${pwLit}`);
      }
      for (const grp of r.groups) {
        await client.query(`GRANT ${client.escapeIdentifier(grp)} TO ${loginIdent}`);
      }
      await client.query(`GRANT CONNECT ON DATABASE ${dbIdent} TO ${loginIdent}`);
    }
    console.log("[db:init] ensured 4 production login roles (synan_api, synan_vault, synan_scan, synan_jobs)");
  } finally {
    await client.end();
  }

  const dbs = createDatabases({
    url: withCredentials(adminUrl, "synan_api", passwords.synan_api),
    vaultUrl: withCredentials(adminUrl, "synan_vault", passwords.synan_vault),
    scanUrl: withCredentials(adminUrl, "synan_scan", passwords.synan_scan),
    requireSeparateRoles: true,
    max: 1,
    vaultMax: 1,
    scanMax: 1,
  });
  try {
    await assertRoleSeparation(dbs);
    console.log("[db:init] role separation verified");
  } finally {
    await dbs.end();
  }
}

const isMain = process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop()!);
if (isMain) {
  await initProductionDatabase();
}
