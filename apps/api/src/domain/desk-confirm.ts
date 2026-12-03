/**
 * Desk confirmation (D-42, 01 §5.3, 03 §3): before the wristband desk binds a band, the clerk
 * confirms that the person in front of them holds the pass. A scanned QR or a forwarded copy only
 * names the registration; the desk code proves the live phone is there.
 *
 * - The code: four digits from the pass's desk secret and the 30-second step (lib/crypto.ts,
 *   `@synan/contracts/desk-code` on the phones). The current step and one either side are accepted.
 * - Wrong codes are counted per credential: the fifth within 15 minutes locks code entry for that
 *   pass for 15 minutes; a confirmation by code clears that count. The tenth within 24 hours with no
 *   confirmation since locks it until a confirmation (by photo ID) or until 24 hours have passed.
 *   Only the photo-ID fallback works while it is locked.
 * - Windows are read from the audit log on the clock that stamped the entries: the database's on
 *   PostgreSQL (the audit trigger sets `at`), so a skew between the API and the database cannot
 *   stretch or shrink them.
 * - The fallback: the clerk says they checked a photo ID against the registered name. Nothing
 *   about the ID is kept.
 * - Every request, attempt, lock and confirmation is an entry in the hash-chained audit log
 *   (target `credential:<id>`, with the registration id and method; never the code or the secret).
 *   The log is also where the counts and the 10-minute confirmation window are read from, so they
 *   hold across restarts and API instances.
 * - A desk bind (POST /carriers/bind) and a lost-band replacement (POST /carriers/:id/rebind,
 *   `lost`) need a confirmation of the pass in the last 10 minutes. A damaged-band swap does not:
 *   the old band is in the clerk's hand. Self-binding on the attendee's own phone (A5) is unchanged. A confirmation is not a
 *   check-in: check-in stays the first admitted entry scan (scan-service markCheckedIn).
 */
import { ContractError } from "@synan/contracts/errors";
import type { IdentityConfirmation } from "@synan/contracts/rest";
import type { AppContext } from "../app.js";
import { KeyedMutex } from "../lib/mutex.js";
import { verifyDeskCode } from "../lib/crypto.js";
import type { CredentialRow, RegistrationRow } from "../repo/types.js";
import type { AuthContext } from "./principal.js";
import { mayWorkDeskFor } from "./scope.js";

export const DESK_ACTION = {
  request: "desk.identity_request",
  confirmed: "desk.identity_confirm",
  failed: "desk.identity_code_failed",
  locked: "desk.identity_code_locked",
} as const;

/** A confirmation lets the desk bind a band for this long. */
export const CONFIRM_TTL_MS = 10 * 60_000;
/** Wrong codes allowed per pass before code entry locks. */
export const MAX_CODE_FAILURES = 5;
/** How long code entry stays locked, and the window wrong codes are counted in. */
export const CODE_LOCK_MS = 15 * 60_000;
/** Wrong codes per pass in 24 hours, with no confirmation since, before code entry locks for the day. */
export const MAX_DAILY_FAILURES = 10;
export const DAY_WINDOW_MS = 24 * 3_600_000;
const LOCK_MESSAGE = {
  short: "Too many wrong codes for this pass. Code entry is locked for 15 minutes: check their photo ID instead.",
  day: "Too many wrong codes for this pass today. Code entry is locked: check their photo ID instead.",
} as const;
/** How long the phone keeps the desk code at the front after a request. */
export const DESK_REQUEST_TTL_MS = 2 * 60_000;

const invalidCode = (message: string) => new ContractError("VALIDATION_FAILED", message, [{ path: "body.code", message }]);

export class DeskConfirm {
  /** One attempt at a time per pass, so the count of wrong codes cannot be raced past five. */
  private readonly lock = new KeyedMutex();

  constructor(private readonly app: AppContext) {}

  private now() {
    return new Date(this.app.clock.now());
  }

  /** The registration and its live pass, as the desk may see it (anything out of scope reads as not found). */
  async deskPass(ctx: AuthContext, registrationId: string): Promise<{ reg: RegistrationRow; cred: CredentialRow; eventId: string }> {
    const reg = await this.app.repos.registrations.byId(registrationId);
    const e = reg ? await this.app.repos.events.byId(reg.event_id) : null;
    if (!reg || !e || !e.venue_id || !(await mayWorkDeskFor(this.app, ctx, e))) throw new ContractError("NOT_FOUND");
    if (reg.state !== "confirmed") throw new ContractError("CONFLICT", "The registration is not confirmed.");
    const cred = await this.app.repos.credentials.forRegistration(reg.id);
    if (!cred) throw new ContractError("NO_CREDENTIAL");
    if (cred.state === "revoked" || cred.state === "replaced") throw new ContractError("CONFLICT", "This pass is revoked.");
    return { reg, cred, eventId: e.id };
  }

  /** The desk opened this attendee: their open pass brings the desk code forward (D-42). */
  async request(ctx: AuthContext, registrationId: string): Promise<{ requested: true; expires_at: string }> {
    const { reg, cred, eventId } = await this.deskPass(ctx, registrationId);
    // A clerk re-opening the same person is answered without a second nudge; a runaway client is stopped.
    const limiter = this.app.rateLimiter;
    if (limiter.hit(`desk-request:${ctx.sub}`, 60, 60_000) !== null) throw new ContractError("RATE_LIMITED");
    const expiresAt = new Date(this.app.clock.now() + DESK_REQUEST_TTL_MS);
    if (limiter.hit(`desk-request:${ctx.sub}:${reg.id}`, 1, 10_000) === null) {
      await this.app.audit.append({ actorId: ctx.sub, action: DESK_ACTION.request, target: `credential:${cred.id}`, meta: { registration_id: reg.id } });
      this.app.credentials.events.emit("desk", { event_id: eventId, attendee_id: reg.attendee_id, expires_at: expiresAt.toISOString() });
    }
    return { requested: true, expires_at: expiresAt.toISOString() };
  }

  /** An audit window measured on the clock that stamped the entries (the database's, on PostgreSQL). */
  private within(ms: number) {
    return { ms, now: this.now() };
  }

  /**
   * Whether code entry for this pass is locked, and by which cap: `short` after five wrong codes in
   * 15 minutes (for 15 minutes), `day` after ten wrong codes in 24 hours with no confirmation since
   * (until one, by photo ID, or until 24 hours have passed).
   */
  async codeLock(credentialId: string): Promise<"short" | "day" | null> {
    const targets = [`credential:${credentialId}`];
    const day = await this.app.repos.audit.find({
      actions: [DESK_ACTION.failed, DESK_ACTION.confirmed],
      targets,
      within: this.within(DAY_WINDOW_MS),
      limit: MAX_DAILY_FAILURES + 1,
    });
    // Newest first: wrong codes back to the last confirmation (either way).
    let wrongToday = 0;
    for (const r of day) {
      if (r.action === DESK_ACTION.confirmed) break;
      wrongToday++;
    }
    if (wrongToday >= MAX_DAILY_FAILURES) return "day";
    const locks = await this.app.repos.audit.find({ actions: [DESK_ACTION.locked], targets, within: this.within(CODE_LOCK_MS), limit: 5 });
    return locks.some((l) => l.meta_jsonb.window !== "day") ? "short" : null;
  }

  /** Wrong codes counted for the short cap: those in the last 15 minutes after the latest lock or code confirmation. */
  private async failures(credentialId: string): Promise<number> {
    const rows = await this.app.repos.audit.find({
      actions: [DESK_ACTION.failed, DESK_ACTION.locked, DESK_ACTION.confirmed],
      targets: [`credential:${credentialId}`],
      within: this.within(CODE_LOCK_MS),
      limit: 50,
    });
    let n = 0;
    // Newest first: count back to the last lock or the last confirmation by code.
    for (const r of rows) {
      if (r.action === DESK_ACTION.locked) break;
      if (r.action === DESK_ACTION.confirmed && r.meta_jsonb.method === "code") break;
      if (r.action === DESK_ACTION.failed) n++;
    }
    return n;
  }

  async confirm(ctx: AuthContext, registrationId: string, body: { method: "code"; code: string } | { method: "id_checked" }): Promise<IdentityConfirmation> {
    const { reg, cred } = await this.deskPass(ctx, registrationId);
    return this.lock.run(cred.id, async () => {
      const target = `credential:${cred.id}`;
      if (body.method === "code") {
        const locked = await this.codeLock(cred.id);
        if (locked) throw new ContractError("RATE_LIMITED", LOCK_MESSAGE[locked]);
        const secret = await this.app.repos.credentials.deskSecret(cred.id);
        // No secret yet: their phone has never opened the pass online, so it shows no code. Not an attempt.
        if (!secret) throw invalidCode("Their pass has no desk code yet: it shows once their phone opens the pass online. Check their photo ID instead.");
        if (verifyDeskCode(secret, body.code, this.app.clock.now()) === null) {
          await this.app.audit.append({ actorId: ctx.sub, action: DESK_ACTION.failed, target, meta: { registration_id: reg.id } });
          if ((await this.codeLock(cred.id)) === "day") {
            await this.app.audit.append({ actorId: ctx.sub, action: DESK_ACTION.locked, target, meta: { registration_id: reg.id, window: "day", failures: MAX_DAILY_FAILURES } });
            throw new ContractError("RATE_LIMITED", LOCK_MESSAGE.day);
          }
          const failed = await this.failures(cred.id);
          if (failed >= MAX_CODE_FAILURES) {
            await this.app.audit.append({ actorId: ctx.sub, action: DESK_ACTION.locked, target, meta: { registration_id: reg.id, window: "15m", failures: failed } });
            throw new ContractError("RATE_LIMITED", LOCK_MESSAGE.short);
          }
          const left = MAX_CODE_FAILURES - failed;
          throw invalidCode(`That code is not right. Ask them to read the code on their pass again (${left} ${left === 1 ? "try" : "tries"} left).`);
        }
      }
      const at = this.now();
      await this.app.audit.append({ actorId: ctx.sub, action: DESK_ACTION.confirmed, target, meta: { registration_id: reg.id, method: body.method } });
      return {
        registration_id: reg.id,
        method: body.method,
        confirmed_at: at.toISOString(),
        valid_until: new Date(at.getTime() + CONFIRM_TTL_MS).toISOString(),
      };
    });
  }

  /** A desk bind's precondition: this pass was confirmed at a desk in the last 10 minutes. */
  async requireRecent(credentialId: string): Promise<void> {
    const [hit] = await this.app.repos.audit.find({ actions: [DESK_ACTION.confirmed], targets: [`credential:${credentialId}`], within: this.within(CONFIRM_TTL_MS), limit: 1 });
    if (!hit) throw new ContractError("IDENTITY_NOT_CONFIRMED");
  }
}

const instances = new WeakMap<AppContext, DeskConfirm>();
/** The one DeskConfirm of an app (its per-pass lock must be shared by every route). */
export function deskConfirmFor(app: AppContext): DeskConfirm {
  let d = instances.get(app);
  if (!d) instances.set(app, (d = new DeskConfirm(app)));
  return d;
}
