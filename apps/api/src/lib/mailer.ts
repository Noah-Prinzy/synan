/**
 * Outbound email boundary. Production uses an HTTPS API transport (port 443, required on cloud VMs
 * such as GCP Compute Engine where outbound SMTP ports 25/465/587 are blocked). Dev logs to the
 * console; tests capture messages in memory.
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  /** Tag for tests and provider analytics, e.g. `auth.link`. */
  tag: string;
  /**
   * Stable per outbox email (its id), the same on every attempt. A provider transport passes it as
   * the provider's idempotency key / Message-ID so a retry after a reclaimed claim is not delivered twice.
   */
  idempotencyKey?: string;
}

export interface Mailer {
  send(msg: MailMessage): Promise<void>;
}

export class ConsoleMailer implements Mailer {
  async send(msg: MailMessage) {
    // Dev transport only. Links in the body are single-use and short-lived.
    console.log(`\n[mail:${msg.tag}] to=${msg.to}\nsubject: ${msg.subject}\n${msg.text}\n`);
  }
}

export class MemoryMailer implements Mailer {
  readonly outbox: MailMessage[] = [];
  async send(msg: MailMessage) {
    this.outbox.push(msg);
  }
  last(tag?: string): MailMessage | undefined {
    return [...this.outbox].reverse().find((m) => !tag || m.tag === tag);
  }
}

export interface BrevoMailerOptions {
  apiKey: string;
  fromEmail: string;
  fromName: string;
  /** Defaults to https://api.brevo.com/v3/smtp/email. */
  endpoint?: string;
  /** Injectable for unit tests. */
  fetchImpl?: typeof fetch;
}

/**
 * Transactional email over Brevo's HTTP v3 API (port 443). Never logs credentials or recipient
 * addresses; non-2xx responses throw so the outbox job queue retries with backoff.
 */
export class BrevoMailer implements Mailer {
  private readonly endpoint: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: BrevoMailerOptions) {
    this.endpoint = opts.endpoint ?? "https://api.brevo.com/v3/smtp/email";
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  }

  async send(msg: MailMessage): Promise<void> {
    const headers: Record<string, string> = {};
    if (msg.idempotencyKey) {
      headers["X-Synan-Idempotency-Key"] = msg.idempotencyKey;
      headers["X-Mailin-custom"] = msg.idempotencyKey;
    }
    const res = await this.fetchImpl(this.endpoint, {
      method: "POST",
      headers: {
        "api-key": this.opts.apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { email: this.opts.fromEmail, name: this.opts.fromName },
        to: [{ email: msg.to }],
        subject: msg.subject,
        textContent: msg.text,
        tags: [msg.tag],
        ...(Object.keys(headers).length ? { headers } : {}),
      }),
    });
    if (!res.ok) {
      let code = "";
      try {
        const body = (await res.json()) as { code?: unknown };
        if (typeof body?.code === "string" && body.code.length <= 64) code = ` (${body.code})`;
      } catch {
        // ignore non-JSON error body
      }
      throw new Error(`brevo send failed: HTTP ${res.status}${code}`);
    }
  }
}

export interface WebhookMailerOptions {
  url: string;
  secret: string;
  fromName: string;
  /** Injectable for unit tests. */
  fetchImpl?: typeof fetch;
}

/**
 * Transactional email over a secret-authenticated HTTPS webhook (e.g. a Google Apps Script
 * Web App backed by MailApp.sendEmail, or a custom relay over port 443). Sends the shared secret
 * in both `x-synan-mail-secret` and the JSON payload (Google Apps Script `doPost` exposes only
 * the request body, not custom headers). Never logs secrets or recipient addresses.
 */
export class WebhookMailer implements Mailer {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: WebhookMailerOptions) {
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  }

  async send(msg: MailMessage): Promise<void> {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json",
      "x-synan-mail-secret": this.opts.secret,
    };
    if (msg.idempotencyKey) headers["x-synan-idempotency-key"] = msg.idempotencyKey;

    const res = await this.fetchImpl(this.opts.url, {
      method: "POST",
      redirect: "follow",
      headers,
      body: JSON.stringify({
        secret: this.opts.secret,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        fromName: this.opts.fromName,
        tag: msg.tag,
        ...(msg.idempotencyKey ? { idempotencyKey: msg.idempotencyKey } : {}),
      }),
    });

    const contentType = res.headers.get("content-type") ?? "";
    let body: { ok?: unknown; code?: unknown } | null = null;
    if (contentType.includes("json")) {
      try {
        body = (await res.json()) as { ok?: unknown; code?: unknown };
      } catch {
        body = null;
      }
    }

    const safeCode =
      typeof body?.code === "string" && /^[a-zA-Z0-9._-]{1,64}$/.test(body.code) ? ` (${body.code})` : "";

    if (!res.ok) {
      throw new Error(`webhook mail failed: HTTP ${res.status}${safeCode}`);
    }
    if (body && body.ok === false) {
      throw new Error(`webhook mail rejected${safeCode}`);
    }
  }
}
