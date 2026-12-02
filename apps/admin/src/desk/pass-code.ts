/**
 * A pass shown at the desk, read by the camera (or by a QR reader that types like a keyboard),
 * turned into something the desk search already accepts: the pass reference, the 22 characters
 * the server matches against a credential (`credentialsNamed` in the API). Both kinds of code
 * carry it: the rotating code on the attendee's phone (SYP1.) and the code in the pass email
 * (SYE1.). Nothing is sent but the reference, and nothing new is asked of the server.
 *
 * The desk does not check the code's signature or its time window: that is the gate's job, and
 * the desk has no keys. Finding someone by their pass reference is what typing it already does;
 * the clerk still checks the name (and a photo ID when in doubt) before handing over a band.
 */
import { parseSignedQr } from "@synan/contracts/qr";

export type PassScan =
  | { ok: true; /** The pass reference to search for. */ query: string; kind: "portal" | "email" }
  | { ok: false; /** What the clerk is told, in one sentence. */ problem: string };

/** True when `text` is one of our pass codes (prefix and exact length), whatever its contents. */
export function looksLikePassCode(text: string): boolean {
  return parseSignedQr(text.trim()) !== null;
}

/** The desk search query for a scanned code, or why it cannot be used. */
export function passQueryFromScan(raw: string): PassScan {
  const text = raw.trim();
  if (!text) return { ok: false, problem: "Nothing was read. Hold the pass steady inside the frame." };
  const parsed = parseSignedQr(text);
  if (!parsed) {
    return {
      ok: false,
      problem: "This code is not an event pass. Ask them to open their pass, or find them by name or email.",
    };
  }
  return { ok: true, query: parsed.ref, kind: parsed.kind };
}
