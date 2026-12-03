/**
 * A3 success, "You're in." (docs/06 A3), in the approved layout (2026-12-02): left-aligned, the
 * statement then what to do next; on a computer the event sits in a side panel. Near the top, the
 * "Bring photo ID" notice (D-42). Then the prompt to save the pass for when there is no signal
 * (offline/save-pass.tsx).
 */
import { Link } from "react-router-dom";
import { buttonClass, RewardMoment } from "@synan/ui/components";
import { PANEL } from "../components/page";
import { PhotoIdNotice } from "../components/photo-id";
import type { EventSummary } from "../data/events";
import { formatLongDay, formatTime, zoneLabel } from "../data/format";
import { usePass } from "../data/pass";
import { SavePassPrompt } from "../offline/save-pass";

/** Signed in as the person who registered: their pass is on this device, so it can be saved now. */
function PromptWithPass() {
  const resource = usePass();
  return <SavePassPrompt pass={resource.status === "ready" ? resource.data : null} className="mt-6" />;
}

export function RegisterDone({
  event,
  slug,
  email,
  signedInAsThem,
  emailedLink,
}: {
  event: EventSummary;
  slug: string;
  email: string;
  signedInAsThem: boolean;
  /** Mock build only: stands in for the emailed link. */
  emailedLink: string | null;
}) {
  const primary = buttonClass("primary", "md");
  const secondary = buttonClass("secondary", "md");
  return (
    <div className="grid gap-10 pt-6 md:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] md:items-start md:gap-14 md:pt-10">
      <div className="max-w-160 min-w-0">
        <p className="text-15 font-medium text-muted-foreground">Registered for {event.title}</p>
        <h1 className="mt-1.5 font-display text-40 leading-[1.05] font-medium tracking-tight md:text-56">You're in.</h1>
        <p className="mt-3 text-15 font-medium text-success">
          <RewardMoment>Registered for {event.title}</RewardMoment>
        </p>

        {/* Owner's decision with D-42: so nobody is surprised at the desk. */}
        <PhotoIdNotice className="mt-8" />

        <section className={`${PANEL} mt-6 p-5 sm:p-6`} aria-labelledby="sent-title">
          <h2 id="sent-title" className="font-display text-28 leading-tight font-medium">
            {signedInAsThem ? "Your pass is ready." : "Your pass is on its way."}
          </h2>
          <p className="mt-3 max-w-[52ch] text-17 leading-relaxed text-muted-foreground">
            {signedInAsThem ? (
              <>A copy is also on its way to {email}. Show the pass when you arrive to collect your wristband.</>
            ) : (
              <>
                We've emailed a link to <span className="text-foreground">{email}</span>. Open it on your phone: it signs
                you in and opens your pass, which is what you show at the entrance.
              </>
            )}
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            {signedInAsThem ? (
              <Link to="/pass" className={primary}>
                Open my pass
              </Link>
            ) : emailedLink ? (
              <Link to={emailedLink} className={primary}>
                Open the emailed link
              </Link>
            ) : null}
            <Link to={`/events/${slug}`} className={secondary}>
              Back to the event
            </Link>
          </div>
          {!signedInAsThem ? (
            <p className="mt-5 max-w-[52ch] text-15 text-muted-foreground">
              Nothing after a few minutes? Check your spam folder, or{" "}
              <Link to={`/sign-in?email=${encodeURIComponent(email)}`} className="text-foreground underline underline-offset-4 hover:text-brand">
                send the link again
              </Link>
              .{emailedLink ? " (Mock build: no email is sent; the button above stands in for the link.)" : ""}
            </p>
          ) : null}
        </section>

        {signedInAsThem ? <PromptWithPass /> : <SavePassPrompt pass={null} className="mt-6" />}
      </div>

      <aside aria-label="About this registration" className="flex flex-col gap-4 md:sticky md:top-24">
        <div className={`${PANEL} p-5`}>
          <p className="text-13 text-muted-foreground">You're registered for</p>
          <p className="mt-1.5 font-display text-21 leading-tight font-medium">{event.title}</p>
          <p className="mt-2 text-15 text-muted-foreground">
            {formatLongDay(event.startsAt, event.timezone)} · doors <span className="font-mono">{formatTime(event.startsAt, event.timezone)}</span>
            <br />
            {event.venue}, {event.city}
          </p>
          <p className="mt-3 text-13 text-muted-foreground">Times are {zoneLabel(event.timezone, event.startsAt)}.</p>
        </div>
        <div className={`${PANEL} p-5`}>
          <h2 className="text-15 font-medium">What happens next</h2>
          <ol className="mt-3 flex flex-col gap-3 text-15 text-muted-foreground">
            {[
              "Open your pass from the emailed link. Nothing to print.",
              "Save it on your phone, so it opens with no signal.",
              "At the wristband desk, show the pass and read out the four-digit desk code on it (or show your photo ID) to collect your wristband. From then on, the wristband opens every door you're allowed through.",
            ].map((line, index) => (
              <li key={line} className="grid grid-cols-[1.75rem_minmax(0,1fr)]">
                <span className="font-mono text-foreground">{String(index + 1).padStart(2, "0")}</span>
                {line}
              </li>
            ))}
          </ol>
        </div>
      </aside>
    </div>
  );
}
