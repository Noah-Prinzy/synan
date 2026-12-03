/**
 * The desk code (D-42, docs/06 A4): four digits that change every 30 seconds, read out at the
 * wristband desk so the clerk knows the person holding this live phone is the pass holder (a
 * screenshot or a forwarded pass cannot show it). Derived on the phone from the pass's desk secret,
 * kept with the codes, so it shows with no signal.
 *
 * When the desk opens this person, the live feed (/stream/me `desk.request`) brings the code to the
 * front in a sheet: "The desk is setting up your wristband. Read this code to the clerk." With
 * notification permission already given and the page in the background, a notification says so
 * too (it never carries the code). Offline there is no pop-up: the block is simply on the pass.
 */
import { useEffect, useRef, useState } from "react";
import { deskCodeAt, deskCodeTimeLeft } from "@synan/contracts/desk-code";
import { backend, type DeskRequest } from "../data/backend";
import { useNow } from "../data/live";
import { buttonClass } from "@synan/ui/components";

/** The code shown now, and what is left of its 30 seconds, from the kept secret and server time. */
export function deskCodeView(secret: string | null, nowMs: number): { code: string; secondsLeft: number; fraction: number } | null {
  if (!secret) return null;
  try {
    const left = deskCodeTimeLeft(nowMs);
    return { code: deskCodeAt(secret, nowMs), secondsLeft: Math.ceil(left.ms / 1000), fraction: left.fraction };
  } catch {
    return null;
  }
}

function Digits({ code, size }: { code: string; size: "block" | "sheet" }) {
  return (
    <span
      className={`block font-mono leading-none font-medium tracking-[0.18em] tabular-nums ${size === "sheet" ? "text-[4.5rem] md:text-[5.5rem]" : "text-56"}`}
      aria-label={`Desk code ${code.split("").join(" ")}`}
      data-testid="desk-code-digits"
    >
      {code}
    </span>
  );
}

/** The thin bar under the digits: what is left of this code's 30 seconds. Steps once a second (no animation). */
function TimeLeft({ fraction, seconds }: { fraction: number; seconds: number }) {
  return (
    <div className="mt-3 w-full">
      <div className="h-0.5 w-full bg-foreground/12" aria-hidden="true">
        <div className="h-full origin-left bg-foreground" style={{ transform: `scaleX(${fraction})` }} />
      </div>
      <p className="mt-2 flex justify-between text-13 text-muted-foreground">
        <span>Changes every 30 seconds</span>
        <span className="font-mono" aria-hidden="true">
          0:{String(seconds).padStart(2, "0")}
        </span>
      </p>
    </div>
  );
}

/** On the pass, under the QR: always there, offline included. */
export function DeskCodeBlock({ highlighted = false }: { highlighted?: boolean }) {
  const now = useNow();
  const view = deskCodeView(backend.deskSecret(), now);
  return (
    <section
      id="desk-code"
      aria-labelledby="desk-code-title"
      className={`mt-6 w-full bg-surface p-5 shadow-depth ${highlighted ? "outline-2 outline-brand" : ""}`}
    >
      <h2 id="desk-code-title" className="text-15 font-medium">
        Desk code
      </h2>
      {view ? (
        <>
          <p className="mt-3">
            <Digits code={view.code} size="block" />
          </p>
          <TimeLeft fraction={view.fraction} seconds={view.secondsLeft} />
          <p className="mt-3 text-13 leading-relaxed text-muted-foreground">
            If the wristband desk asks, read this code to the clerk. It works with no signal.
          </p>
        </>
      ) : (
        <p className="mt-2 text-15 leading-relaxed text-muted-foreground">
          Your desk code appears once this phone has opened the pass with a connection. Without it, the desk checks your photo ID instead.
        </p>
      )}
    </section>
  );
}

/** Tell the person through a notification, only when permission was already given and the page is in the background. */
function notifyDesk(): void {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted" || document.visibilityState === "visible") return;
    const title = "The desk is setting up your wristband";
    const options = { body: "Open your pass and read the desk code to the clerk.", tag: "synan-desk-code" };
    const viaWorker = navigator.serviceWorker?.getRegistration?.();
    if (viaWorker) {
      void viaWorker
        .then(async (registration) => {
          if (registration) await registration.showNotification(title, options);
          else new Notification(title, options);
        })
        .catch(() => undefined);
    } else {
      new Notification(title, options);
    }
  } catch {
    /* notifications are a courtesy: the sheet is already up */
  }
}

/**
 * The live request from the desk: a sheet with the code, until the desk's request runs out or the
 * person closes it. Returns whether a request is open, so the block on the pass can be marked too.
 */
export function useDeskRequest(eventId: string, online: boolean): { request: DeskRequest | null; dismiss: () => void } {
  const [request, setRequest] = useState<DeskRequest | null>(null);
  useEffect(() => {
    if (!online) return;
    return backend.watchDesk((next) => {
      // A replayed request that already ran out, or for another pass, is not news.
      if (next.eventId !== eventId || Date.parse(next.expiresAt) <= backend.now()) return;
      setRequest(next);
      notifyDesk();
    });
  }, [eventId, online]);
  const now = useNow();
  useEffect(() => {
    if (request && Date.parse(request.expiresAt) <= now) setRequest(null);
  }, [request, now]);
  return { request, dismiss: () => setRequest(null) };
}

export function DeskCodeSheet({ onClose }: { onClose: () => void }) {
  const now = useNow();
  const view = deskCodeView(backend.deskSecret(), now);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim md:items-center" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="desk-sheet-title"
        aria-describedby="desk-sheet-body"
        className="rise w-full max-w-120 bg-solid px-5 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-pop md:p-8"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="desk-sheet-title" className="text-15 font-medium text-muted-foreground">
          Desk code
        </h2>
        <p id="desk-sheet-body" className="mt-1 font-display text-28 leading-tight font-medium">
          The desk is setting up your wristband. Read this code to the clerk.
        </p>
        {view ? (
          <div className="mt-6" role="status" aria-live="polite">
            <Digits code={view.code} size="sheet" />
            <TimeLeft fraction={view.fraction} seconds={view.secondsLeft} />
          </div>
        ) : (
          <p className="mt-4 text-15 text-muted-foreground">This phone has no desk code yet. Show the clerk your photo ID instead.</p>
        )}
        <div className="mt-6">
          <button ref={close} type="button" onClick={onClose} className={buttonClass("secondary", "md")}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
