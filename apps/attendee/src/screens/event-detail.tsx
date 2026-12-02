import { useEffect, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { BRAND, pageTitle } from "@synan/ui/brand";
import { MorphSkeleton, buttonClass } from "@synan/ui/components";
import { COLUMN, PANEL, PageShell, RowsTitle } from "../components/page";
import { Status } from "../components/icons";
import { ErrorState, OfflineState, StateBlock } from "../components/states";
import { EventPicture, dateRange, pictureName } from "../components/event-picture";
import { getEventDetail, type EventDetail as EventRecord } from "../data/events";
import { dayKey, formatLongDay, formatTime, relativeDays, zoneLabel } from "../data/format";
import { dataVersion, now } from "../data/live";
import { roomNow, useOccupancy, type OccupancyView } from "../data/occupancy";
import { useResource } from "../data/resource";
import { useSession } from "../data/auth";

const faq = [
  {
    q: "Do I need to print my pass?",
    a: "No. Your pass lives on your phone. Show it at the registration desk when you arrive to collect your wristband; from then on the wristband opens every door.",
  },
  {
    q: "What if I don't have a wristband yet?",
    a: "Go to any registration desk with your pass open. Staff bind a wristband to you and your pass updates straight away.",
  },
  {
    q: "Can I use my pass offline?",
    a: "Yes. Once it has loaded, the pass keeps working without a connection.",
  },
  {
    q: "Where do I get help at the venue?",
    a: `Ask anyone wearing a ${BRAND.name} lanyard, or go to the nearest registration desk.`,
  },
];

type Level = "ok" | "warn" | "stop";
const level = (pct: number): Level => (pct >= 100 ? "stop" : pct >= 85 ? "warn" : "ok");
const fill: Record<Level, string> = { ok: "bg-current", warn: "bg-warning", stop: "bg-destructive" };
/** How full, in words first; the figure is secondary. */
const roomWords = (pct: number) => (pct >= 100 ? "Full" : pct >= 85 ? "Nearly full" : pct >= 60 ? "Busy" : "Space");

/** A soft track, no rules: grows with transform, never width. */
function Track({ pct, className = "" }: { pct: number; className?: string }) {
  return (
    <span aria-hidden="true" className={`block h-1.5 overflow-hidden bg-surface-3 ${className}`}>
      <span className={`block h-full origin-left ${fill[level(pct)]}`} style={{ transform: `scaleX(${Math.min(1, pct / 100)})` }} />
    </span>
  );
}

/** Land on `#session-…` and `#schedule` links (React Router does not scroll to hashes). */
function useHashLanding(ready: boolean) {
  const { hash } = useLocation();
  useEffect(() => {
    if (!ready || !hash) return;
    const target = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (!target) return;
    target.scrollIntoView({ block: "start" });
    if (target.tabIndex < 0) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
  }, [ready, hash]);
}

/** What the visitor can do next, from their relation to the event. */
function callToAction(event: EventRecord, signedIn: boolean) {
  // Signed out, we cannot know whether this person registered: offer both doors.
  const membership = signedIn ? event.membership : "none";
  const status = event.closed
    ? "This event has ended"
    : membership === "checked-in"
      ? "You're checked in"
      : membership === "registered"
        ? "You're registered"
        : "Registration is open";
  const line = event.closed
    ? "Registration has closed."
    : membership === "none"
      ? "Register in three short steps and we'll email your pass. You collect a wristband when you arrive."
      : "Your pass is all you need at the entrance.";
  const cta =
    membership !== "none"
      ? { label: "View your pass", path: "/pass" }
      : event.closed
        ? { label: "Browse other events", path: "/" }
        : { label: "Register", path: `/events/${event.slug}/register` };
  return { membership, status, line, cta };
}

/** The rooms of the event with a live count, from its sessions. */
function liveRooms(event: EventRecord, view: OccupancyView | null) {
  const rooms = new Map<string, string>();
  for (const session of event.sessions) rooms.set(session.roomId, session.room);
  return [...rooms].flatMap(([id, name]) => {
    const room = roomNow(view, id);
    if (room.kind === "closed") return [];
    const pct = room.kind === "count" && room.capacity > 0 ? Math.round((room.occupancy / room.capacity) * 100) : null;
    return [{ id, name, pct }];
  });
}

/** "Rooms now": each room in words first (with an icon when it is filling), a bar, the figure. */
function RoomsNow({ rooms, onSite }: { rooms: ReturnType<typeof liveRooms>; onSite: number | null }) {
  return (
    <section aria-labelledby="rooms-title" className={`${PANEL} p-5`}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="rooms-title" className="font-display text-21 font-semibold">
          Rooms now
        </h2>
        {onSite !== null ? (
          <span className="text-15 text-muted-foreground">
            <span className="font-mono">{onSite.toLocaleString("en-GB")}</span> here now
          </span>
        ) : null}
      </div>
      <ul className="mt-2 flex flex-col">
        {rooms.map((room) => (
          <li key={room.id} className="py-2.5">
            <p className="flex items-baseline justify-between gap-4 text-17">
              <span className="min-w-0 truncate">{room.name}</span>
              {room.pct === null ? (
                <span className="text-15 text-muted-foreground">Open</span>
              ) : room.pct >= 85 ? (
                <Status tone={room.pct >= 100 ? "bad" : "warn"}>
                  {roomWords(room.pct)} · <span className="font-mono">{Math.min(room.pct, 100)}%</span>
                </Status>
              ) : (
                <span className="text-15 font-semibold">
                  {roomWords(room.pct)} · <span className="font-mono">{room.pct}%</span>
                </span>
              )}
            </p>
            {room.pct !== null ? <Track pct={room.pct} className="mt-2" /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A part of the page under the facts: its title, then its content, held apart by space. */
function Part({ id, title, children }: { id: string; title: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-12 scroll-mt-24 outline-none md:mt-16">
      <RowsTitle id={`${id}-title`} className="mb-4">
        {title}
      </RowsTitle>
      {children}
    </section>
  );
}

/** The programme as rows: the session on now lifted on a tonal step and saying "On now". */
function Programme({ event, occupancy }: { event: EventRecord; occupancy: OccupancyView | null }) {
  const live = event.state === "live";
  const at = now();
  const days = new Map<string, EventRecord["sessions"]>();
  for (const session of event.sessions) {
    const key = dayKey(session.startsIso, event.timezone);
    days.set(key, [...(days.get(key) ?? []), session]);
  }
  return (
    <div className="flex flex-col gap-8">
      {[...days.entries()].map(([key, sessions]) => (
        <div key={key}>
          <h3 className="mb-1 text-15 font-semibold text-muted-foreground">{formatLongDay(sessions[0]!.startsIso, event.timezone)}</h3>
          <ul className="flex flex-col">
            {sessions.map((session) => {
              const onNow = live && Date.parse(session.startsIso) <= at && at < Date.parse(session.endsIso);
              const room = roomNow(occupancy, session.roomId);
              const pct = room.kind === "count" && room.capacity > 0 ? Math.round((room.occupancy / room.capacity) * 100) : null;
              return (
                <li
                  key={session.id}
                  id={`session-${session.id}`}
                  className={`-mx-3 grid scroll-mt-24 grid-cols-[4.5rem_minmax(0,1fr)] gap-x-4 px-3 py-4 outline-none focus:bg-surface-2 ${onNow ? "bg-surface" : ""}`}
                >
                  <span className="font-mono text-15">
                    {session.startsAt}
                    <span className="block text-13 text-muted-foreground">–{session.endsAt}</span>
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[1.125rem] leading-snug font-semibold">{session.title}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-15 text-muted-foreground">
                      {session.room}
                      {onNow ? (
                        <Status tone="ok" icon="live">
                          On now
                        </Status>
                      ) : null}
                      {live && pct !== null && pct >= 85 ? (
                        <Status tone={pct >= 100 ? "bad" : "warn"}>
                          {roomWords(pct)} · <span className="font-mono">{Math.min(pct, 100)}%</span>
                        </Status>
                      ) : null}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className={`${COLUMN} flex flex-col gap-5 py-8`}>
      <MorphSkeleton variant="block" height="14rem" />
      <MorphSkeleton width="12rem" />
      <MorphSkeleton width="60%" height="4rem" />
    </div>
  );
}

export default function EventDetail() {
  const { slug } = useParams<{ slug?: string }>();
  const session = useSession();
  const resource = useResource(`event:${slug}:${dataVersion()}`, () => getEventDetail(slug));
  const ready = resource.status === "ready" && resource.data !== null;
  useHashLanding(ready);

  const event = resource.status === "ready" ? resource.data : null;
  // Polled while the page is open and visible, signed in or not.
  const occupancy = useOccupancy(event ? [event.id] : []);
  useEffect(() => {
    document.title = pageTitle(event?.title ?? "Event");
  }, [event]);

  if (resource.status !== "ready") {
    return (
      <PageShell bleed>
        {resource.status === "loading" ? (
          <DetailSkeleton />
        ) : resource.status === "offline" ? (
          <OfflineState what="This event" onRetry={resource.retry} />
        ) : (
          <ErrorState what="this event" onRetry={resource.retry} />
        )}
      </PageShell>
    );
  }

  if (!event) {
    return (
      <PageShell bleed>
        <StateBlock
          glyph="·"
          title="We can't find that event."
          action={
            <Link to="/" className={buttonClass("secondary", "md")}>
              Browse events
            </Link>
          }
        >
          It may have ended, or the link may be mistyped.
        </StateBlock>
      </PageShell>
    );
  }

  const live = event.state === "live";
  const view = occupancy(event.id);
  // People on site: the live poll's figure, else the event page's own; null when withheld (too few to show).
  const onSite = view ? view.onSite : event.admittedShown ? event.admitted : null;
  const pct = live && onSite !== null && event.capacity > 0 ? Math.round((onSite / event.capacity) * 100) : null;
  const rooms = live ? liveRooms(event, view) : [];
  const { membership, status, line, cta } = callToAction(event, session !== null);
  const [lead, ...rest] = event.description.split(/(?<=\.)\s+/);
  const hours = `${formatTime(event.startsAt, event.timezone)}–${formatTime(event.endsAt, event.timezone)}`;
  const action = (
    <Link to={cta.path} className={buttonClass("primary", "md", "min-h-12 w-full text-17")}>
      {cta.label}
    </Link>
  );

  return (
    <PageShell bleed>
      <div className={COLUMN}>
        <div className="rise mt-4 h-55 overflow-hidden md:mt-6 md:h-80" style={{ viewTransitionName: pictureName(event.slug) }}>
          <EventPicture event={event} />
        </div>

        <div className="mt-7 lg:grid lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-start lg:gap-14">
          <div className="min-w-0">
            <div className="rise" style={{ ["--i" as string]: 1 }}>
              {live ? (
                <Status tone="ok" icon="live">
                  Live now
                  {onSite !== null ? (
                    <>
                      {" · "}
                      <span className="font-mono">{onSite.toLocaleString("en-GB")}</span> inside
                    </>
                  ) : null}
                </Status>
              ) : event.closed ? (
                <Status tone="quiet">Ended</Status>
              ) : (
                <Status tone="quiet">Opens {relativeDays(event.startsAt, now())}</Status>
              )}
              <h1 id="event-title" className="mt-2 font-display text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.03em] wrap-break-word lg:text-[4.75rem]">
                {event.title}
              </h1>
            </div>
            <dl className="rise mt-5 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-17" style={{ ["--i" as string]: 2 }}>
              <dt className="text-muted-foreground">When</dt>
              <dd>
                {dateRange(event)}, <span className="font-mono">{hours}</span>
              </dd>
              <dt className="text-muted-foreground">Where</dt>
              <dd>
                {event.venue}, {event.city}
              </dd>
              {membership !== "none" ? (
                <>
                  <dt className="text-muted-foreground">You</dt>
                  <dd>
                    <Status tone="ok">{membership === "checked-in" ? "Checked in" : "Registered"}</Status>
                  </dd>
                </>
              ) : null}
              {pct !== null && onSite !== null ? (
                <>
                  <dt className="text-muted-foreground">Inside</dt>
                  <dd>
                    {pct >= 85 ? (
                      <Status tone={pct >= 100 ? "bad" : "warn"}>{roomWords(pct)}</Status>
                    ) : (
                      <span>{pct >= 60 ? "Busy right now" : "Room to move"}</span>
                    )}
                    <Track pct={pct} className="mt-2 max-w-55" />
                  </dd>
                </>
              ) : null}
            </dl>
            <p className="rise mt-5 max-w-[52ch] text-15 text-muted-foreground" style={{ ["--i" as string]: 2 }}>
              {line}
              {session === null && !event.closed ? (
                <>
                  {" "}
                  Already registered?{" "}
                  <Link to={`/sign-in?next=${encodeURIComponent("/pass")}`} className="text-foreground underline underline-offset-4 hover:text-brand">
                    Sign in to see your pass
                  </Link>
                </>
              ) : null}
            </p>

            <Part id="overview" title="About">
              <p className="max-w-[62ch] text-17 leading-relaxed">
                {lead}
                {rest.length > 0 ? <span className="text-muted-foreground"> {rest.join(" ")}</span> : null}
              </p>
            </Part>

            <Part id="schedule" title={live ? "Today's programme" : "Programme"}>
              <p className="-mt-2 mb-3 text-15 text-muted-foreground">All times are {zoneLabel(event.timezone, event.startsAt)}.</p>
              <Programme event={event} occupancy={view} />
            </Part>

            <Part id="venue" title={event.venue}>
              <dl className="grid max-w-xl grid-cols-[7rem_minmax(0,1fr)] gap-x-6 gap-y-3 text-17">
                <dt className="text-muted-foreground">City</dt>
                <dd>{event.city}</dd>
                <dt className="text-muted-foreground">Local time</dt>
                <dd>{zoneLabel(event.timezone, event.startsAt)}</dd>
                <dt className="text-muted-foreground">Doors</dt>
                <dd>
                  <span className="font-mono">{formatTime(event.startsAt, event.timezone)}</span>, {formatLongDay(event.startsAt, event.timezone)}
                </dd>
              </dl>
              <p className="mt-5 max-w-[60ch] text-15 leading-relaxed text-muted-foreground">
                Follow the signs from the main entrance. Show your pass at the entrance; staff will direct you from there.
              </p>
            </Part>

            <Part id="faq" title="Questions">
              <div className="flex max-w-3xl flex-col gap-2">
                {faq.map((item) => (
                  <details key={item.q} className={`group ${PANEL}`}>
                    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 text-17">
                      {item.q}
                      <span aria-hidden="true" className="text-muted-foreground transition-transform duration-150 ease-standard group-open:rotate-45 motion-reduce:transition-none">
                        +
                      </span>
                    </summary>
                    <p className="max-w-[62ch] px-5 pb-5 text-15 leading-relaxed text-muted-foreground">{item.a}</p>
                  </details>
                ))}
              </div>
            </Part>
          </div>

          <div className="rise mt-12 flex flex-col gap-4 lg:sticky lg:top-24 lg:mt-0" style={{ ["--i" as string]: 3 }}>
            <section aria-label="Your next step" className={`${PANEL} hidden p-5 lg:block`}>
              <p className="mb-3 text-15 font-semibold">{status}</p>
              {action}
              {membership !== "none" ? <p className="mt-2 text-15 text-muted-foreground">Your pass is all you need at the entrance.</p> : null}
            </section>
            {rooms.length > 0 ? <RoomsNow rooms={rooms} onSite={onSite} /> : null}
          </div>
        </div>
      </div>

      {/* On a phone and a tablet the main action stays on screen, just above the bottom bar. */}
      <div className="sticky bottom-(--tabbar-h) z-30 mt-12 bg-solid px-4 py-3 shadow-[0_-1px_0_var(--surface-3)] md:px-8 lg:hidden">{action}</div>
    </PageShell>
  );
}
