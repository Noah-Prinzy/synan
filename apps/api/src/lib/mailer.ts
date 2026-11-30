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
