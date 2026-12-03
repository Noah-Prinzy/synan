/**
 * Pure offline rotating QR code selector and pass view-model helpers.
 * Mirrors apps/attendee/src/data/pass.ts so web and mobile rotate identically against server time.
 */
import { deskCodeAt, deskCodeTimeLeft } from "@synan/contracts/desk-code";
import type { MyCredential, PortalCode, PortalCodeBatch } from "@synan/contracts/rest";
import type { PassDisplayState } from "../theme/tokens";

export interface ActiveCodeSnapshot {
  code: PortalCode | null;
  remainingMs: number;
  totalMs: number;
  progress: number;
  codesRemaining: number;
  shouldPrefetch: boolean;
}

/** Maps a server MyCredential to the five verbatim pass states (docs/06 A4). */
export function passDisplayState(credential: Pick<MyCredential, "state" | "carriers">): PassDisplayState {
  switch (credential.state) {
    case "revoked":
      return "REVOKED";
    case "replaced":
      return "REPLACED";
    case "suspended_review":
      return "UNDER REVIEW";
    case "issued":
    case "active": {
      const hasLiveBand = credential.carriers.some((c) => c.kind === "nfc" && (c.state === "bound" || c.state === "active"));
      return hasLiveBand ? "READY" : "NOT YET BOUND";
    }
  }
}

/** Extracts the short wristband display hint ("band ••1234" -> "••1234") from an active/bound NFC carrier. */
export function bandHintFromCredential(credential: Pick<MyCredential, "carriers">): string | null {
  const band = credential.carriers.find((c) => c.kind === "nfc" && (c.state === "bound" || c.state === "active"));
  return band ? band.identifier_hint.replace(/^band\s+/i, "") : null;
}

/** True when no live NFC band is bound and a previous band was marked lost. */
export function hasLostBand(credential: Pick<MyCredential, "carriers">): boolean {
  if (bandHintFromCredential(credential) !== null) return false;
  return credential.carriers.some((c) => c.kind === "nfc" && c.state === "lost");
}

/**
 * Selects the active rotating QR code for `nowMs + serverOffsetMs`, plus countdown progress and
 * whether the app should prefetch a fresh 15-minute batch (fewer than 5 minutes / 10 codes left).
 */
export function selectActiveCode(batch: PortalCodeBatch | null, nowMs: number, serverOffsetMs = 0): ActiveCodeSnapshot {
  if (!batch || batch.codes.length === 0) {
    return { code: null, remainingMs: 0, totalMs: 0, progress: 0, codesRemaining: 0, shouldPrefetch: true };
  }

  const serverNow = nowMs + serverOffsetMs;
  let activeIndex = -1;
  for (let i = 0; i < batch.codes.length; i++) {
    const item = batch.codes[i]!;
    const start = Date.parse(item.not_before);
    const end = Date.parse(item.expires_at);
    if (start <= serverNow && serverNow < end) {
      activeIndex = i;
      break;
    }
  }

  if (activeIndex < 0) {
    return { code: null, remainingMs: 0, totalMs: 0, progress: 0, codesRemaining: 0, shouldPrefetch: true };
  }

  const code = batch.codes[activeIndex]!;
  const start = Date.parse(code.not_before);
  const end = Date.parse(code.expires_at);
  const totalMs = Math.max(1, end - start);
  const remainingMs = Math.max(0, end - serverNow);
  const codesRemaining = batch.codes.length - activeIndex;
  const lastExpiresAt = Date.parse(batch.codes[batch.codes.length - 1]!.expires_at);
  const shouldPrefetch = lastExpiresAt - serverNow < 5 * 60_000;

  return {
    code,
    remainingMs,
    totalMs,
    progress: Math.min(1, Math.max(0, remainingMs / totalMs)),
    codesRemaining,
    shouldPrefetch,
  };
}

/** The event-day batch window opens this long before the event starts (mirrors API D-41). */
export const EVENT_DAY_LEAD_MS = 3 * 3600 * 1000;

/**
 * True when a cached batch was issued before the event-day window opened (`starts_at - 3h`) and
 * server time is now inside that window (and before `ends_at`, when known), so the phone should
 * upgrade from a 15-minute batch to the up-to-4-hour event-day batch (D-41).
 */
export function shouldUpgradeForEventDay(
  batch: PortalCodeBatch | null,
  nowMs: number,
  serverOffsetMs: number,
  event: { starts_at?: string | null; ends_at?: string | null } | null | undefined,
): boolean {
  if (!batch || !event?.starts_at) return false;
  const startsMs = Date.parse(event.starts_at);
  const fetchedAtMs = Date.parse(batch.server_time);
  if (Number.isNaN(startsMs) || Number.isNaN(fetchedAtMs)) return false;
  const opensMs = startsMs - EVENT_DAY_LEAD_MS;
  const serverNow = nowMs + serverOffsetMs;
  if (fetchedAtMs >= opensMs || serverNow < opensMs) return false;
  if (event.ends_at) {
    const endsMs = Date.parse(event.ends_at);
    if (!Number.isNaN(endsMs) && serverNow >= endsMs) return false;
  }
  return true;
}

/**
 * "Checked in at 19:42" once the first entry scan has let the attendee in (`checked_in_at`), in
 * the event's time zone; the day is added when it was not today there (a multi-day event). Null
 * until then. Mirrors the web pass (apps/attendee/src/screens/pass.tsx).
 */
export function checkedInLabel(checkedInAt: string | null | undefined, timeZone: string, nowMs: number): string | null {
  if (!checkedInAt) return null;
  const at = new Date(checkedInAt);
  if (Number.isNaN(at.getTime())) return null;
  const zone = timeZone || "UTC";
  const day = (d: Date) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: zone }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: zone }).format(at);
  return day(at) === day(new Date(nowMs)) ? `Checked in at ${time}` : `Checked in ${day(at)} at ${time}`;
}

/**
 * D-42: the four-digit desk code shown at `nowMs + serverOffsetMs`, from the desk secret kept with
 * the code batch (it keeps working after the codes run out, offline included). Null without one.
 * Mirrors apps/attendee/src/screens/desk-code.tsx; the server checks the same derivation.
 */
export function deskCodeSnapshot(
  batch: PortalCodeBatch | null,
  nowMs: number,
  serverOffsetMs = 0,
): { code: string; secondsLeft: number; progress: number } | null {
  const secret = batch?.desk_secret;
  if (!secret) return null;
  try {
    const at = nowMs + serverOffsetMs;
    const left = deskCodeTimeLeft(at);
    return { code: deskCodeAt(secret, at), secondsLeft: Math.ceil(left.ms / 1000), progress: left.fraction };
  } catch {
    return null;
  }
}
