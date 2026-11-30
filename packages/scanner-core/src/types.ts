/**
 * Shared domain types for the Gate Scanner (Web PWA and React Native mobile app).
 * Zero DOM dependencies, zero Zod runtime imports.
 */
import type { AttendeeTier, ScanResult } from "@synan/contracts/enums";

export interface Gate {
  id: string;
  label: string;
  /** True for perimeter entrances (QR and NFC accepted); false for interior doors (NFC only, D-11). */
  perimeter: boolean;
  roomId: string | null;
  roomName: string | null;
  /** The shift at this gate, formatted in device time. */
  shift: { starts: string; ends: string; now: boolean };
  /** Server assignment metadata populated from GET /me/assignments. */
  api?: {
    eventId: string;
    eventTitle: string;
    zoneId: string;
    direction: "in" | "out" | "both";
    assignmentId: string;
    /** Server time, ms. */
    shiftStart: number;
    shiftEnd: number;
  };
}

export interface Scan {
  id: string;
  /** Device time, ms. */
  at: number;
  gateId: string;
  result: ScanResult;
  medium: "qr" | "nfc";
  /** Shown in mono: the band UID, or the code's type. */
  identifier: string;
  /** Demo holders only in mock mode; null on the real API (ScanOutcome names nobody, 03 §5). */
  name: string | null;
  tier: AttendeeTier | null;
  /** Rooms this pass opens, for the ADMITTED chips. */
  rooms: string[] | null;
  /** "Last in 4 min ago" for ALREADY INSIDE (device time, ms). */
  lastInAt: number | null;
  offline: boolean;
  synced: boolean;
  /** An operator undid this admission (a correction record; the scan is never deleted). */
  undone: boolean;
  credential: string | null;
  /** API mode: the server refused to record this scan (never counted, or not yet), with its reason. */
  refused?: string | null;
  /** API mode: until when (device ms) Undo can still succeed; null = not undoable. Unset on the mock (60 s from `at`). */
  undoUntil?: number | null;
  /** API mode: what became of an undo the server had to agree to, when it did not. */
  undoNote?: string | null;
  /** API mode: undone on this device before it was ever sent, so it is kept here and never sent. */
  heldBack?: boolean;
  /** API mode: counted under a shift that had already ended or been handed over. */
  lateSynced?: boolean;
  /** API mode: made by another staff member's earlier shift on this device. */
  earlierShift?: boolean;
}

export type Presented = { medium: "qr"; data: string } | { medium: "nfc"; uid: string };

/** Normalise what a reader typed, Web NFC reported, or CoreNFC/Android NFC returned: "04:a2:9f…" → "04A29F…". */
export function normaliseUid(raw: string): string | null {
  const uid = raw.replace(/[\s:-]/g, "").toUpperCase();
  return /^[0-9A-F]{8,32}$/.test(uid) ? uid : null;
}

export function shortUid(uid: string): string {
  return uid.length > 8 ? `${uid.slice(0, 4)}…${uid.slice(-4)}` : uid;
}
