/** What the API source keeps on the device, and the state its two halves share. Zod-free. */
import type { Notification, PortalCodeBatch } from "@synan/contracts/rest";
import type { PassChoice } from "../backend";
import type { Pass } from "../pass";
import type { SessionStore } from "./session";

export const PASS_KEY = "synan.api.pass";
export const CODES_KEY = "synan.api.codes";
/** Every pass this person holds (GET /me/registrations), for the pass screen's switch. */
export const CHOICES_KEY = "synan.api.passes";
/** The event whose pass this person chose to show; absent: the API's current pass. */
export const CHOSEN_KEY = "synan.api.pass-choice";
/** Written by earlier builds (answers kept until the emailed link was opened); removed on sight. */
export const LEGACY_PENDING_KEY = "synan.api.pending-registration";

/** Kept per person: a pass or codes are only ever shown to the account they were fetched for. */
export type Kept<T> = { sub: string; value: T; offset?: number; eventId?: string };

export function readJson<T>(key: string): T | null {
  try {
    const text = localStorage.getItem(key);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

export function writeJson(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked: kept for this page only.
  }
}

/** The state the always-loaded half (./backend) shares with the network half (./remote). */
export interface CoreState {
  /** API origin, e.g. http://127.0.0.1:5180 */
  readonly origin: string;
  readonly session: SessionStore;
  pass(): Pass | null;
  setPass(pass: Pass | null): void;
  /** A pass loaded earlier in this page's life, for switching back without a wait. */
  knownPass(eventId: string): Pass | null;
  choices(): PassChoice[];
  setChoices(choices: PassChoice[]): void;
  /** The event the person chose to show, or null for the API's current pass. */
  chosen(): string | null;
  choose(eventId: string | null): void;
  notifications(): Notification[] | null;
  setNotifications(items: Notification[] | null): void;
  keepCodes(batch: PortalCodeBatch, offsetMs: number, eventId: string): void;
  /** The codes kept for the pass shown now (another event's codes never are). */
  keptCodes(): PortalCodeBatch | null;
  /** D-42: listeners for the desk asking this pass for its desk code. */
  readonly deskWatchers: Set<(request: { eventId: string; expiresAt: string }) => void>;
  /** Sign-out, or the server ended the session: nothing of this person stays on the device. */
  forgetPerson(): void;
  bump(): void;
}
