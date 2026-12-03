/**
 * Which code the pass can show, with or without a connection (docs/06 A4, docs/01 §8).
 *
 * The portal code rotates and is signed by the server (D-05, D-12): the phone cannot make one. It
 * keeps the batch it last fetched (15 one-minute codes; during the event up to 4 hours of them, D-41) and shows the one whose window holds
 * the moment. Offline, that is all it has: when the batch runs out there is no code the gate will
 * accept, and the screen says so and points to what still works (the emailed copy, the desk).
 * An expired code is never shown: the gate would refuse it.
 */
import type { PortalCode, PortalCodeBatch } from "@synan/contracts/rest";
import { currentCode } from "../data/pass";

export type CodeState =
  /** A code the gate accepts now; `goodUntilMs` is when the last kept code expires. */
  | { kind: "live"; code: PortalCode; goodUntilMs: number }
  /** Codes were kept, but none covers this moment (all used up, or a gap). */
  | { kind: "ran-out" }
  /** Nothing kept on this device yet. */
  | { kind: "none" };

/** The end of the last code in the batch: how long the pass keeps working with no connection. */
export function goodUntil(batch: PortalCodeBatch): number {
  return batch.codes.reduce((latest, code) => Math.max(latest, Date.parse(code.expires_at)), 0);
}

export function codeState(batch: PortalCodeBatch | null, nowMs: number): CodeState {
  if (!batch || batch.codes.length === 0) return { kind: "none" };
  const code = currentCode(batch, nowMs);
  if (!code) return { kind: "ran-out" };
  return { kind: "live", code, goodUntilMs: goodUntil(batch) };
}

/** The event-day batch window opens this long before the event starts (mirrors API D-41). */
export const EVENT_DAY_LEAD_MS = 3 * 3600 * 1000;

/** Whole minutes of offline use left (rounded down), for "works offline for N more minutes". */
export function minutesLeft(state: CodeState, nowMs: number): number {
  if (state.kind !== "live") return 0;
  return Math.max(0, Math.floor((state.goodUntilMs - nowMs) / 60_000));
}

/**
 * True when a kept batch was fetched before the event-day window opened (`startsAt - 3h`) and
 * `nowMs` is now inside that window (and before `endsAt`, when known). Fetching once upgrades the
 * phone from the 15-minute batch to the up-to-4-hour event-day batch (D-41) without looping.
 */
export function shouldUpgradeForEventDay(
  batch: PortalCodeBatch | null,
  nowMs: number,
  event: { startsAt?: string | null; endsAt?: string | null },
): boolean {
  if (!batch || !event.startsAt) return false;
  const startsMs = Date.parse(event.startsAt);
  const fetchedAtMs = Date.parse(batch.server_time);
  if (Number.isNaN(startsMs) || Number.isNaN(fetchedAtMs)) return false;
  const opensMs = startsMs - EVENT_DAY_LEAD_MS;
  if (fetchedAtMs >= opensMs || nowMs < opensMs) return false;
  if (event.endsAt) {
    const endsMs = Date.parse(event.endsAt);
    if (!Number.isNaN(endsMs) && nowMs >= endsMs) return false;
  }
  return true;
}
