/**
 * "Scan pass": the camera opens under the search, reads the QR on the attendee's pass, and the
 * desk searches for that pass. A code that is not a pass says so and the camera keeps looking.
 * Where the browser cannot read codes (Firefox, Safari, Chrome on Windows), or the camera is
 * blocked, it says so plainly; typing the name or email always works.
 */
import { useState } from "react";
import { Button } from "@synan/ui/components";
import { Notice } from "../kit";
import { passQueryFromScan } from "./pass-code";
import { usePassCamera, type PassCameraStatus } from "./use-pass-camera";

const STATUS_COPY: Record<PassCameraStatus, string | null> = {
  starting: "Starting the camera…",
  live: "Hold their pass inside the frame.",
  denied: "The camera is blocked for this page. Allow it in the browser's site settings, or find them by name or email.",
  unavailable: "No camera could be opened on this device. Find them by name or email.",
  "no-decoder": "This browser cannot read codes with the camera. Use Chrome on an Android phone or tablet, or find them by name or email.",
  stopped: null,
};

export function PassCamera({ onFound, onClose }: { onFound: (query: string) => void; onClose: () => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const { videoRef, status } = usePassCamera(true, (text) => {
    const scan = passQueryFromScan(text);
    if (scan.ok) onFound(scan.query);
    else setProblem(scan.problem);
  });
  const filming = status === "starting" || status === "live";
  const message = STATUS_COPY[status];

  return (
    <div className="flex flex-col gap-3 bg-surface-2 p-3" role="group" aria-label="Scan a pass">
      {filming ? (
        <div className="relative mx-auto aspect-4/3 w-full max-w-90 overflow-hidden bg-black">
          <video ref={videoRef} muted playsInline aria-label="Camera view" className="size-full object-cover" />
          {/* The frame to aim at: a plain square outline, no animation. */}
          <span aria-hidden="true" className="pointer-events-none absolute inset-[18%] border-2 border-white/80" />
        </div>
      ) : null}
      {problem && status === "live" ? (
        <Notice tone="warning">{problem}</Notice>
      ) : message ? (
        <p role="status" aria-live="polite" className="text-13 leading-relaxed text-foreground">
          {message}
        </p>
      ) : null}
      <div>
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          {filming ? "Stop the camera" : "Close"}
        </Button>
      </div>
    </div>
  );
}
