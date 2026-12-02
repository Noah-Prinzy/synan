/**
 * Production deployment readiness: Brevo HTTPS mail transport, /healthz & /readyz probes,
 * and idempotent first-admin bootstrapping.
 */
import { describe, expect, it } from "vitest";
import type { TokenPair } from "@synan/contracts/rest";
import { loadConfig } from "../src/config.js";
import { BrevoMailer, WebhookMailer } from "../src/lib/mailer.js";
import { bootstrapAdmin } from "../src/tasks/bootstrap-admin.js";
import { startHarness } from "./helpers.js";

describe("deployment readiness", () => {
  it("BrevoMailer sends transactional payloads over HTTPS with idempotency header and scrubs errors", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const okFetch = (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify({ messageId: "<msg-1>" }), { status: 201, headers: { "content-type": "application/json" } });
    }) as typeof fetch;

    const mailer = new BrevoMailer({
      apiKey: "test-brevo-key",
      fromEmail: "noreply@example.test",
      fromName: "Synan Ops",
      fetchImpl: okFetch,
    });
    await mailer.send({
      to: "guest@example.test",
      subject: "Your pass",
      text: "Hello",
      tag: "auth.link",
      idempotencyKey: "outbox-123",
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.brevo.com/v3/smtp/email");
    expect((calls[0]!.init.headers as Record<string, string>)["api-key"]).toBe("test-brevo-key");
    const body = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      sender: { email: "noreply@example.test", name: "Synan Ops" },
      to: [{ email: "guest@example.test" }],
      subject: "Your pass",
      textContent: "Hello",
      tags: ["auth.link"],
      headers: { "X-Synan-Idempotency-Key": "outbox-123", "X-Mailin-custom": "outbox-123" },
    });

    const failMailer = new BrevoMailer({
      apiKey: "test-brevo-key",
      fromEmail: "noreply@example.test",
      fromName: "Synan Ops",
      fetchImpl: (async () =>
        new Response(JSON.stringify({ code: "unauthorized", message: "bad key for guest@example.test" }), { status: 401 })) as typeof fetch,
    });
    await expect(
      failMailer.send({ to: "guest@example.test", subject: "x", text: "y", tag: "auth.link" }),
    ).rejects.toThrow("brevo send failed: HTTP 401 (unauthorized)");
  });

  it("validates MAIL_TRANSPORT=brevo settings in loadConfig", () => {
    const base = {
      NODE_ENV: "production",
      ACCESS_TOKEN_PRIVATE_JWK: "{}",
      REPO: "postgres",
      DATABASE_URL: "postgres://api@db/app",
      DATABASE_VAULT_URL: "postgres://vault@db/app",
      DATABASE_SCAN_URL: "postgres://scan@db/app",
      DB_DATA_KEYS: "k1:AAAA",
      DB_BLIND_INDEX_KEYS: "bi1:AAAA",
      ADMIN_APP_URL: "https://app.example.test/admin",
      SCANNER_APP_URL: "https://app.example.test/scan",
      ATTENDEE_APP_ORIGIN: "https://app.example.test",
      API_PUBLIC_ORIGIN: "https://api.example.test",
      ALLOWED_ORIGINS: "https://app.example.test",
      MAIL_TRANSPORT: "brevo",
    };
    expect(() => loadConfig(base, [])).toThrow(/BREVO_API_KEY is required/);
    expect(() => loadConfig({ ...base, BREVO_API_KEY: "test-key" }, [])).toThrow(/MAIL_FROM_EMAIL must be a valid email/);
    const ok = loadConfig({ ...base, BREVO_API_KEY: "test-key", MAIL_FROM_EMAIL: "ops@example.test", MAIL_FROM_NAME: "Synan" }, []);
    expect(ok).toMatchObject({ mailTransport: "brevo", mailFromEmail: "ops@example.test", mailFromName: "Synan" });
  });

  it("WebhookMailer sends JSON over HTTPS and scrubs HTTP or payload rejections", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const okFetch = (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;

    const testSecret = "a".repeat(24);
    const mailer = new WebhookMailer({
      url: "https://script.google.com/macros/s/test-deploy/exec",
      secret: testSecret,
      fromName: "Synan",
      fetchImpl: okFetch,
    });
    await mailer.send({
      to: "guest@example.test",
      subject: "Sign in",
      text: "Hello",
      tag: "auth.link",
      idempotencyKey: "outbox-456",
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://script.google.com/macros/s/test-deploy/exec");
    expect((calls[0]!.init.headers as Record<string, string>)["x-synan-mail-secret"]).toBe(testSecret);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      secret: testSecret,
      to: "guest@example.test",
      subject: "Sign in",
      text: "Hello",
      fromName: "Synan",
      tag: "auth.link",
      idempotencyKey: "outbox-456",
    });

    // Apps Script returns HTTP 200 with { ok: false, code } when rejecting a bad secret.
    const rejected = new WebhookMailer({
      url: "https://script.google.com/macros/s/test-deploy/exec",
      secret: testSecret,
      fromName: "Synan",
      fetchImpl: (async () =>
        new Response(JSON.stringify({ ok: false, code: "unauthorized", detail: "guest@example.test" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })) as typeof fetch,
    });
    await expect(
      rejected.send({ to: "guest@example.test", subject: "x", text: "y", tag: "auth.link" }),
    ).rejects.toThrow("webhook mail rejected (unauthorized)");
  });

  it("validates MAIL_TRANSPORT=webhook settings in loadConfig", () => {
    const base = {
      NODE_ENV: "production",
      ACCESS_TOKEN_PRIVATE_JWK: "{}",
      REPO: "postgres",
      DATABASE_URL: "postgres://api@db/app",
      DATABASE_VAULT_URL: "postgres://vault@db/app",
      DATABASE_SCAN_URL: "postgres://scan@db/app",
      DB_DATA_KEYS: "k1:AAAA",
      DB_BLIND_INDEX_KEYS: "bi1:AAAA",
      ADMIN_APP_URL: "https://app.example.test/admin",
      SCANNER_APP_URL: "https://app.example.test/scan",
      ATTENDEE_APP_ORIGIN: "https://app.example.test",
      API_PUBLIC_ORIGIN: "https://api.example.test",
      ALLOWED_ORIGINS: "https://app.example.test",
      MAIL_TRANSPORT: "webhook",
    };
    const testSecret = "a".repeat(20);
    expect(() => loadConfig(base, [])).toThrow(/MAIL_WEBHOOK_URL is required/);
    expect(() => loadConfig({ ...base, MAIL_WEBHOOK_URL: "https://script.google.com/macros/s/x/exec", MAIL_WEBHOOK_SECRET: "short" }, [])).toThrow(
      /MAIL_WEBHOOK_SECRET/,
    );
    expect(() =>
      loadConfig({ ...base, MAIL_WEBHOOK_URL: "http://relay.example.test/send", MAIL_WEBHOOK_SECRET: testSecret }, []),
    ).toThrow(/https:\/\//);
    const ok = loadConfig(
      { ...base, MAIL_WEBHOOK_URL: "https://script.google.com/macros/s/x/exec", MAIL_WEBHOOK_SECRET: testSecret },
      [],
    );
    expect(ok).toMatchObject({
      mailTransport: "webhook",
      mailWebhookUrl: "https://script.google.com/macros/s/x/exec",
      mailFromName: "Synan",
    });
  });

  it("exposes /healthz and /readyz (returning 503 when the database ping fails)", async () => {
    const h = await startHarness({ seed: false });
    try {
      const live = await fetch(`${h.base}/healthz`);
      expect(live.status).toBe(200);
      expect(live.headers.get("x-content-type-options")).toBe("nosniff");
      expect(await live.json()).toMatchObject({ ok: true });

      const ready = await fetch(`${h.base}/readyz`);
      expect(ready.status).toBe(200);
      expect(await ready.json()).toMatchObject({ ok: true, repo: h.app.ctx.repos.kind });

      // Simulate a failing database connection on readiness probe.
      const origPing = h.app.ctx.repos.ping;
      h.app.ctx.repos.ping = async () => {
        throw new Error("connection refused");
      };
      try {
        const down = await fetch(`${h.base}/readyz`);
        expect(down.status).toBe(503);
        expect(await down.json()).toMatchObject({ ok: false, error: "database unavailable" });
      } finally {
        h.app.ctx.repos.ping = origPing;
      }
    } finally {
      await h.close();
    }
  });

  it("bootstrapAdmin creates a usable admin once and is idempotent on re-run", async () => {
    const h = await startHarness({ seed: false });
    try {
      const first = await bootstrapAdmin(h.app.ctx.repos, {
        email: "founder@example.test",
        password: "strong-bootstrap-password",
        displayName: "Founder Admin",
        scryptLogN: 12,
      });
      expect(first.status).toBe("created");

      const second = await bootstrapAdmin(h.app.ctx.repos, {
        email: "FOUNDER@example.test",
        password: "different-password-ignored",
        scryptLogN: 12,
      });
      expect(second).toEqual({ status: "already_exists", userId: first.userId });

      // Original password still works and logs in as admin.
      const login = await h.call<TokenPair>("POST", "/auth/login", {
        body: { email: "founder@example.test", password: "strong-bootstrap-password" },
      });
      expect(login.status).toBe(200);
      expect(login.body.access_token).toBeTruthy();
    } finally {
      await h.close();
    }
  });

  it("event readiness marks outbound email connected when Brevo or webhook transport is configured", async () => {
    const h = await startHarness();
    try {
      const token = (await h.login(h.seed.emails.organiser)).access_token;
      const before = await h.call<{ items: { key: string; met: boolean; detail: string }[] }>("GET", `/events/${h.seed.eventId}/readiness`, { token });
      expect(before.status).toBe(200);
      expect(before.body.items.find((i) => i.key === "email")).toMatchObject({ met: false });

      const prevTransport = h.app.ctx.config.mailTransport;
      const prevFrom = h.app.ctx.config.mailFromEmail;
      try {
        h.app.ctx.config.mailTransport = "webhook";
        h.app.ctx.config.mailFromEmail = "ops@synan.example";
        const after = await h.call<{ items: { key: string; met: boolean; detail: string }[] }>("GET", `/events/${h.seed.eventId}/readiness`, { token });
        expect(after.status).toBe(200);
        expect(after.body.items.find((i) => i.key === "email")).toMatchObject({
          met: true,
          detail: "Outbound email connected via HTTPS relay (ops@synan.example).",
        });
      } finally {
        h.app.ctx.config.mailTransport = prevTransport;
        h.app.ctx.config.mailFromEmail = prevFrom;
      }
    } finally {
      await h.close();
    }
  });
});
