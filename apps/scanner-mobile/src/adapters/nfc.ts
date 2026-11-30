/**
 * Native NFC wristband reader via `react-native-nfc-manager`.
 *
 * - Android: continuous background tag discovery (`registerTagEvent` + `DiscoverTag`) — zero modal
 *   sheet, instant read whenever a wristband touches the phone's back antenna.
 * - iOS: explicit tap-to-scan CoreNFC session (`requestTechnology`) triggered from the Wristbands
 *   button or tap target, per Apple's CoreNFC platform requirement.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import NfcManager, { NfcEvents, NfcTech, type TagEvent } from "react-native-nfc-manager";
import { normaliseUid } from "@synan/scanner-core/types";

export type NativeNfcStatus = "checking" | "unsupported" | "disabled" | "idle" | "listening" | "scanning" | "error";

export interface NativeNfcState {
  status: NativeNfcStatus;
  /** True on Android where continuous background tag reading is supported. */
  continuous: boolean;
  start: () => Promise<void>;
  stop: () => Promise<void>;
}

/** Extract a normalised hex UID from a native NFC tag event (Android & iOS). */
export function extractTagUid(tag: Pick<TagEvent, "id"> | null | undefined): string | null {
  if (!tag?.id) return null;
  return normaliseUid(String(tag.id));
}

export function useNativeNfc(active: boolean, onUid: (uid: string) => void): NativeNfcState {
  const isAndroid = Platform.OS === "android";
  const [status, setStatus] = useState<NativeNfcStatus>("checking");
  const onUidRef = useRef(onUid);
  onUidRef.current = onUid;
  const startedRef = useRef(false);

  const stop = useCallback(async () => {
    try {
      if (isAndroid) {
        NfcManager.setEventListener(NfcEvents.DiscoverTag, null);
        await NfcManager.unregisterTagEvent().catch(() => undefined);
      } else {
        await NfcManager.cancelTechnologyRequest().catch(() => undefined);
      }
    } finally {
      setStatus((cur) => (cur === "unsupported" || cur === "disabled" ? cur : "idle"));
    }
  }, [isAndroid]);

  const start = useCallback(async () => {
    try {
      const supported = await NfcManager.isSupported();
      if (!supported) {
        setStatus("unsupported");
        return;
      }
      if (!startedRef.current) {
        await NfcManager.start();
        startedRef.current = true;
      }
      if (isAndroid) {
        const enabled = await NfcManager.isEnabled();
        if (!enabled) {
          setStatus("disabled");
          return;
        }
        NfcManager.setEventListener(NfcEvents.DiscoverTag, (tag: TagEvent) => {
          const uid = extractTagUid(tag);
          if (uid) onUidRef.current(uid);
        });
        await NfcManager.registerTagEvent();
        setStatus("listening");
        return;
      }

      // iOS CoreNFC single-session tap prompt.
      setStatus("scanning");
      try {
        await NfcManager.requestTechnology([NfcTech.MifareIOS, NfcTech.Iso15693IOS, NfcTech.IsoDep, NfcTech.NfcA], {
          alertMessage: "Hold the attendee wristband against the top of this phone.",
        });
        const tag = await NfcManager.getTag();
        const uid = extractTagUid(tag);
        if (uid) onUidRef.current(uid);
      } finally {
        await NfcManager.cancelTechnologyRequest().catch(() => undefined);
        setStatus("idle");
      }
    } catch {
      setStatus((cur) => (cur === "unsupported" || cur === "disabled" ? cur : "error"));
    }
  }, [isAndroid]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const supported = await NfcManager.isSupported();
        if (cancelled) return;
        if (!supported) {
          setStatus("unsupported");
          return;
        }
        if (active && isAndroid) {
          await start();
        } else {
          setStatus("idle");
        }
      } catch {
        if (!cancelled) setStatus("unsupported");
      }
    })();

    return () => {
      cancelled = true;
      void stop();
    };
  }, [active, isAndroid, start, stop]);

  return {
    status,
    continuous: isAndroid,
    start,
    stop,
  };
}
