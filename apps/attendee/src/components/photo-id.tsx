/**
 * "Bring photo ID" (owner's decision with D-42): at the wristband desk the clerk may ask for an ID
 * with the person's name and photo. Nothing about the ID is stored; the clerk only looks. A notice,
 * not an error: the warning signal on the icon and the heading only (signal colour never as a large
 * fill, docs/05 §3), on a plain panel.
 */
import { useId } from "react";
import { Icon } from "./icons";
import { PANEL } from "./page";

export const PHOTO_ID_TITLE = "Bring photo ID";
export const PHOTO_ID_BODY =
  "At the wristband desk you may be asked for an ID with your name and photo: a national ID, passport, driving licence, or a student or work ID. The name must match your registration.";

/** The full notice: a panel on "You're in." and above "Send my pass". */
export function PhotoIdNotice({ className = "", compact = false, level = 2 }: { className?: string; compact?: boolean; level?: 2 | 3 }) {
  const titleId = useId();
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <section aria-labelledby={titleId} className={`${PANEL} flex gap-3 ${compact ? "p-4" : "p-5 sm:p-6"} ${className}`}>
      <Icon name="id" size={compact ? 22 : 26} className="mt-0.5 text-warning" />
      <div className="min-w-0">
        <Heading id={titleId} className={`${compact ? "text-15" : "text-17"} font-medium text-warning`}>
          {PHOTO_ID_TITLE}
        </Heading>
        <p className={`mt-1 max-w-[56ch] ${compact ? "text-13" : "text-15"} leading-relaxed text-foreground`}>{PHOTO_ID_BODY}</p>
      </div>
    </section>
  );
}

/** One line under the pass details. */
export function PhotoIdLine({ className = "" }: { className?: string }) {
  return (
    <p className={`flex items-start gap-2 text-15 ${className}`}>
      <Icon name="id" size={20} className="mt-px text-warning" />
      <span>
        <span className="font-medium text-warning">{PHOTO_ID_TITLE}:</span>{" "}
        <span className="text-muted-foreground">the wristband desk may ask for an ID with your name and photo.</span>
      </span>
    </p>
  );
}
