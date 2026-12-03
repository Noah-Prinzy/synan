/**
 * D-42 · desk confirmation: the four-digit desk code on the attendee's pass (or, without one, a
 * photo ID the clerk checked) before the desk binds a band. Runs on both backends (REPO=pglite for SQL).
 */
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deskCodeAt, deskCodeForStep as pureCodeForStep, base64UrlToBytes, hmacSha256 } from "@synan/contracts/desk-code";
import type { Role } from "@synan/contracts/enums";
import { MeEvent } from "@synan/contracts/ws";
import { ConfirmIdentityRequest, PortalCodeBatch, type TokenPair } from "@synan/contracts/rest";
import { createHmac } from "node:crypto";
import { deskCodeForStep, hashPassword, verifyDeskCode } from "../src/lib/crypto.js";
import { addAttendee, devEmail, errCode, mfaCode, sqlAsOwner, startHarness, type Harness } from "./helpers.js";
import { entryHash } from "../src/domain/audit.js";
import { deskConfirmFor } from "../src/domain/desk-confirm.js";
import type { MemoryTables } from "../src/repo/memory.js";

let h: Harness;
let organiser: string;

const clerk = { id: "", email: "" };
const clerkToken = async () => (await h.login(clerk.email)).access_token;

beforeAll(async () => {
  h = await startHarness();
  organiser = (await h.login(h.seed.emails.organiser)).access_token;
  clerk.id = randomUUID();
  clerk.email = devEmail(`desk-${clerk.id.slice(0, 6)}`);
  await h.app.ctx.repos.users.insert({ id: clerk.id, email: clerk.email, password_hash: await hashPassword(h.seed.password, 12), role: "desk_clerk" as Role, mfa_enrolled_at: null, mfa_secret: null, display_name: null });
  const admin = (await h.login(h.seed.emails.admin)).access_token;
  const t = h.clock.now();
  const a = await h.call("POST", "/staff-assignments", { token: admin, body: {
    user_id: clerk.id, checkpoint_id: h.seed.checkpoints.mainIn, event_id: h.seed.eventId,
    shift_start: new Date(t - 3_600_000).toISOString(), shift_end: new Date(t + 12 * 3_600_000).toISOString(),
  } });
  expect(a.status).toBe(201);
});
afterAll(async () => h.close());

async function signIn(email: string): Promise<string> {
  await h.call("POST", "/auth/email-link", { body: { email } });
  const token = /#token=([A-Za-z0-9_-]+)/.exec([...h.mailer.outbox].reverse().find((m) => m.tag === "auth.link" && m.to === email)!.text)![1]!;
  return (await h.call<TokenPair>("POST", "/auth/verify", { body: { token } })).body.access_token;
}

/** A confirmed registration with a pass and no band; the attendee signed in. */
async function withoutBand() {
  const a = await addAttendee(h, "ORDINARY");
  for (const c of await h.app.ctx.repos.carriers.forCredential(a.credentialId)) if (c.kind === "nfc") await h.app.ctx.repos.carriers.update(c.id, { state: "retired" });
  const email = (await h.app.ctx.repos.attendees.byId(a.id))!.email!;
  return { ...a, email, attendee: await signIn(email) };
}

async function deskSecretOf(attendee: string): Promise<string> {
  const r = await h.call<PortalCodeBatch>("GET", `/me/credential/codes?event_id=${h.seed.eventId}`, { token: attendee });
  expect(r.status).toBe(200);
  expect(PortalCodeBatch.safeParse(r.body).success).toBe(true);
  expect(r.body.desk_secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
  return r.body.desk_secret!;
}

async function stockBand() {
  const uid = `04${randomBytes(6).toString("hex").toUpperCase()}`;
  const token = (await h.login(h.seed.emails.organiser)).access_token; // the manual clock may have moved past the last token
  expect((await h.call<{ imported: number }>("POST", "/carriers/import", { token, body: { chip_profile: "ntag_uid", identifiers: [uid] } })).body.imported).toBe(1);
  return uid;
}

/** One stepped-up admin token for the file: a second-factor code is refused if replayed within its step. */
let stepped: string | null = null;
const adminStepped = async () => {
  if (stepped) return stepped;
  const admin = (await h.login(h.seed.emails.admin)).access_token;
  stepped = (await h.call<TokenPair>("POST", "/auth/mfa/verify", { token: admin, body: { code: mfaCode(h) } })).body.access_token;
  return stepped;
};

/**
 * Move this pass's desk entries `ms` into the past, re-hashing the chain, as if that much time had
 * passed. On PostgreSQL the audit trigger stamps entries with the database's clock and the windows
 * are measured on it, which the test's manual clock cannot move; ageing the entries (as the retention
 * test does) is the honest equivalent on both stores.
 */
async function ageDeskEntries(credentialId: string, ms: number) {
  const target = `credential:${credentialId}`;
  if (h.app.ctx.repos.kind === "memory") {
    const t = (h.app.ctx.repos as unknown as { tables: MemoryTables }).tables;
    let prev = t.auditHead.prunedAnchor;
    for (const r of t.audit) {
      if (r.target === target && r.action.startsWith("desk.identity")) r.at = new Date(r.at.getTime() - ms);
      r.prev_hash = prev;
      r.hash = entryHash(prev, r);
      prev = r.hash;
    }
    t.auditHead.lastHash = prev;
    return;
  }
  await sqlAsOwner(h, `
    set session_replication_role = replica;
    update audit_log set at = at - make_interval(secs => ${ms / 1000}) where target = '${target}' and action like 'desk.identity%';
    do $$
    declare r record; prev text := coalesce((select pruned_anchor_hash from audit_chain_head), repeat('0', 64));
    begin
      for r in select * from audit_log order by id loop
        update audit_log set prev_hash = prev,
          hash = audit_entry_hash(prev, r.id, r.actor_id, r.action, r.target, r.meta_jsonb, r.at) where id = r.id
        returning hash into prev;
      end loop;
      update audit_chain_head set last_hash = prev;
    end $$;
    set session_replication_role = origin;
  `);
}

const confirm = async (token: string, registrationId: string, body: unknown) =>
  h.call<{ method: string; valid_until: string; confirmed_at: string }>("POST", `/registrations/${registrationId}/confirm-identity`, { token, body });
/** A code that is not the current one nor either neighbour. */
function wrongFor(secret: string): string {
  const near = [-1, 0, 1].map((d) => deskCodeAt(secret, h.clock.now() + d * 30_000));
  for (let n = 0; ; n++) {
    const c = String(n).padStart(4, "0");
    if (!near.includes(c)) return c;
  }
}
const auditOf = async (credentialId: string) =>
  (await h.app.ctx.repos.audit.all()).filter((e) => e.target === `credential:${credentialId}` && e.action.startsWith("desk.identity"));

describe("D-42 · the desk code", () => {
  it("the phone's derivation (contracts, pure JS) matches the server's (node:crypto) for fixed times", () => {
    const secret = randomBytes(32).toString("base64url");
    // A fixed time and its neighbours, and a time step past 2^32 seconds.
    for (const at of [0, 1_000, 29_999, 30_000, 1_796_000_000_000, 1_796_000_029_999, 9_999_999_999_000]) {
      expect(deskCodeAt(secret, at)).toBe(deskCodeForStep(secret, Math.floor(at / 30_000)));
    }
    for (let step = 59_866_660; step < 59_866_700; step++) expect(pureCodeForStep(base64UrlToBytes(secret), step)).toBe(deskCodeForStep(secret, step));
    // The pure HMAC-SHA-256 against node's, including a key longer than the block.
    for (const key of [Buffer.alloc(0), randomBytes(20), randomBytes(64), randomBytes(100)]) {
      const msg = randomBytes(37);
      expect(Buffer.from(hmacSha256(new Uint8Array(key), new Uint8Array(msg))).toString("hex")).toBe(createHmac("sha256", key).update(msg).digest("hex"));
    }
    // Known answers, pinned, so a change to both sides at once is still caught.
    const zero = Buffer.alloc(32).toString("base64url");
    expect(deskCodeForStep(zero, 59_000_000)).toBe("0531");
    expect(deskCodeAt(zero, 59_000_000 * 30_000)).toBe("0531");
    expect(deskCodeForStep("AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8", 59_866_667)).toBe("1150");
  });

  it("verifies the current step and one either side, and nothing further", () => {
    const secret = randomBytes(32).toString("base64url");
    const now = 1_796_000_015_000;
    const step = Math.floor(now / 30_000);
    for (const d of [-1, 0, 1]) expect(verifyDeskCode(secret, deskCodeForStep(secret, step + d), now)).toBe(step + d);
    for (const d of [-3, -2, 2, 3]) {
      const code = deskCodeForStep(secret, step + d);
      // A far step can collide with a near one by chance (1 in 10 000): only assert when it does not.
      if (![-1, 0, 1].some((n) => deskCodeForStep(secret, step + n) === code)) expect(verifyDeskCode(secret, code, now)).toBeNull();
    }
  });

  it("the secret is the holder's own: kept across loads, never another attendee's, new for a replaced pass", async () => {
    const a = await withoutBand();
    const b = await withoutBand();
    const sa = await deskSecretOf(a.attendee);
    expect(await deskSecretOf(a.attendee)).toBe(sa);
    const sb = await deskSecretOf(b.attendee);
    expect(sb).not.toBe(sa);
    // An attendee asking for another event's (or anyone else's) pass gets nothing of it.
    const other = await h.call("GET", `/me/credential/codes?event_id=${randomUUID()}`, { token: a.attendee });
    expect(other.status).toBe(404);
    expect(JSON.stringify(other.body)).not.toContain(sb);
    // Desk and operator reads never carry it.
    const list = await h.call("GET", `/credentials?event_id=${h.seed.eventId}&limit=500`, { token: organiser });
    expect(JSON.stringify(list.body)).not.toContain(sa);
    const row = await h.call("GET", `/registrations/${a.registrationId}`, { token: organiser });
    expect(JSON.stringify(row.body)).not.toContain(sa);
    // A revoked pass: no codes and no secret.
    await h.call("POST", `/credentials/${b.credentialId}/revoke`, { token: organiser, body: { reason: "test revoke" } });
    const revoked = await h.call("GET", `/me/credential/codes?event_id=${h.seed.eventId}`, { token: b.attendee });
    expect(revoked.status).toBe(404);
    // Its code no longer confirms anyone at the desk.
    const r = await confirm(await clerkToken(), b.registrationId, { method: "code", code: deskCodeAt(sb, h.clock.now()) });
    expect(errCode(r.body)).toBe("CONFLICT");
  });

  it("a lost-band replacement issues a new pass, with a new secret", async () => {
    const a = await addAttendee(h, "ORDINARY");
    const attendee = await signIn((await h.app.ctx.repos.attendees.byId(a.id))!.email!);
    const before = await deskSecretOf(attendee);
    const band = (await h.app.ctx.repos.carriers.forCredential(a.credentialId)).find((c) => c.kind === "nfc")!;
    const stepped = await adminStepped();
    await confirm(stepped, a.registrationId, { method: "code", code: deskCodeAt(before, h.clock.now()) }); // D-42
    const ok = await h.call("POST", `/carriers/${band.id}/rebind`, { token: stepped, body: { identifier: await stockBand(), reason: "lost at the bar", disposition: "lost" } });
    expect(ok.status).toBe(200);
    expect(await deskSecretOf(attendee)).not.toBe(before);
  });
});

describe("D-42 · confirming at the desk", () => {
  it("a right code confirms (current step or one either side); audited with who and how, never the code", async () => {
    const a = await withoutBand();
    const secret = await deskSecretOf(a.attendee);
    const token = await clerkToken();
    for (const d of [-30_000, 0, 30_000]) {
      const r = await confirm(token, a.registrationId, { method: "code", code: deskCodeAt(secret, h.clock.now() + d) });
      expect(r.status, `offset ${d}`).toBe(200);
      expect(r.body.method).toBe("code");
      expect(Date.parse(r.body.valid_until) - Date.parse(r.body.confirmed_at)).toBe(10 * 60_000);
    }
    const entries = await auditOf(a.credentialId);
    expect(entries.filter((e) => e.action === "desk.identity_confirm")).toHaveLength(3);
    for (const e of entries) {
      expect(e.actor_id).toBe(clerk.id);
      expect(e.meta_jsonb).toMatchObject({ registration_id: a.registrationId, method: "code" });
      expect(JSON.stringify(e.meta_jsonb)).not.toContain(secret);
    }
    expect(await h.app.ctx.repos.audit.verify()).toBe(-1);
  });

  it("a wrong code says so; the fifth wrong code locks code entry for 15 minutes; photo ID still works", async () => {
    const a = await withoutBand();
    const secret = await deskSecretOf(a.attendee);
    const right = () => deskCodeAt(secret, h.clock.now());
    const wrong = () => {
      const near = [-1, 0, 1].map((d) => deskCodeAt(secret, h.clock.now() + d * 30_000));
      for (let n = 0; ; n++) {
        const c = String(n).padStart(4, "0");
        if (!near.includes(c)) return c;
      }
    };
    const token = await clerkToken();
    for (let i = 1; i <= 4; i++) {
      const r = await confirm(token, a.registrationId, { method: "code", code: wrong() });
      expect(errCode(r.body)).toBe("VALIDATION_FAILED");
      expect(JSON.stringify(r.body)).toContain(`${5 - i} ${5 - i === 1 ? "try" : "tries"} left`);
    }
    const fifth = await confirm(token, a.registrationId, { method: "code", code: wrong() });
    expect(errCode(fifth.body)).toBe("RATE_LIMITED");
    // Locked: even the right code is refused, and does not count as an attempt.
    expect(errCode((await confirm(token, a.registrationId, { method: "code", code: right() })).body)).toBe("RATE_LIMITED");
    const entries = await auditOf(a.credentialId);
    expect(entries.filter((e) => e.action === "desk.identity_code_failed")).toHaveLength(5);
    expect(entries.filter((e) => e.action === "desk.identity_code_locked")).toHaveLength(1);
    // The fallback works while locked.
    const id = await confirm(token, a.registrationId, { method: "id_checked" });
    expect(id.status).toBe(200);
    expect(id.body.method).toBe("id_checked");
    expect((await auditOf(a.credentialId)).find((e) => e.action === "desk.identity_confirm")!.meta_jsonb).toMatchObject({ method: "id_checked" });
    // Another pass is not affected by this one's lock.
    const b = await withoutBand();
    expect((await confirm(token, b.registrationId, { method: "code", code: deskCodeAt(await deskSecretOf(b.attendee), h.clock.now()) })).status).toBe(200);
    // 14 minutes on, still locked; after 15, code entry works again (on the clock that stamped the log).
    await ageDeskEntries(a.credentialId, 14 * 60_000);
    expect(errCode((await confirm(token, a.registrationId, { method: "code", code: right() })).body)).toBe("RATE_LIMITED");
    await ageDeskEntries(a.credentialId, 60_000 + 1_000);
    expect((await confirm(token, a.registrationId, { method: "code", code: right() })).status).toBe(200);
    expect(await h.app.ctx.repos.audit.verify()).toBe(-1);
  });

  it("a confirmation by code clears the count of wrong codes", async () => {
    const a = await withoutBand();
    const secret = await deskSecretOf(a.attendee);
    const token = await clerkToken();
    for (let i = 0; i < 4; i++) expect(errCode((await confirm(token, a.registrationId, { method: "code", code: wrongFor(secret) })).body)).toBe("VALIDATION_FAILED");
    expect((await confirm(token, a.registrationId, { method: "code", code: deskCodeAt(secret, h.clock.now()) })).status).toBe(200);
    // Four more wrong codes: a fresh count (5 tries left, then 4 …), so not locked.
    const r = await confirm(token, a.registrationId, { method: "code", code: wrongFor(secret) });
    expect(JSON.stringify(r.body)).toContain("4 tries left");
    for (let i = 0; i < 3; i++) await confirm(token, a.registrationId, { method: "code", code: wrongFor(secret) });
    expect((await confirm(token, a.registrationId, { method: "code", code: deskCodeAt(secret, h.clock.now()) })).status).toBe(200);
  });

  it("ten wrong codes in 24 hours lock code entry until a photo-ID confirmation, or until 24 hours pass", async () => {
    const a = await withoutBand();
    const secret = await deskSecretOf(a.attendee);
    const token = await clerkToken();
    const right = () => ({ method: "code", code: deskCodeAt(secret, h.clock.now()) });
    const wrongFive = async () => {
      for (let i = 0; i < 4; i++) expect(errCode((await confirm(token, a.registrationId, { method: "code", code: wrongFor(secret) })).body)).toBe("VALIDATION_FAILED");
      expect(errCode((await confirm(token, a.registrationId, { method: "code", code: wrongFor(secret) })).body)).toBe("RATE_LIMITED");
    };
    await wrongFive();
    await ageDeskEntries(a.credentialId, 16 * 60_000); // the 15-minute lock has passed
    await wrongFive();
    const dayLocked = await confirm(token, a.registrationId, right());
    expect(errCode(dayLocked.body)).toBe("RATE_LIMITED");
    expect(JSON.stringify(dayLocked.body)).toContain("today");
    expect((await auditOf(a.credentialId)).some((e) => e.action === "desk.identity_code_locked" && e.meta_jsonb.window === "day")).toBe(true);
    // Still locked well after 15 minutes …
    await ageDeskEntries(a.credentialId, 16 * 60_000);
    expect(errCode((await confirm(token, a.registrationId, right())).body)).toBe("RATE_LIMITED");
    // … until 24 hours have passed since the wrong codes.
    await ageDeskEntries(a.credentialId, 24 * 3_600_000);
    expect((await confirm(token, a.registrationId, right())).status).toBe(200);

    // Again ten wrong codes; a photo-ID confirmation lifts the day lock.
    const b = await withoutBand();
    const sb = await deskSecretOf(b.attendee);
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 5; i++) await confirm(token, b.registrationId, { method: "code", code: wrongFor(sb) });
      await ageDeskEntries(b.credentialId, 16 * 60_000);
    }
    expect(errCode((await confirm(token, b.registrationId, { method: "code", code: deskCodeAt(sb, h.clock.now()) })).body)).toBe("RATE_LIMITED");
    expect((await confirm(token, b.registrationId, { method: "id_checked" })).status).toBe(200);
    expect((await confirm(token, b.registrationId, { method: "code", code: deskCodeAt(sb, h.clock.now()) })).status).toBe(200);
    expect(await h.app.ctx.repos.audit.verify()).toBe(-1);
  });

  it("a pass whose phone never loaded it online has no code yet: told plainly, not counted", async () => {
    const a = await addAttendee(h, "ORDINARY");
    const token = await clerkToken();
    const r = await confirm(token, a.registrationId, { method: "code", code: "1234" });
    expect(errCode(r.body)).toBe("VALIDATION_FAILED");
    expect(JSON.stringify(r.body)).toContain("no desk code yet");
    expect((await auditOf(a.credentialId)).filter((e) => e.action === "desk.identity_code_failed")).toHaveLength(0);
  });

  it("desk roles only; an attendee, a supervisor or an out-of-scope gate cannot confirm or nudge", async () => {
    const a = await withoutBand();
    expect((await confirm(a.attendee, a.registrationId, { method: "id_checked" })).status).toBe(403);
    expect((await h.call("POST", `/registrations/${a.registrationId}/desk-request`, { token: a.attendee })).status).toBe(403);
    const interior = await h.gateToken(h.seed.checkpoints.auditorium);
    expect((await confirm(interior, a.registrationId, { method: "id_checked" })).status).toBe(404);
    expect((await h.call("POST", `/registrations/${a.registrationId}/desk-request`, { token: interior })).status).toBe(404);
    expect((await confirm(await clerkToken(), randomUUID(), { method: "id_checked" })).status).toBe(404);
    // Malformed codes never reach the check.
    for (const code of ["123", "12345", "abcd"]) expect(ConfirmIdentityRequest.safeParse({ method: "code", code }).success).toBe(false);
    expect(errCode((await confirm(await clerkToken(), a.registrationId, { method: "code", code: "12a4" })).body)).toBe("VALIDATION_FAILED");
    expect(await auditOf(a.credentialId)).toHaveLength(0);
  });
});

describe("D-42 · binding needs a recent confirmation", () => {
  it("refused without one, allowed within 10 minutes of one, refused again after", async () => {
    const token = await clerkToken();
    const a = await withoutBand();
    const secret = await deskSecretOf(a.attendee);
    const uid = await stockBand();
    const bind = async (t: string) => h.call("POST", "/carriers/bind", { token: t, body: { registration_id: a.registrationId, identifier: uid } });
    const refused = await bind(token);
    expect(refused.status).toBe(409);
    expect(errCode(refused.body)).toBe("IDENTITY_NOT_CONFIRMED");
    expect((await h.app.ctx.repos.carriers.forCredential(a.credentialId)).filter((c) => c.kind === "nfc" && c.state === "bound")).toHaveLength(0);

    // A confirmation of someone else does not count for this registration.
    const b = await withoutBand();
    await confirm(token, b.registrationId, { method: "id_checked" });
    expect(errCode((await bind(token)).body)).toBe("IDENTITY_NOT_CONFIRMED");

    // Confirmed by code just now (by another desk user): the bind goes through.
    await confirm((await h.login(h.seed.emails.organiser)).access_token, a.registrationId, { method: "code", code: deskCodeAt(secret, h.clock.now()) });
    const ok = await bind(await clerkToken());
    expect(ok.status).toBe(200);
    // The confirmation is not a check-in (check-in is the first admitted entry scan).
    expect((await h.app.ctx.repos.registrations.byId(a.registrationId))!.checked_in_at).toBeNull();
  });

  it("self-binding on the attendee's own phone (A5) is unchanged: no desk confirmation needed", async () => {
    const a = await withoutBand();
    const uid = await stockBand();
    const r = await h.call("POST", "/me/credential/bind", { token: a.attendee, body: { event_id: h.seed.eventId, binding: { via: "nfc", uid } } });
    expect(r.status).toBe(200);
  });
});

describe("D-42 · the desk opens an attendee: their phone is told", () => {
  it("emits desk.request for that attendee only (rate-limited per clerk and registration); audited", async () => {
    const a = await withoutBand();
    const heard: { event_id: string; attendee_id: string; expires_at: string }[] = [];
    const listen = (e: { event_id: string; attendee_id: string; expires_at: string }) => heard.push(e);
    h.app.ctx.credentials.events.on("desk", listen);
    try {
      const token = await clerkToken();
      const r = await h.call<{ requested: boolean; expires_at: string }>("POST", `/registrations/${a.registrationId}/desk-request`, { token });
      expect(r.status).toBe(200);
      expect(r.body.requested).toBe(true);
      // Opening the same person again at once does not nudge their phone a second time.
      expect((await h.call("POST", `/registrations/${a.registrationId}/desk-request`, { token })).status).toBe(200);
      expect(heard).toEqual([{ event_id: h.seed.eventId, attendee_id: a.id, expires_at: r.body.expires_at }]);
      // The frame the phone receives matches its contract.
      expect(MeEvent.safeParse({ id: "1", type: "desk.request", at: new Date().toISOString(), data: { event_id: h.seed.eventId, expires_at: r.body.expires_at } }).success).toBe(true);
      expect((await auditOf(a.credentialId)).map((e) => e.action)).toEqual(["desk.identity_request"]);
    } finally {
      h.app.ctx.credentials.events.off("desk", listen);
    }
  });
});

describe("D-42 · lost bands need the holder confirmed too", () => {
  it("a lost-band replacement (pass replaced) is refused without a confirmation and allowed with one", async () => {
    const a = await addAttendee(h, "ORDINARY");
    const band = (await h.app.ctx.repos.carriers.forCredential(a.credentialId)).find((c) => c.kind === "nfc")!;
    const stepped = await adminStepped();
    const uid = await stockBand();
    const replace = () => h.call<{ credential_id: string }>("POST", `/carriers/${band.id}/rebind`, { token: stepped, body: { identifier: uid, reason: "lost at the bar", disposition: "lost" } });
    const refused = await replace();
    expect(errCode(refused.body)).toBe("IDENTITY_NOT_CONFIRMED");
    expect((await h.app.ctx.repos.credentials.byId(a.credentialId))!.state).not.toBe("replaced");
    await confirm(stepped, a.registrationId, { method: "id_checked" });
    const ok = await replace();
    expect(ok.status).toBe(200);
    expect(ok.body.credential_id).not.toBe(a.credentialId); // a new pass
  });

  it("replacing a band its holder reported lost (pass kept) is refused without a confirmation and allowed with one", async () => {
    const a = await addAttendee(h, "ORDINARY");
    const attendee = await signIn((await h.app.ctx.repos.attendees.byId(a.id))!.email!);
    expect((await h.call("POST", "/me/credential/report-lost", { token: attendee, body: { event_id: h.seed.eventId } })).status).toBe(200);
    const band = (await h.app.ctx.repos.carriers.forCredential(a.credentialId)).find((c) => c.kind === "nfc")!;
    expect(band.state).toBe("lost");
    const stepped = await adminStepped();
    const uid = await stockBand();
    const replace = () => h.call<{ credential_id: string }>("POST", `/carriers/${band.id}/rebind`, { token: stepped, body: { identifier: uid, reason: "reported lost", disposition: "lost" } });
    expect(errCode((await replace()).body)).toBe("IDENTITY_NOT_CONFIRMED");
    await confirm(stepped, a.registrationId, { method: "id_checked" });
    const ok = await replace();
    expect(ok.status).toBe(200);
    expect(ok.body.credential_id).toBe(a.credentialId); // the pass is kept
  });

  it("a damaged band (the old band in hand) is swapped with no confirmation", async () => {
    const a = await addAttendee(h, "ORDINARY");
    const band = (await h.app.ctx.repos.carriers.forCredential(a.credentialId)).find((c) => c.kind === "nfc")!;
    const r = await h.call("POST", `/carriers/${band.id}/rebind`, { token: await adminStepped(), body: { identifier: await stockBand(), reason: "strap broke", disposition: "damaged" } });
    expect(r.status).toBe(200);
  });
});

describe("D-42 · the 10-minute window, on the clock that stamped the log", () => {
  it("a confirmation older than 10 minutes no longer allows a bind", async () => {
    const a = await withoutBand();
    const uid = await stockBand();
    const token = await clerkToken();
    await confirm(token, a.registrationId, { method: "id_checked" });
    await ageDeskEntries(a.credentialId, 9 * 60_000);
    // Still inside: a bind would go through (checked without binding, so the next step can refuse).
    await expect(deskConfirmFor(h.app.ctx).requireRecent(a.credentialId)).resolves.toBeUndefined();
    await ageDeskEntries(a.credentialId, 60_000 + 1_000);
    const r = await h.call("POST", "/carriers/bind", { token, body: { registration_id: a.registrationId, identifier: uid } });
    expect(errCode(r.body)).toBe("IDENTITY_NOT_CONFIRMED");
  });
});
