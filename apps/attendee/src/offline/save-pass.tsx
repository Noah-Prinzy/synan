/**
 * "Save your pass for when you have no signal" (docs/06 A3 success and A4). Shown after
 * registering and on the pass until this device has saved it, then never again on this device
 * (offline/saved.ts). Two ways, whichever the phone allows:
 *   1. Add the app to the home screen: it then opens with no connection, with the pass and its
 *      codes kept on the phone (Android replays the browser's offer; iPhone shows the two taps).
 *   2. Save a picture of the pass details, drawn on the phone (offline/pass-image.ts).
 * "Not now" hides it for this visit only.
 */
import { useId, useState } from "react";
import { buttonClass, DrawnCheck } from "@synan/ui/components";
import type { Pass } from "../data/pass";
import { useInstall } from "./install";
import { isSaved, markImageSaved, markInstalled, useSaved } from "./saved";
import { savePassImage } from "./pass-image";

export const SAVE_TITLE = "Save your pass for when you have no signal";

export function SavePassPrompt({
  pass,
  className = "",
  headingLevel = 2,
}: {
  /** The pass to save; null when it is not on this device yet (registered while signed out). */
  pass: Pass | null;
  className?: string;
  headingLevel?: 2 | 3;
}) {
  const record = useSaved();
  const { way, standalone, install } = useInstall();
  const [hidden, setHidden] = useState(false);
  const [iosSteps, setIosSteps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const titleId = useId();
  const Heading = headingLevel === 2 ? "h2" : "h3";

  if (hidden || isSaved(record, pass?.eventId ?? null, standalone)) return null;

  async function saveImage() {
    if (!pass || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const outcome = await savePassImage(pass);
      if (outcome === "cancelled") return;
      markImageSaved(pass.eventId);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "The picture could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function addToHomeScreen() {
    const accepted = await install();
    if (!accepted) setNote("Not added. You can add it later from the browser's menu.");
  }

  return (
    <section aria-labelledby={titleId} className={`bg-surface p-5 shadow-depth sm:p-6 ${className}`}>
      <Heading id={titleId} className="font-display text-21 leading-tight font-medium">
        {SAVE_TITLE}
      </Heading>
      <p className="mt-2 max-w-[56ch] text-15 text-muted-foreground">
        Venues are often out of signal at the door.{" "}
        {pass
          ? "Keep your pass on this phone now, so it opens without a connection."
          : "When your pass opens on your phone, keep it there, so it opens without a connection."}
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {way === "prompt" ? (
          <button type="button" onClick={addToHomeScreen} className={buttonClass("primary", "md")}>
            Add to home screen
          </button>
        ) : way === "ios" ? (
          <button type="button" aria-expanded={iosSteps} onClick={() => setIosSteps((open) => !open)} className={buttonClass("primary", "md")}>
            Add to home screen
          </button>
        ) : null}
        {pass ? (
          <button
            type="button"
            onClick={saveImage}
            aria-busy={busy || undefined}
            className={buttonClass(way === "none" ? "primary" : "secondary", "md")}
          >
            {busy ? "Saving…" : "Save a picture of my pass"}
          </button>
        ) : null}
        <button type="button" onClick={() => setHidden(true)} className={buttonClass("quiet", "md")}>
          Not now
        </button>
      </div>

      {way === "ios" && iosSteps ? (
        <div className="mt-4 bg-surface-2 p-4 text-15">
          <ol className="flex flex-col gap-2">
            <li>
              <span className="mr-2 font-mono">01</span>Tap the Share button in Safari's toolbar.
            </li>
            <li>
              <span className="mr-2 font-mono">02</span>Choose <span className="font-medium">Add to Home Screen</span>, then{" "}
              <span className="font-medium">Add</span>.
            </li>
          </ol>
          <button type="button" onClick={() => markInstalled()} className={buttonClass("secondary", "sm", "mt-3")}>
            <DrawnCheck className="text-brand" />
            Done, it's on my home screen
          </button>
        </div>
      ) : null}

      <p className="mt-4 max-w-[56ch] text-13 text-muted-foreground">
        With no signal, the pass keeps showing its code: on the event day for up to 4 hours after it was last opened
        online, otherwise for about 15 minutes. Open it once on your way. After that, show the emailed copy (it works once) or go to the desk with photo ID.
        {pass ? " The picture holds your details for the desk, not an entrance code." : ""}
      </p>
      {note ? (
        <p role="status" className="mt-2 text-15 text-warning">
          {note}
        </p>
      ) : null}
    </section>
  );
}
