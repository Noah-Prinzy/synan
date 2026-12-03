/**
 * Live desk-code request hook (D-42): listens for `/stream/me` `desk.request` messages without
 * pulling `@synan/contracts/desk-code` into the initial `/pass` bundle (docs/02 §9 budget).
 */
import { useEffect, useState } from "react";
import { backend, type DeskRequest } from "../data/backend";
import { useNow } from "../data/live";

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
