/**
 * "Tap band": read one wristband with the phone's own NFC (Web NFC: Chrome on Android only, as
 * at the Gate Scanner, D-09). A trimmed copy of apps/scanner/src/hooks/use-nfc.ts: here the
 * clerk starts it with a tap (the browser asks permission the first time), it reads one band,
 * hands over its serial number, and stops. It also stops when the field goes away.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export type BandTapStatus = "unsupported" | "off" | "starting" | "on" | "denied" | "failed" | "unreadable";

type Reader = {
  scan(options?: { signal?: AbortSignal }): Promise<void>;
  addEventListener(type: "reading", fn: (event: { serialNumber: string }) => void): void;
  addEventListener(type: "readingerror", fn: () => void): void;
};
type ReaderCtor = new () => Reader;

function ctor(): ReaderCtor | undefined {
  return typeof window === "undefined" ? undefined : (window as Window & { NDEFReader?: ReaderCtor }).NDEFReader;
}

/** True where the phone itself can read a band (Chrome on Android with NFC). */
export function bandTapSupported(): boolean {
  return Boolean(ctor());
}

export function useBandTap(onUid: (uid: string) => void) {
  const [status, setStatus] = useState<BandTapStatus>(() => (bandTapSupported() ? "off" : "unsupported"));
  /** The phone is waiting for a band (between the clerk's tap and a read, a stop or a failure). */
  const [listening, setListening] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const onUidRef = useRef(onUid);
  onUidRef.current = onUid;

  const stop = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    setListening(false);
    setStatus((current) => (current === "unsupported" ? current : "off"));
  }, []);

  const start = useCallback(async () => {
    const Reader = ctor();
    if (!Reader) return setStatus("unsupported");
    if (abort.current) return;
    setStatus("starting");
    const controller = new AbortController();
    abort.current = controller;
    setListening(true);
    try {
      const reader = new Reader();
      reader.addEventListener("reading", (event) => {
        if (controller.signal.aborted) return;
        // One band per tap: stop listening before handing it over.
        controller.abort();
        abort.current = null;
        setListening(false);
        setStatus("off");
        if (event.serialNumber) onUidRef.current(event.serialNumber);
        else setStatus("unreadable");
      });
      reader.addEventListener("readingerror", () => setStatus("unreadable"));
      await reader.scan({ signal: controller.signal });
      if (!controller.signal.aborted) setStatus("on");
    } catch (error) {
      // Stopped by the clerk (or by a read) before the browser finished starting: not a failure.
      if (controller.signal.aborted) return;
      if (abort.current === controller) abort.current = null;
      setListening(false);
      setStatus((error as { name?: string }).name === "NotAllowedError" ? "denied" : "failed");
    }
  }, []);

  useEffect(() => () => abort.current?.abort(), []);

  return { status, listening, start, stop };
}
