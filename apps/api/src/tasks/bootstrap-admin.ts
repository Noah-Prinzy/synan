/**
 * Idempotent production bootstrap for the first platform admin account (since SEED=dev is refused in
 * production). Safe to re-run: if the email already exists in `users`, nothing is overwritten.
 *
 * Env:
 *   BOOTSTRAP_ADMIN_EMAIL     required email for the initial admin
 *   BOOTSTRAP_ADMIN_PASSWORD  required password (>= 12 chars)
 *   BOOTSTRAP_ADMIN_NAME      optional display name (default "Platform Admin")
 */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { hashPassword } from "../lib/crypto.js";
import type { Repos } from "../repo/types.js";

export interface BootstrapAdminInput {
  email: string;
  password: string;
  displayName?: string;
  scryptLogN?: number;
}

export interface BootstrapAdminResult {
  status: "created" | "already_exists";
  userId: string;
}

export async function bootstrapAdmin(repos: Repos, input: BootstrapAdminInput): Promise<BootstrapAdminResult> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new Error("BOOTSTRAP_ADMIN_EMAIL must be a valid email address");
  }
  if (input.password.length < 12) {
    throw new Error("BOOTSTRAP_ADMIN_PASSWORD must be at least 12 characters");
  }

  const existing = await repos.users.byEmail(email);
  if (existing) {
    return { status: "already_exists", userId: existing.id };
  }

  const id = randomUUID();
  const passwordHash = await hashPassword(input.password, input.scryptLogN);
  await repos.users.insert({
    id,
    email,
    password_hash: passwordHash,
    role: "admin",
    mfa_enrolled_at: null,
    mfa_secret: null,
    display_name: input.displayName?.trim() || "Platform Admin",
    invited_at: null,
  });
  return { status: "created", userId: id };
}

const isMain = process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop()!);
if (isMain) {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email || !password) {
    console.error("BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD (>= 12 chars) are required.");
    process.exit(2);
  }
  const { loadConfig } = await import("../config.js");
  const { createRepos } = await import("../app.js");
  const config = loadConfig();
  if (config.repo === "memory") {
    console.error("bootstrap:admin needs REPO=postgres (or pglite); the in-memory repository is ephemeral.");
    process.exit(2);
  }
  const repos = await createRepos(config);
  try {
    const res = await bootstrapAdmin(repos, {
      email,
      password,
      displayName: process.env.BOOTSTRAP_ADMIN_NAME,
    });
    console.log(`[bootstrap:admin] ${res.status} (id=${res.userId}). Sign in at Admin Command and enrol MFA on first privileged action.`);
  } finally {
    await repos.close?.();
  }
}
