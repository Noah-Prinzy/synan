/**
 * The desk's camera, for reading the QR on an attendee's pass. A trimmed copy of the Gate
 * Scanner's viewfinder (apps/scanner/src/hooks/use-camera.ts): the rear camera when there is
 * one, decoding with the browser's own BarcodeDetector (no library), the same code reported once
 * per window. No torch: a desk is lit. Kept separate because the two apps share no React code;
 * the pure part (what a code means) lives in pass-code.ts.
 *
 * The camera runs only while the clerk has it open, and stops when the page is hidden.
 */
import { useEffect, useRef, useState } from "react";

export type PassCameraStatus = "starting" | "live" | "denied" | "unavailable" | "no-decoder" | "stopped";

interface Detector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
type DetectorCtor = new (options: { formats: string[] }) => Detector;

const DECODE_EVERY_MS = 150;
const SAME_CODE_MS = 2500;

function detectorCtor(): DetectorCtor | undefined {
  return typeof window === "undefined" ? undefined : (window as Window & { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
}

/** True when this browser can read a QR code from the camera (Chrome and Edge on Android, macOS, ChromeOS). */
export function cameraScanSupported(): boolean {
  return Boolean(detectorCtor()) && typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

export function usePassCamera(enabled: boolean, onCode: (text: string) => void) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [status, setStatus] = useState<PassCameraStatus>("stopped");
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => {
    if (!enabled) {
      setStatus("stopped");
      return;
    }
    const Ctor = detectorCtor();
    if (!Ctor) {
      // Say so before asking for the camera: there is no point filming what cannot be read.
      setStatus("no-decoder");
      return;
    }
    const detector = new Ctor({ formats: ["qr_code"] });
    let cancelled = false;
    let raf = 0;
    let lastDecode = 0;
    let lastText = "";
    let lastAt = 0;
    let stream: MediaStream | null = null;

    const stop = () => {
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    };

    const loop = (time: number) => {
      raf = requestAnimationFrame(loop);
      const video = videoRef.current;
      if (!video || video.readyState < 2 || time - lastDecode < DECODE_EVERY_MS) return;
      lastDecode = time;
      detector
        .detect(video)
        .then((codes) => {
          const text = codes[0]?.rawValue;
          if (!text || cancelled) return;
          const now = performance.now();
          if (text === lastText && now - lastAt < SAME_CODE_MS) return;
          lastText = text;
          lastAt = now;
          onCodeRef.current(text);
        })
        .catch(() => {});
    };

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("unavailable");
        return;
      }
      setStatus("starting");
      try {
        const media = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (cancelled) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = media;
        const video = videoRef.current;
        if (video) {
          video.srcObject = media;
          await video.play().catch(() => {});
        }
        setStatus("live");
        raf = requestAnimationFrame(loop);
      } catch (error) {
        const name = (error as { name?: string }).name;
        setStatus(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable");
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        stop();
        setStatus("stopped");
      } else if (!stream) {
        void start();
      }
    };

    void start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }, [enabled]);

  return { videoRef, status };
}
