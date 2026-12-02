import { useEffect } from "react";
import { Link } from "react-router-dom";
import { pageTitle } from "@synan/ui/brand";
import { buttonClass } from "@synan/ui/components";
import { PANEL, PageHeader, PageShell, RowsTitle } from "../components/page";
import { ErrorState, OfflineState, SkeletonCells } from "../components/states";
import { EventPicture, dateRange, pictureName } from "../components/event-picture";
import { Status } from "../components/icons";
import { getEvents, type EventSummary } from "../data/events";
import { dateParts, formatTime, relativeDays } from "../data/format";
import { now } from "../data/live";
import { useResource } from "../data/resource";
import { useSession } from "../data/auth";
import { getSpaceLeft, loadAgenda, type AgendaGroupItem } from "../data/agenda";
import { roomNow, useOccupancy } from "../data/occupancy";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The event the page leads with: what is on now, else the next to open. */
function Lead({ event, signedIn }: { event: EventSummary; signedIn: boolean }) {
  const live = event.state === "live";
  const doors = formatTime(event.startsAt, event.timezone);
  return (
    <section aria-labelledby="lead-title" className="grid gap-6 pt-4 md:pt-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-end lg:gap-12">
      <div className="rise aspect-16/10 overflow-hidden" style={{ viewTransitionName: pictureName(event.slug) }}>
        <EventPicture event={event} />
      </div>
      <div className="rise min-w-0" style={{ ["--i" as string]: 1 }}>
        {live ? (
          <Status tone="ok" icon="live">
            Live now
            {event.admittedShown ? (
              <>
                {" · "}
                <span className="font-mono">{event.admitted.toLocaleString("en-GB")}</span> inside
              </>
            ) : null}
          </Status>
        ) : (
          <Status tone="quiet">Opens {relativeDays(event.startsAt, now())}</Status>
        )}
        <h1 id="lead-title" className="mt-3 font-display text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.03em] wrap-break-word lg:text-[4.75rem]">
          {event.title}
        </h1>
        <p className="mt-3 max-w-[52ch] text-[1.125rem] text-muted-foreground">
          {event.venue}, {event.city} · {dateRange(event)}. Doors {live ? "opened" : "open"} at <span className="font-mono">{doors}</span>.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          {signedIn ? (
            <Link to="/pass" className={buttonClass("primary", "md", "min-h-12")}>
              Show my pass
            </Link>
          ) : null}
          <Link to={`/events/${event.slug}${live ? "#schedule" : ""}`} className={buttonClass(signedIn ? "secondary" : "primary", "md", "min-h-12")}>
            {live ? "Programme and rooms" : "See the event"}
          </Link>
        </div>
      </div>
    </section>
  );
}

/** One event as a row: the date large, the name and place, and when, in words. */
function EventRow({ event }: { event: EventSummary }) {
  const { day, month } = dateParts(event.startsAt, event.timezone);
  const live = event.state === "live";
  return (
    <li>
      <Link
        to={`/events/${event.slug}`}
        viewTransition
        className="-mx-3 grid grid-cols-[4rem_minmax(0,1fr)] gap-4 px-3 py-4 transition-colors duration-150 ease-standard hover:bg-surface-2 active:bg-surface-3 motion-reduce:transition-none md:grid-cols-[6rem_minmax(0,1fr)_11rem] md:items-center"
      >
        <span className="font-mono text-[1.875rem] leading-none tracking-[-0.03em]">
          {day}
          <span className="mt-1 block font-sans text-13 font-semibold tracking-normal text-muted-foreground">{month}</span>
        </span>
        <span className="min-w-0">
          <span className="block text-[1.1875rem] leading-snug font-semibold">{event.title}</span>
          <span className="mt-0.5 block text-15 text-muted-foreground">
            {event.venue} · {dateRange(event)}
            {live && event.admittedShown ? (
              <>
                {" · "}
                <span className="font-mono">{event.admitted.toLocaleString("en-GB")}</span> inside
              </>
            ) : null}
          </span>
        </span>
        <span className="col-start-2 md:col-start-3 md:text-right">
          {live ? (
            <Status tone="ok" icon="live" className="text-13 md:text-15">
              Live now
            </Status>
          ) : event.state === "closed" ? (
            <span className="text-15 font-semibold text-muted-foreground">Ended</span>
          ) : (
            <span className="text-15 font-semibold text-muted-foreground">{capital(relativeDays(event.startsAt, now()))}</span>
          )}
        </span>
      </Link>
    </li>
  );
}

function Rows({ id, title, events, first = false }: { id: string; title: string; events: EventSummary[]; first?: boolean }) {
  if (events.length === 0) return null;
  return (
    <section aria-labelledby={id} className={first ? "" : "mt-12"}>
      <RowsTitle id={id}>{title}</RowsTitle>
      <ul className="flex flex-col">
        {events.map((event) => (
          <EventRow key={event.slug} event={event} />
        ))}
      </ul>
    </section>
  );
}

const noAgenda: AgendaGroupItem[] = [];

/** Beside the list: your next session (signed in), or the way to your pass (signed out). */
function NextForYou({ signedIn }: { signedIn: boolean }) {
  const agenda = useResource(signedIn ? "agenda" : "agenda:signed-out", () => (signedIn ? loadAgenda() : noAgenda));
  const groups = agenda.status === "ready" ? agenda.data : noAgenda;
  const group = groups.find((item) => item.group === "NOW") ?? groups.find((item) => item.group === "NEXT");
  const next = group?.sessions[0];
  const occupancy = useOccupancy(next ? [next.eventId] : []);

  if (!signedIn) {
    return (
      <aside aria-labelledby="next-title" className={`${PANEL} p-5`}>
        <p id="next-title" className="text-15 font-semibold text-muted-foreground">
          Your pass
        </p>
        <p className="mt-1.5 text-[1.25rem] leading-snug font-semibold">Registered already?</p>
        <p className="mt-1 text-15 text-muted-foreground">Sign in with your email. No password: we send a link, and your pass opens.</p>
        <Link to={`/sign-in?next=${encodeURIComponent("/pass")}`} className={buttonClass("secondary", "md", "mt-4 min-h-12 w-full")}>
          Sign in
        </Link>
      </aside>
    );
  }
  if (!next || !group) return null;
  const space = getSpaceLeft(next, roomNow(occupancy(next.eventId), next.roomId));
  return (
    <aside aria-labelledby="next-title" className={`${PANEL} p-5`}>
      <p id="next-title" className="text-15 font-semibold text-muted-foreground">
        {group.group === "NOW" ? "On now for you" : "Next for you"}
      </p>
      <p className="mt-1.5 text-[1.25rem] leading-snug font-semibold">{next.title}</p>
      <p className="mt-1 text-15 text-muted-foreground">
        <span className="font-mono">{formatTime(next.startsAt, next.timezone)}</span> to{" "}
        <span className="font-mono">{formatTime(next.endsAt, next.timezone)}</span>
        {next.room ? ` · ${next.room}` : ""}
      </p>
      <p className="mt-2.5">
        <Status tone={space.tone === "destructive" ? "bad" : space.tone === "warning" ? "warn" : "ok"}>
          {space.tone === "muted" ? (space.count === null ? space.label : "Space in the room") : space.label}
        </Status>
      </p>
      <Link to="/agenda" className={buttonClass("secondary", "md", "mt-4 min-h-12 w-full")}>
        My agenda
      </Link>
    </aside>
  );
}

export default function Discover() {
  const session = useSession();
  const events = useResource("events", getEvents);

  useEffect(() => {
    document.title = pageTitle();
  }, []);

  if (events.status !== "ready") {
    return (
      <PageShell bleed>
        <h1 className="sr-only">Events</h1>
        {events.status === "loading" ? (
          <SkeletonCells count={3} />
        ) : events.status === "offline" ? (
          <OfflineState what="Events" onRetry={events.retry} />
        ) : (
          <ErrorState what="events" onRetry={events.retry} />
        )}
      </PageShell>
    );
  }

  const all = events.data;
  const live = all.filter((event) => event.state === "live");
  const upcoming = all.filter((event) => event.state === "upcoming");
  const closed = all.filter((event) => event.state === "closed");
  const lead = live[0] ?? upcoming[0] ?? null;
  const others = (list: EventSummary[]) => list.filter((event) => event !== lead);
  const signedIn = session !== null;

  return (
    <PageShell>
      {lead ? (
        <Lead event={lead} signedIn={signedIn} />
      ) : (
        <PageHeader hero title="Nothing is on right now." more="New events appear here as soon as organisers publish them." />
      )}

      <div className="mt-14 grid gap-12 md:mt-18 lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-start lg:gap-14">
        <div className="rise min-w-0" style={{ ["--i" as string]: 2 }}>
          <Rows id="also-on" title={lead?.state === "live" ? "Also on now" : "On now"} events={others(live)} first />
          <Rows id="coming-up" title="Coming up" events={others(upcoming)} first={others(live).length === 0} />
          <Rows id="ended" title="Ended" events={closed} first={others(live).length + others(upcoming).length === 0} />
          {all.length === 1 && lead ? (
            <p className="text-15 text-muted-foreground">No other events yet. New ones appear here as soon as organisers publish them.</p>
          ) : null}
        </div>
        <div className="rise min-w-0 lg:sticky lg:top-24" style={{ ["--i" as string]: 3 }}>
          <NextForYou signedIn={signedIn} />
        </div>
      </div>
    </PageShell>
  );
}
