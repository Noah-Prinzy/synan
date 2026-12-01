/**
 * Typed REST client for Synan Attendee Mobile.
 * Uses @synan/contracts/rest schemas for response validation, serializes refresh-token rotation
 * via a single-flight lock, and persists tokens in SecureSessionStore.
 */
import {
  authEndpoints,
  eventEndpoints,
  meEndpoints,
  occupancyEndpoints,
  registrationEndpoints,
  type EventDetail,
  type EventSummary,
  type Me,
  type MyCredential,
  type MyRegistrationItem,
  type PortalCodeBatch,
  type PublicOccupancy,
  type TokenPair,
} from "@synan/contracts/rest";
import { normalizeApiOrigin } from "./deep-link";
import type { SecureSessionStore, StoredAttendeeSession } from "./storage";

export class AttendeeApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message?: string,
  ) {
    super(message ?? code);
    this.name = "AttendeeApiError";
  }
}

export interface AttendeeApiClientOptions {
  getOrigin: () => string;
  sessionStore: SecureSessionStore;
  onSignedOut?: () => void;
  fetchImpl?: typeof fetch;
}

interface CallSpec<TRes> {
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  auth?: "required" | "optional" | "none";
  parse: (data: unknown) => TRes;
}

export class AttendeeApiClient {
  private readonly fetchImpl: typeof fetch;
  private cachedSession: StoredAttendeeSession | null = null;
  private hydrated = false;
  private refreshing: Promise<StoredAttendeeSession> | null = null;

  constructor(private readonly opts: AttendeeApiClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  }

  async hydrate(): Promise<StoredAttendeeSession | null> {
    if (!this.hydrated) {
      this.cachedSession = await this.opts.sessionStore.read();
      this.hydrated = true;
    }
    return this.cachedSession;
  }

  peekSession(): StoredAttendeeSession | null {
    return this.cachedSession;
  }

  async setSession(pair: TokenPair, name: string | null = null): Promise<StoredAttendeeSession> {
    const next: StoredAttendeeSession = {
      access_token: pair.access_token,
      access_expires_at: pair.access_expires_at,
      refresh_token: pair.refresh_token,
      refresh_expires_at: pair.refresh_expires_at,
      email: pair.principal.email ?? "",
      sub: pair.principal.sub,
      name,
    };
    this.cachedSession = next;
    this.hydrated = true;
    await this.opts.sessionStore.save(next);
    return next;
  }

  async clearSession(): Promise<void> {
    this.cachedSession = null;
    this.hydrated = true;
    await this.opts.sessionStore.clear();
  }

  private apiBase(): string {
    const origin = normalizeApiOrigin(this.opts.getOrigin());
    if (!origin) throw new AttendeeApiError("NO_API_URL", 0, "API server URL is not configured.");
    return `${origin}/api/v1`;
  }

  private async ensureAccessToken(auth: "required" | "optional"): Promise<string | null> {
    const s = await this.hydrate();
    if (!s) {
      if (auth === "required") throw new AttendeeApiError("UNAUTHENTICATED", 401, "Sign in to continue.");
      return null;
    }
    const expMs = Date.parse(s.access_expires_at);
    if (!Number.isNaN(expMs) && expMs - 30_000 > Date.now()) {
      return s.access_token;
    }
    try {
      const refreshed = await this.refresh(s);
      return refreshed.access_token;
    } catch (err) {
      if (auth === "optional") return null;
      throw err;
    }
  }

  private async refresh(current: StoredAttendeeSession): Promise<StoredAttendeeSession> {
    if (this.refreshing) return this.refreshing;
    const run = (async () => {
      const res = await this.rawFetch("/auth/refresh", "POST", { refresh_token: current.refresh_token }, null);
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          await this.clearSession();
          this.opts.onSignedOut?.();
        }
        throw await this.toError(res);
      }
      const pair = authEndpoints.refresh.response.parse(await res.json());
      return this.setSession(pair, current.name);
    })().finally(() => {
      this.refreshing = null;
    });
    this.refreshing = run;
    return run;
  }

  private async rawFetch(path: string, method: string, body: unknown, token: string | null): Promise<Response> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    let payload: string | undefined;
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    try {
      return await this.fetchImpl(`${this.apiBase()}${path}`, { method, headers, body: payload });
    } catch {
      throw new AttendeeApiError("NETWORK_ERROR", 0, "Could not reach the Synan server. Check your connection.");
    }
  }

  private async toError(res: Response): Promise<AttendeeApiError> {
    let code = `HTTP_${res.status}`;
    let message: string | undefined;
    try {
      const json = (await res.json()) as { error?: { code?: string; message?: string }; code?: string; message?: string };
      code = json.error?.code ?? json.code ?? code;
      message = json.error?.message ?? json.message;
    } catch {
      // ignore non-JSON body
    }
    return new AttendeeApiError(code, res.status, message);
  }

  private async request<TRes>(spec: CallSpec<TRes>): Promise<TRes> {
    const authMode = spec.auth ?? "required";
    let qs = "";
    if (spec.query) {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(spec.query)) {
        if (v !== undefined) params.set(k, String(v));
      }
      const encoded = params.toString();
      if (encoded) qs = `?${encoded}`;
    }
    const fullPath = `${spec.path}${qs}`;
    let token = authMode === "none" ? null : await this.ensureAccessToken(authMode);
    let res = await this.rawFetch(fullPath, spec.method, spec.body, token);

    if (res.status === 401 && authMode !== "none" && this.cachedSession) {
      try {
        const refreshed = await this.refresh(this.cachedSession);
        token = refreshed.access_token;
        res = await this.rawFetch(fullPath, spec.method, spec.body, token);
      } catch (err) {
        if (authMode === "required") throw err;
      }
    }

    if (!res.ok) throw await this.toError(res);
    const json = res.status === 204 ? undefined : await res.json();
    return spec.parse(json);
  }

  /* ---------------------------------------------------------------- auth */

  async requestEmailLink(email: string, returnTo = "/pass"): Promise<void> {
    await this.request({
      method: "POST",
      path: "/auth/email-link",
      auth: "none",
      body: { email: email.trim(), return_to: returnTo },
      parse: (d) => authEndpoints.emailLink.response.parse(d),
    });
  }

  async verifyEmailLink(token: string): Promise<StoredAttendeeSession> {
    const pair = await this.request({
      method: "POST",
      path: "/auth/verify",
      auth: "none",
      body: { token: token.trim() },
      parse: (d) => authEndpoints.verify.response.parse(d),
    });
    return this.setSession(pair, null);
  }

  async logout(): Promise<void> {
    const current = await this.hydrate();
    await this.clearSession();
    if (!current) return;
    await this.rawFetch("/auth/logout", "POST", undefined, current.access_token).catch(() => undefined);
  }

  /* ---------------------------------------------------------------- attendee */

  async getMe(): Promise<Me> {
    const me = await this.request({
      method: "GET",
      path: "/me",
      parse: (d) => meEndpoints.me.response.parse(d),
    });
    if (this.cachedSession && me.full_name && this.cachedSession.name !== me.full_name) {
      this.cachedSession = { ...this.cachedSession, name: me.full_name };
      await this.opts.sessionStore.save(this.cachedSession);
    }
    return me;
  }

  updateProfile(input: { full_name?: string; phone?: string | null }): Promise<Me> {
    return this.request({
      method: "PATCH",
      path: "/me/profile",
      body: input,
      parse: (d) => meEndpoints.updateMyProfile.response.parse(d),
    });
  }

  async getRegistrations(): Promise<MyRegistrationItem[]> {
    const out = await this.request({
      method: "GET",
      path: "/me/registrations",
      parse: (d) => meEndpoints.myRegistrations.response.parse(d),
    });
    return out.items;
  }

  getCredential(eventId?: string): Promise<MyCredential> {
    return this.request({
      method: "GET",
      path: "/me/credential",
      query: eventId ? { event_id: eventId } : undefined,
      parse: (d) => meEndpoints.myCredential.response.parse(d),
    });
  }

  getCodeBatch(eventId: string): Promise<PortalCodeBatch> {
    return this.request({
      method: "GET",
      path: "/me/credential/codes",
      query: { event_id: eventId },
      parse: (d) => meEndpoints.myCodes.response.parse(d),
    });
  }

  bindCredential(eventId: string, binding: { via: "nfc"; uid: string } | { via: "desk_code"; code: string }): Promise<MyCredential> {
    return this.request({
      method: "POST",
      path: "/me/credential/bind",
      body: { event_id: eventId, binding },
      parse: (d) => meEndpoints.bindMyCredential.response.parse(d),
    });
  }

  reportLostBand(eventId: string): Promise<{ marked_lost: boolean; credential: MyCredential }> {
    return this.request({
      method: "POST",
      path: "/me/credential/report-lost",
      body: { event_id: eventId },
      parse: (d) => meEndpoints.reportLostBand.response.parse(d),
    });
  }

  async resendPassEmail(eventId: string): Promise<void> {
    await this.request({
      method: "POST",
      path: "/me/credential/resend",
      body: { event_id: eventId },
      parse: (d) => meEndpoints.resendMyCredential.response.parse(d),
    });
  }

  async requestDataExport(): Promise<{ request_id: string }> {
    return this.request({
      method: "POST",
      path: "/me/data-export",
      parse: (d) => meEndpoints.dataExport.response.parse(d),
    });
  }

  /* ---------------------------------------------------------------- events & occupancy */

  async listEvents(): Promise<EventSummary[]> {
    const out = await this.request({
      method: "GET",
      path: "/events",
      auth: "optional",
      query: { limit: 100 },
      parse: (d) => eventEndpoints.listEvents.response.parse(d),
    });
    return out.items.filter((e) => e.state === "published" || e.state === "live");
  }

  getEventDetail(slug: string): Promise<EventDetail> {
    return this.request({
      method: "GET",
      path: `/events/${encodeURIComponent(slug)}`,
      auth: "optional",
      parse: (d) => eventEndpoints.getEvent.response.parse(d),
    });
  }

  getOccupancy(eventId: string): Promise<PublicOccupancy> {
    return this.request({
      method: "GET",
      path: `/events/${encodeURIComponent(eventId)}/occupancy`,
      auth: "optional",
      parse: (d) => occupancyEndpoints.publicOccupancy.response.parse(d),
    });
  }

  async registerSignedIn(input: { eventId: string; zonePresenceConsent: boolean; requestVip?: boolean }): Promise<void> {
    await this.request({
      method: "POST",
      path: "/registrations",
      body: {
        event_id: input.eventId,
        profile: {},
        zone_presence_consent: input.zonePresenceConsent,
        ...(input.requestVip ? { request_vip: true } : {}),
      },
      parse: (d) => registrationEndpoints.createRegistration.response.parse(d),
    });
  }

  async registerAnonymous(input: {
    email: string;
    fullName: string;
    eventSlug: string;
    zonePresenceConsent: boolean;
    requestVip?: boolean;
  }): Promise<void> {
    await this.request({
      method: "POST",
      path: "/users/register",
      auth: "none",
      body: {
        email: input.email.trim(),
        full_name: input.fullName.trim(),
        event_slug: input.eventSlug,
        profile: {},
        zone_presence_consent: input.zonePresenceConsent,
        ...(input.requestVip ? { request_vip: true } : {}),
      },
      parse: (d) => registrationEndpoints.registerUser.response.parse(d),
    });
  }
}
