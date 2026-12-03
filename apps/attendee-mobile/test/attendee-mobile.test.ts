import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { QR_PREFIX_PORTAL, QR_TEXT_LENGTH } from "@synan/contracts/qr";
import type { MyCredential, PortalCodeBatch } from "@synan/contracts/rest";
import { AttendeeApiClient } from "../src/data/api-client";
import { extractSignInToken, normalizeApiOrigin } from "../src/data/deep-link";
import { extractTagUid, normalizeNfcUid } from "../src/data/nfc";
import {
  bandHintFromCredential,
  checkedInLabel,
  deskCodeSnapshot,
  hasLostBand,
  passDisplayState,
  selectActiveCode,
  shouldUpgradeForEventDay,
} from "../src/data/pass-clock";
import { buildQrSvgPath } from "../src/data/qr-matrix";
import { SecureSessionStore, SqliteAttendeeCache, type SecretStoreDriver, type SqlDriver } from "../src/data/storage";
import { DARK_PALETTE, LIGHT_PALETTE, resolvePalette } from "../src/theme/tokens";

function makeNodeSqlDriver(): SqlDriver {
  const db = new DatabaseSync(":memory:");
  return {
    async execAsync(sql) {
      db.exec(sql);
    },
    async runAsync(sql, params = []) {
      db.prepare(sql).run(...(params as never[]));
    },
    async getFirstAsync<T>(sql: string, params: unknown[] = []) {
      const row = db.prepare(sql).get(...(params as never[]));
      return (row ?? null) as T | null;
    },
  };
}

function makeMemorySecrets(): SecretStoreDriver {
  const map = new Map<string, string>();
  return {
    async getItemAsync(k) {
      return map.get(k) ?? null;
    },
    async setItemAsync(k, v) {
      map.set(k, v);
    },
    async deleteItemAsync(k) {
      map.delete(k);
    },
  };
}

const sampleCode = (suffix: string) =>
  `${QR_PREFIX_PORTAL}${"A".repeat(QR_TEXT_LENGTH.portal - QR_PREFIX_PORTAL.length - suffix.length)}${suffix}`;

describe("Deep-link token extraction and API origin normalization", () => {
  it("extracts tokens from universal links, synan:// scheme URLs, and pasted fragments", () => {
    const tok = "abcDEF0123456789_-XYZ123";
    expect(extractSignInToken(`https://synan.vercel.app/#t=${tok}`)).toBe(tok);
    expect(extractSignInToken(`https://synan.vercel.app/auth?t=${tok}&next=/pass`)).toBe(tok);
    expect(extractSignInToken(`synan://auth?t=${tok}`)).toBe(tok);
    expect(extractSignInToken(`synan://#token=${tok}`)).toBe(tok);
    expect(extractSignInToken(tok)).toBe(tok);
    expect(extractSignInToken("short")).toBeNull();
    expect(extractSignInToken("https://synan.vercel.app/events")).toBeNull();
  });

  it("normalizes API origins cleanly", () => {
    expect(normalizeApiOrigin("https://35-209-160-205.sslip.io/")).toBe("https://35-209-160-205.sslip.io");
    expect(normalizeApiOrigin("https://35-209-160-205.sslip.io/api/v1/")).toBe("https://35-209-160-205.sslip.io");
    expect(normalizeApiOrigin("   ")).toBe("");
  });
});

describe("Offline rotating QR pass clock and SVG matrix builder", () => {
  const baseMs = 1_800_000_000_000;
  const batch: PortalCodeBatch = {
    kid: "0123abcd",
    rotate_every_s: 30,
    server_time: new Date(baseMs).toISOString(),
    codes: Array.from({ length: 12 }, (_, i) => ({
      code: sampleCode(String(i).padStart(2, "0")),
      not_before: new Date(baseMs + i * 30_000).toISOString(),
      expires_at: new Date(baseMs + (i + 1) * 30_000).toISOString(),
    })),
  };

  it("selects the active rotating code against server clock offset and flags low-supply prefetch", () => {
    const start = selectActiveCode(batch, baseMs + 10_000, 0);
    expect(start.code?.code).toBe(sampleCode("00"));
    expect(start.remainingMs).toBe(20_000);
    expect(start.codesRemaining).toBe(12);
    expect(start.shouldPrefetch).toBe(false);

    // Near the end of the batch (<5 minutes remaining) triggers background prefetch.
    const late = selectActiveCode(batch, baseMs + 9 * 30_000 + 5_000, 0);
    expect(late.code?.code).toBe(sampleCode("09"));
    expect(late.shouldPrefetch).toBe(true);

    // Exhausted batch returns null code.
    const expired = selectActiveCode(batch, baseMs + 13 * 30_000, 0);
    expect(expired.code).toBeNull();
    expect(expired.shouldPrefetch).toBe(true);
  });

  it("flags pre-event batches for a one-time upgrade once server time enters the 3-hour event-day window", () => {
    const event = { starts_at: "2026-12-01T10:00:00.000Z", ends_at: "2026-12-01T18:00:00.000Z" };
    const preEvent: PortalCodeBatch = { ...batch, server_time: "2026-12-01T06:55:00.000Z" };
    const inWindow: PortalCodeBatch = { ...batch, server_time: "2026-12-01T07:01:00.000Z" };

    expect(shouldUpgradeForEventDay(preEvent, Date.parse("2026-12-01T06:59:00.000Z"), 0, event)).toBe(false);
    // Device clock 2 minutes slow (+120s server offset) already puts server time past 07:00.
    expect(shouldUpgradeForEventDay(preEvent, Date.parse("2026-12-01T06:59:00.000Z"), 120_000, event)).toBe(true);
    expect(shouldUpgradeForEventDay(preEvent, Date.parse("2026-12-01T18:00:00.000Z"), 0, event)).toBe(false);
    expect(shouldUpgradeForEventDay(inWindow, Date.parse("2026-12-01T07:05:00.000Z"), 0, event)).toBe(false);
  });

  it("encodes a 125-char Synan portal QR into a valid SVG path matrix", () => {
    const svg = buildQrSvgPath(sampleCode("00"), 2);
    expect(svg.moduleCount).toBeGreaterThanOrEqual(37);
    expect(svg.viewBoxSize).toBe(svg.moduleCount + 4);
    expect(svg.path.startsWith("M")).toBe(true);
    expect(svg.path.length).toBeGreaterThan(200);
  });

  it("maps credential states and wristband hints accurately", () => {
    const base: MyCredential = {
      event_id: "11111111-1111-4111-8111-111111111111",
      registration_id: "22222222-2222-4222-8222-222222222222",
      tier: "VIP",
      state: "active",
      carriers: [{ kind: "qr_portal", state: "active", identifier_hint: "app" }],
      permitted_room_ids: [],
    };
    expect(passDisplayState(base)).toBe("NOT YET BOUND");
    expect(bandHintFromCredential(base)).toBeNull();

    const bound: MyCredential = {
      ...base,
      carriers: [...base.carriers, { kind: "nfc", state: "bound", identifier_hint: "band ••9F2A" }],
    };
    expect(passDisplayState(bound)).toBe("READY");
    expect(bandHintFromCredential(bound)).toBe("••9F2A");
    expect(hasLostBand(bound)).toBe(false);

    const lost: MyCredential = {
      ...base,
      carriers: [...base.carriers, { kind: "nfc", state: "lost", identifier_hint: "band ••9F2A" }],
    };
    expect(hasLostBand(lost)).toBe(true);
    expect(passDisplayState({ ...base, state: "suspended_review" })).toBe("UNDER REVIEW");
    expect(passDisplayState({ ...base, state: "revoked" })).toBe("REVOKED");
  });
});

describe("SqliteAttendeeCache (real SQLite SQL), SecureSessionStore, NFC, and API client", () => {
  it("persists pass, rotating code batches, theme prefs, and clears personal cache on sign-out", async () => {
    const cache = new SqliteAttendeeCache(makeNodeSqlDriver());
    const cred: MyCredential = {
      event_id: "11111111-1111-4111-8111-111111111111",
      registration_id: "22222222-2222-4222-8222-222222222222",
      tier: "ORDINARY",
      state: "active",
      carriers: [],
      permitted_room_ids: [],
    };
    await cache.savePass(cred);
    await cache.saveTheme("light");
    expect(await cache.getPass()).toEqual(cred);
    expect(await cache.getTheme()).toBe("light");

    await cache.clearPersonCache();
    expect(await cache.getPass()).toBeNull();
    // Preferences survive personal cache clear.
    expect(await cache.getTheme()).toBe("light");
  });

  it("extracts normalised NFC UIDs and resolves dark/light palettes", () => {
    expect(normalizeNfcUid("04:a1:22:ff:9b")).toBe("04A122FF9B");
    expect(extractTagUid({ id: [0x04, 0xaa, 0xbb, 0xcc] })).toBe("04AABBCC");
    expect(extractTagUid({ id: "not-hex" })).toBeNull();
    expect(resolvePalette("system", "light")).toEqual(LIGHT_PALETTE);
    expect(resolvePalette("system", "dark")).toEqual(DARK_PALETTE);
  });

  it("refreshes expired access tokens in a single flight and parses contract responses", async () => {
    const store = new SecureSessionStore(makeMemorySecrets());
    await store.save({
      access_token: "expired-access",
      access_expires_at: new Date(Date.now() - 60_000).toISOString(),
      refresh_token: "refresh-token-0123456789",
      refresh_expires_at: new Date(Date.now() + 3600_000).toISOString(),
      email: "ada@example.ug",
      sub: "33333333-3333-4333-8333-333333333333",
      name: "Ada",
    });

    let refreshCalls = 0;
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/v1/auth/refresh")) {
        refreshCalls++;
        return new Response(
          JSON.stringify({
            token_type: "Bearer",
            access_token: "fresh-access-token",
            access_expires_at: new Date(Date.now() + 600_000).toISOString(),
            refresh_token: "refresh-token-next-01234",
            refresh_expires_at: new Date(Date.now() + 7200_000).toISOString(),
            principal: {
              sub: "33333333-3333-4333-8333-333333333333",
              kind: "attendee",
              role: null,
              email: "ada@example.ug",
              mfa: false,
              mfa_enrolled: false,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith("/api/v1/me")) {
        expect((init?.headers as Record<string, string>)?.authorization).toBe("Bearer fresh-access-token");
        return new Response(
          JSON.stringify({
            id: "33333333-3333-4333-8333-333333333333",
            full_name: "Ada Lovelace",
            email_masked: "a•••@example.ug",
            phone_masked: null,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    };

    const client = new AttendeeApiClient({
      getOrigin: () => "https://35-209-160-205.sslip.io",
      sessionStore: store,
      fetchImpl: mockFetch,
    });

    const [a, b] = await Promise.all([client.getMe(), client.getMe()]);
    expect(refreshCalls).toBe(1);
    expect(a.full_name).toBe("Ada Lovelace");
    expect(b.full_name).toBe("Ada Lovelace");
    expect((await store.read())?.name).toBe("Ada Lovelace");
  });
});

describe("Checked in on the pass", () => {
  // 18:42 UTC is 21:42 in Nairobi (UTC+3, no daylight saving).
  const at = "2026-12-05T18:42:00.000Z";

  it("is shown only once the first entry scan has set checked_in_at", () => {
    expect(checkedInLabel(null, "Africa/Nairobi", Date.parse(at))).toBeNull();
    expect(checkedInLabel(undefined, "Africa/Nairobi", Date.parse(at))).toBeNull();
    expect(checkedInLabel("not a date", "Africa/Nairobi", Date.parse(at))).toBeNull();
  });

  it("reads the time in the event's time zone, not the phone's", () => {
    expect(checkedInLabel(at, "Africa/Nairobi", Date.parse("2026-12-05T19:00:00.000Z"))).toBe("Checked in at 21:42");
    expect(checkedInLabel(at, "Europe/London", Date.parse("2026-12-05T19:00:00.000Z"))).toBe("Checked in at 18:42");
  });

  it("adds the day when the check-in was not today at the event (a multi-day event)", () => {
    expect(checkedInLabel(at, "Africa/Nairobi", Date.parse("2026-12-06T12:00:00.000Z"))).toBe("Checked in Sat 5 Dec at 21:42");
  });
});

describe("D-42 · the desk code on the phone app", () => {
  const batch = (desk_secret?: string): PortalCodeBatch => ({
    kid: "0a1b2c3d",
    codes: [],
    rotate_every_s: 60,
    server_time: "2026-12-01T10:00:00.000Z",
    ...(desk_secret ? { desk_secret } : {}),
  });
  const AT = 59_866_667 * 30_000 + 12_000;

  it("derives the code the server checks, on server time, even with no codes left", () => {
    // Known answers (the same vectors as the web pass): secret bytes 0..31, and 32 zero bytes.
    expect(deskCodeSnapshot(batch("AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"), AT)).toEqual({ code: "1150", secondsLeft: 18, progress: 0.6 });
    expect(deskCodeSnapshot(batch("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"), AT)!.code).toBe("8299");
    // The phone's clock is 5 s behind the server's: the offset is applied.
    expect(deskCodeSnapshot(batch("AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8"), AT - 5_000, 5_000)!.code).toBe("1150");
  });

  it("is absent until the phone has loaded a batch with a desk secret", () => {
    expect(deskCodeSnapshot(null, AT)).toBeNull();
    expect(deskCodeSnapshot(batch(), AT)).toBeNull();
  });
});
