/**
 * Native NFC wristband UID reader for Attendee Mobile (`react-native-nfc-manager`).
 * Works natively on BOTH Android and iOS CoreNFC (tap-to-pair prompt).
 */

const HEX_UID_RE = /^[0-9A-F]{8,32}$/;

/** Normalises a raw NFC hardware tag UID to uppercase hex without separators, or null if invalid. */
export function normalizeNfcUid(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9A-Fa-f]/g, "").toUpperCase();
  return HEX_UID_RE.test(cleaned) ? cleaned : null;
}

/** Extracts a normalised NFC UID from a `react-native-nfc-manager` tag object. */
export function extractTagUid(tag: { id?: string | number[] | null } | null | undefined): string | null {
  if (!tag?.id) return null;
  if (typeof tag.id === "string") return normalizeNfcUid(tag.id);
  if (Array.isArray(tag.id)) {
    const hex = tag.id.map((b) => (b & 0xff).toString(16).padStart(2, "0")).join("");
    return normalizeNfcUid(hex);
  }
  return null;
}

export interface NfcReadResult {
  ok: true;
  uid: string;
}

export interface NfcReadFailure {
  ok: false;
  reason: "unsupported" | "disabled" | "cancelled" | "invalid_tag" | "error";
  message: string;
}

/**
 * Initiates a single-tap NFC read session (Android foreground dispatch or iOS CoreNFC sheet)
 * and resolves with the wristband's normalised hex UID.
 */
export async function readWristbandUidOnce(): Promise<NfcReadResult | NfcReadFailure> {
  const { default: NfcManager, NfcTech } = await import("react-native-nfc-manager");
  try {
    const supported = await NfcManager.isSupported();
    if (!supported) {
      return { ok: false, reason: "unsupported", message: "This phone does not have NFC. Enter the 6-character desk code instead." };
    }
    await NfcManager.start();
    const enabled = await NfcManager.isEnabled().catch(() => true);
    if (!enabled) {
      return { ok: false, reason: "disabled", message: "Turn on NFC in your phone settings, then tap again." };
    }
    await NfcManager.requestTechnology([NfcTech.NfcA, NfcTech.IsoDep, NfcTech.Ndef], {
      alertMessage: "Hold your event wristband against the back of your phone.",
    });
    const tag = await NfcManager.getTag();
    const uid = extractTagUid(tag as { id?: string | number[] | null } | null);
    if (!uid) {
      return { ok: false, reason: "invalid_tag", message: "Could not read a valid wristband ID. Hold it steady for a second and try again." };
    }
    return { ok: true, uid };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/cancel|usercancel|invalidate/i.test(msg)) {
      return { ok: false, reason: "cancelled", message: "NFC tap cancelled." };
    }
    return { ok: false, reason: "error", message: "Could not read the wristband. Try again or use the desk code." };
  } finally {
    await NfcManager.cancelTechnologyRequest().catch(() => undefined);
  }
}
