/**
 * Milestone 1.5 regression suite (runs on memory, PGlite, and real PostgreSQL 17):
 *   - Fault 22: Operator MFA single-use recovery codes (issue at enrolment, verify, replay guard, regenerate)
 *   - Fault 1:  Per-registration custom answers isolated across events (encrypted at rest, scrubbed on erasure)
 *   - Fault 4:  VIP approval queue (pending_approval with no pass -> MFA-guarded approve/reject)
 */
import { describe, expect, it } from "vitest";
import type { Registration, RegistrationRow, TokenPair } from "@synan/contracts/rest";
import { totp } from "../src/lib/crypto.js";
import { startHarness } from "./helpers.js";

const errCode = (body: unknown) => (body as { error?: { code?: string } })?.error?.code;

describe("milestone 1.5 — MFA recovery codes, per-registration answers, and VIP approval queue", () => {
  it("mints 8 single-use MFA recovery codes on enrolment, allows step-up once per code, and rotates on regenerate", async () => {
    const h = await startHarness();
    try {
      const login = await h.login(h.seed.emails.organiser);
      const enrol = await h.call<{ secret: string }>("POST", "/auth/mfa/enrol", { token: login.access_token });
      expect(enrol.status).toBe(201);

      const code = totp(enrol.body.secret, h.clock.now());
      const confirmed = await h.call<TokenPair & { recovery_codes?: string[] }>("POST", "/auth/mfa/enrol/confirm", {
        token: login.access_token,
        body: { code },
      });
      expect(confirmed.status).toBe(200);
      expect(confirmed.body.recovery_codes).toHaveLength(8);
      for (const rc of confirmed.body.recovery_codes!) {
        expect(rc).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      }

      const status8 = await h.call<{ remaining: number }>("GET", "/auth/mfa/recovery-codes", { token: confirmed.body.access_token });
      expect(status8.status).toBe(200);
      expect(status8.body.remaining).toBe(8);

      // Fresh login without MFA step-up: step up using the first recovery code (case/dash insensitive).
      const fresh = await h.login(h.seed.emails.organiser);
      const firstCode = confirmed.body.recovery_codes![0]!;
      const stepped = await h.call<TokenPair>("POST", "/auth/mfa/verify", {
        token: fresh.access_token,
        body: { recovery_code: firstCode.replace(/-/g, "").toLowerCase() },
      });
      expect(stepped.status).toBe(200);
      expect(stepped.body.principal.mfa).toBe(true);

      // Remaining count dropped to 7.
      const status7 = await h.call<{ remaining: number }>("GET", "/auth/mfa/recovery-codes", { token: stepped.body.access_token });
      expect(status7.body.remaining).toBe(7);

      // Replaying the spent recovery code is refused.
      const again = await h.login(h.seed.emails.organiser);
      const replay = await h.call("POST", "/auth/mfa/verify", {
        token: again.access_token,
        body: { recovery_code: firstCode },
      });
      expect(replay.status).toBe(401);
      expect(errCode(replay.body)).toBe("INVALID_MFA_CODE");

      // Regenerating requires fresh MFA and replaces all earlier codes.
      const noMfa = await h.call("POST", "/auth/mfa/recovery-codes/regenerate", { token: again.access_token });
      expect(noMfa.status).toBe(403);
      expect(errCode(noMfa.body)).toBe("MFA_REQUIRED");

      const regen = await h.call<{ recovery_codes: string[]; remaining: number }>("POST", "/auth/mfa/recovery-codes/regenerate", {
        token: stepped.body.access_token,
      });
      expect(regen.status).toBe(200);
      expect(regen.body.recovery_codes).toHaveLength(8);
      expect(regen.body.remaining).toBe(8);

      // An unused code from the old set no longer works; a code from the new set does.
      const oldUnused = await h.call("POST", "/auth/mfa/verify", {
        token: again.access_token,
        body: { recovery_code: confirmed.body.recovery_codes![1]! },
      });
      expect(oldUnused.status).toBe(401);
      expect(errCode(oldUnused.body)).toBe("INVALID_MFA_CODE");

      const newOk = await h.call<TokenPair>("POST", "/auth/mfa/verify", {
        token: again.access_token,
        body: { recovery_code: regen.body.recovery_codes[0]! },
      });
      expect(newOk.status).toBe(200);
      expect(newOk.body.principal.mfa).toBe(true);
    } finally {
      await h.close();
    }
  });

  it("isolates per-registration custom answers across events and scrubs them on attendee erasure", async () => {
    const h = await startHarness();
    try {
      const email = "two-events@example.test";
      // Register on event 1 (live) via email-link flow with dietary=vegan.
      const r1 = await h.call("POST", "/users/register", {
        body: {
          email,
          full_name: "Ada Multi",
          event_slug: h.seed.eventSlug,
          profile: { dietary: "vegan", company: "Alpha" },
          zone_presence_consent: true,
        },
      });
      expect(r1.status).toBe(202);
      const linkMsg = h.mailer.last("auth.link");
      const token = linkMsg!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
      const verified = await h.call<TokenPair>("POST", "/auth/verify", { body: { token } });
      expect(verified.status).toBe(200);

      // Register the SAME attendee on event 2 (published) with dietary=halal (same key, different answer!).
      const r2 = await h.call<Registration>("POST", "/registrations", {
        token: verified.body.access_token,
        body: {
          event_id: h.seed.publishedEventId,
          profile: { dietary: "halal", shirt: "M" },
          zone_presence_consent: true,
        },
      });
      expect(r2.status).toBe(201);

      // Operator reads registrations for both events: each event sees its OWN answers intact.
      const admin = (await h.login(h.seed.emails.admin)).access_token;
      const list1 = await h.call<{ items: RegistrationRow[] }>("GET", `/events/${h.seed.eventId}/registrations?q=two-events@example.test`, { token: admin });
      const list2 = await h.call<{ items: RegistrationRow[] }>("GET", `/events/${h.seed.publishedEventId}/registrations?q=two-events@example.test`, { token: admin });
      expect(list1.body.items).toHaveLength(1);
      expect(list2.body.items).toHaveLength(1);
      expect(list1.body.items[0]!.answers).toEqual({ dietary: "vegan", company: "Alpha" });
      expect(list2.body.items[0]!.answers).toEqual({ dietary: "halal", shirt: "M" });

      // Erasure scrubs both attendee identity and per-registration answers.
      const reqErase = await h.call<{ request_id: string }>("POST", "/me/data-erasure", {
        token: verified.body.access_token,
        body: { confirm: true },
      });
      expect(reqErase.status).toBe(202);
      const adminStep = await h.call<TokenPair>("POST", "/auth/mfa/verify", {
        token: admin,
        body: { code: totp(h.seed.adminMfaSecret, h.clock.now()) },
      });
      const processed = await h.call("POST", `/data-requests/${reqErase.body.request_id}/process`, {
        token: adminStep.body.access_token,
        body: {},
      });
      expect(processed.status).toBe(200);

      const after1 = await h.call<RegistrationRow>("GET", `/registrations/${list1.body.items[0]!.id}`, { token: admin });
      const after2 = await h.call<RegistrationRow>("GET", `/registrations/${list2.body.items[0]!.id}`, { token: admin });
      expect(after1.body.answers).toBeUndefined();
      expect(after2.body.answers).toBeUndefined();
    } finally {
      await h.close();
    }
  });

  it("queues self-service VIP requests as pending_approval with no pass until an operator approves or rejects them", async () => {
    const h = await startHarness();
    try {
      // Guest A requests VIP via public /users/register + email verification link.
      await h.call("POST", "/users/register", {
        body: {
          email: "vip-approve@example.test",
          full_name: "Vivian Approved",
          event_slug: h.seed.eventSlug,
          profile: { role: "Keynote Guest" },
          zone_presence_consent: true,
          request_vip: true,
        },
      });
      const tokenA = h.mailer.last("auth.link")!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
      const authA = await h.call<TokenPair>("POST", "/auth/verify", { body: { token: tokenA } });
      expect(authA.status).toBe(200);

      // Guest B requests VIP via signed-in POST /registrations on publishedEventId.
      const regB = await h.call<Registration>("POST", "/registrations", {
        token: authA.body.access_token,
        body: {
          event_id: h.seed.publishedEventId,
          profile: { note: "Requesting lounge access" },
          zone_presence_consent: true,
          request_vip: true,
        },
      });
      expect(regB.status).toBe(201);
      expect(regB.body.tier).toBe("VIP");
      expect(regB.body.state).toBe("pending_approval");

      // Admin sees Guest A in pending_approval with NO credential issued yet.
      const adminPlain = (await h.login(h.seed.emails.admin)).access_token;
      const pendingList = await h.call<{ items: RegistrationRow[] }>(
        "GET",
        `/events/${h.seed.eventId}/registrations?state=pending_approval`,
        { token: adminPlain },
      );
      expect(pendingList.body.items).toHaveLength(1);
      const regA = pendingList.body.items[0]!;
      expect(regA.tier).toBe("VIP");
      expect(regA.state).toBe("pending_approval");
      expect(regA.credential_id).toBeNull();
      expect(regA.answers).toEqual({ role: "Keynote Guest" });

      // Deciding requires fresh MFA.
      const unstepped = await h.call("POST", `/registrations/${regA.id}/decision`, {
        token: adminPlain,
        body: { decision: "approve" },
      });
      expect(unstepped.status).toBe(403);
      expect(errCode(unstepped.body)).toBe("MFA_REQUIRED");

      const adminMfa = (
        await h.call<TokenPair>("POST", "/auth/mfa/verify", {
          token: adminPlain,
          body: { code: totp(h.seed.adminMfaSecret, h.clock.now()) },
        })
      ).body.access_token;

      // Approve Guest A -> confirmed + credential issued + pass emailed; second decision fails CONFLICT.
      const passBefore = h.mailer.outbox.filter((m) => m.tag === "pass.email_qr").length;
      const approved = await h.call<Registration>("POST", `/registrations/${regA.id}/decision`, {
        token: adminMfa,
        body: { decision: "approve", reason: "Confirmed keynote guest" },
      });
      expect(approved.status).toBe(200);
      expect(approved.body.state).toBe("confirmed");
      expect(approved.body.tier).toBe("VIP");

      const rowAfterApprove = await h.call<RegistrationRow>("GET", `/registrations/${regA.id}`, { token: adminMfa });
      expect(rowAfterApprove.body.credential_id).toBeTruthy();
      expect(rowAfterApprove.body.credential_state).toBe("issued");
      expect(h.mailer.outbox.filter((m) => m.tag === "pass.email_qr").length).toBe(passBefore + 1);

      const doubleApprove = await h.call("POST", `/registrations/${regA.id}/decision`, {
        token: adminMfa,
        body: { decision: "approve" },
      });
      expect(doubleApprove.status).toBe(409);

      // Decline Guest B -> cancelled, no credential issued.
      const declined = await h.call<Registration>("POST", `/registrations/${regB.body.id}/decision`, {
        token: adminMfa,
        body: { decision: "reject", reason: "VIP allocation full" },
      });
      expect(declined.status).toBe(200);
      expect(declined.body.state).toBe("cancelled");
      const rowAfterDecline = await h.call<RegistrationRow>("GET", `/registrations/${regB.body.id}`, { token: adminMfa });
      expect(rowAfterDecline.body.credential_id).toBeNull();
    } finally {
      await h.close();
    }
  });
});
