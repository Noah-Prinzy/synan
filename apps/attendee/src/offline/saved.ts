/**
 * Whether this device has saved the pass for use without signal, remembered per device
 * (docs/06 A3 and A4: the "Save your pass" prompt stops once it is done).
 *
 * Two ways count: the app was added to the home screen (it then opens offline, with the pass and
 * the codes kept on the phone), or a picture of the pass was saved for one event. Running as the
 * installed app counts as added. Storage that is blocked (private mode) remembers nothing, so the
 * prompt simply shows again: never an error.
 */
import { useCallback, useEffect, useState } from "react";

export const SAVED_KEY = "synan.pass.saved";
const SAVED_EVENT = "synan:pass-saved";

export type SavedRecord = {
  /** ISO time the app was added to the home screen (or the person said they had). */
  installedAt?: string;
  /** Event id → ISO time a picture of that pass was saved. */
  images?: Record<string, string>;
};

export function readSaved(): SavedRecord {
  try {
    const text = localStorage.getItem(SAVED_KEY);
    if (!text) return {};
    const value = JSON.parse(text) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const record = value as SavedRecord;
    const images = record.images && typeof record.images === "object" && !Array.isArray(record.images) ? record.images : undefined;
    return {
      ...(typeof record.installedAt === "string" ? { installedAt: record.installedAt } : {}),
      ...(images ? { images } : {}),
    };
  } catch {
    return {};
  }
}

function write(record: SavedRecord): void {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(record));
    // Other open screens (the pass, the registration page) hear it at once.
    window.dispatchEvent(new Event(SAVED_EVENT));
  } catch {
    /* storage blocked: the prompt will show again next time */
  }
}

export function markInstalled(now: Date = new Date()): void {
  const record = readSaved();
  write({ ...record, installedAt: record.installedAt ?? now.toISOString() });
}

export function markImageSaved(eventId: string, now: Date = new Date()): void {
  const record = readSaved();
  write({ ...record, images: { ...record.images, [eventId]: now.toISOString() } });
}

/**
 * True when nothing more needs saving for this pass: the app is on the home screen (or this is
 * the installed app), or this event's picture was saved. `eventId` null: only installing counts.
 */
export function isSaved(record: SavedRecord, eventId: string | null, standalone: boolean): boolean {
  if (standalone || record.installedAt) return true;
  return eventId !== null && Boolean(record.images?.[eventId]);
}

/** The saved record, live: updates when this tab or another one saves. */
export function useSaved(): SavedRecord {
  const [record, setRecord] = useState<SavedRecord>(() => readSaved());
  const refresh = useCallback(() => setRecord(readSaved()), []);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === SAVED_KEY || event.key === null) refresh();
    };
    window.addEventListener(SAVED_EVENT, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(SAVED_EVENT, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);
  return record;
}
