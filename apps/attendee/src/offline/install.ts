/**
 * Adding the Attendee Portal to the home screen, so the pass opens with no connection: the
 * service worker keeps the app on the phone and the pass with its codes stays in storage
 * (packages/ui mobile/pwa-plugin.ts, docs/06 A4).
 *
 * - Android (Chrome, Edge, Samsung Internet): the browser offers `beforeinstallprompt`. index.html
 *   catches it before any app code loads (it can fire at once) and keeps it on
 *   `window.__synanInstall`; the button here replays it.
 * - iPhone and iPad: no browser can be asked to install, so the screen shows the two taps
 *   (Share, then Add to Home Screen) and the person says when it is done.
 * - Elsewhere: nothing to offer, the picture of the pass is the way.
 */
import { useCallback, useEffect, useState } from "react";
import { isStandalone } from "@synan/ui/mobile";
import { markInstalled } from "./saved";

type InstallPromptEvent = Event & {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

declare global {
  interface Window {
    __synanInstall?: InstallPromptEvent | null;
  }
}

/** Fired by index.html when the browser's install offer arrives or is used up. */
export const INSTALLABLE_EVENT = "synan:installable";

export type InstallWay = "prompt" | "ios" | "none";

export function isAppleTouch(nav: Pick<Navigator, "userAgent" | "maxTouchPoints"> & { platform?: string } = navigator): boolean {
  if (/iPhone|iPad|iPod/.test(nav.userAgent)) return true;
  // iPadOS 13+ says it is a Mac; a Mac with a touch screen is an iPad.
  return /Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1;
}

export function installWay(): InstallWay {
  if (typeof window === "undefined" || isStandalone()) return "none";
  if (window.__synanInstall) return "prompt";
  if (isAppleTouch()) return "ios";
  return "none";
}

/** How this browser can add the app, live, and the action that does it (Android). */
export function useInstall(): { way: InstallWay; standalone: boolean; install: () => Promise<boolean> } {
  const [way, setWay] = useState<InstallWay>(() => installWay());
  useEffect(() => {
    const refresh = () => setWay(installWay());
    window.addEventListener(INSTALLABLE_EVENT, refresh);
    return () => window.removeEventListener(INSTALLABLE_EVENT, refresh);
  }, []);
  const install = useCallback(async () => {
    const offer = window.__synanInstall;
    if (!offer) return false;
    // The offer can be used once.
    window.__synanInstall = null;
    try {
      await offer.prompt();
      const { outcome } = await offer.userChoice;
      if (outcome === "accepted") markInstalled();
      return outcome === "accepted";
    } catch {
      return false;
    } finally {
      setWay(installWay());
    }
  }, []);
  return { way, standalone: typeof window !== "undefined" && isStandalone(), install };
}
