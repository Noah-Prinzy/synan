import { useEffect } from "react";
import { Link } from "react-router-dom";
import { pageTitle } from "@synan/ui/brand";
import { buttonClass } from "@synan/ui/components";
import { loadAgenda, getSpaceLeft, type AgendaGroupItem, type AgendaSession } from "../data/agenda";
import { dayKey, formatLongDay, formatTime } from "../data/format";
import { now } from "../data/live";
import { roomNow, useOccupancy, type OccupancyView } from "../data/occupancy";
import { useResource } from "../data/resource";
import { PANEL, PageHeader, PageShell, RowsTitle } from "../components/page";
import { Status } from "../components/icons";
import { ErrorState, OfflineState, SkeletonCells, StateBlock } from "../components/states";

const groupLabel: Record<AgendaGroupItem["group"], string> = {
  NOW: "Now",
  NEXT: "Next",
  LATER: "Later",
  EARLIER: "Earlier",
};

export default function Agenda() {
  useEffect(() => {
    document.title = pageTitle("Agenda");
  }, []);

  const agenda = useResource("agenda", loadAgenda);
  // Live room counts for the events still ahead (an ended session shows none).
  const eventIds =
    agenda.status === "ready"
      ? agenda.data.filter((group) => group.group !== "EARLIER").flatMap((group) => group.sessions.map((session) => session.eventId))
      : [];
  const occupancy = useOccupancy(eventIds);

  return (
    <PageShell side={agenda.status === "ready" ? <UpNext groups={agenda.data} occupancy={occupancy} /> : undefined} sideOnPhone={false}>
      <PageHeader title="My agenda" more="The sessions on your pass, in each event's local time. Select one to see it in the programme." />

      {agenda.status === "loading" ? (
        <SkeletonCells count={3} />
      ) : agenda.status === "offline" ? (
        <OfflineState what="Your agenda" onRetry={agenda.retry} />
      ) : agenda.status === "error" ? (
        <ErrorState what="your agenda" onRetry={agenda.retry} />
      ) : agenda.data.length === 0 ? (
        <StateBlock
          glyph="·"
          title="Nothing on your agenda yet."
          action={
            <Link to="/" className={buttonClass("secondary", "md")}>
              Browse events
            </Link>
          }
        >
          Sessions appear here once you're registered for an event.
        </StateBlock>
      ) : (
        agenda.data.map((group, index) => <AgendaGroup key={group.group} group={group} index={index} occupancy={occupancy} />)
      )}
    </PageShell>
  );
}

function AgendaGroup({
  group,
  index,
  occupancy,
}: {
  group: AgendaGroupItem;
  index: number;
  occupancy: (eventId: string) => OccupancyView | null;
}) {
  const isNow = group.group === "NOW";
  const earlier = group.group === "EARLIER";
  const today = group.sessions[0] ? dayKey(new Date(now()).toISOString(), group.sessions[0].timezone) : "";
  let lastDay = "";
  return (
    <section aria-labelledby={`agenda-${group.group}`} className="rise mt-10 max-w-3xl md:mt-12" style={{ ["--i" as string]: Math.min(index + 1, 3) }}>
      <RowsTitle id={`agenda-${group.group}`}>{groupLabel[group.group]}</RowsTitle>
        <ul className="flex flex-col">
          {group.sessions.map((session) => {
            const dayChanged = session.day !== lastDay;
            lastDay = session.day;
            return (
              <li key={session.id}>
                {dayChanged && session.day !== today ? (
                  <p className="pt-5 pb-1 text-15 font-semibold text-muted-foreground">
                    {formatLongDay(session.startsAt, session.timezone)}
                  </p>
                ) : null}
                <AgendaRow session={session} isNow={isNow} muted={earlier} occupancy={occupancy(session.eventId)} />
              </li>
            );
          })}
        </ul>
    </section>
  );
}

function AgendaRow({
  session,
  isNow,
  muted,
  occupancy,
}: {
  session: AgendaSession;
  isNow: boolean;
  muted: boolean;
  occupancy: OccupancyView | null;
}) {
  const spaceLeft = getSpaceLeft(session, roomNow(occupancy, session.roomId));
  return (
    <Link
      to={`/events/${session.eventSlug}#session-${session.id}`}
      className={`-mx-3 grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-4 px-3 py-4 transition-colors duration-150 ease-standard hover:bg-surface-2 active:bg-surface-3 motion-reduce:transition-none ${
        isNow ? "bg-surface" : ""
      }`}
    >
      <p className={`font-mono text-15 ${muted ? "text-muted-foreground" : ""}`}>
        {formatTime(session.startsAt, session.timezone)}
        <span className="block text-13 text-muted-foreground">–{formatTime(session.endsAt, session.timezone)}</span>
      </p>
      <div className="min-w-0">
        <p className={`text-[1.125rem] leading-snug font-semibold ${muted ? "text-muted-foreground" : ""}`}>{session.title}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-15 text-muted-foreground">
          {session.room ? <span>{session.room}</span> : null}
          {muted ? (
            <span>Ended</span>
          ) : (
            <>
              {isNow ? (
                <Status tone="ok" icon="live">
                  On now
                </Status>
              ) : null}
              <SpaceWords space={spaceLeft} />
            </>
          )}
        </p>
      </div>
    </Link>
  );
}

/** Room fullness: a word, with an icon when it matters (never colour alone). */
function SpaceWords({ space }: { space: ReturnType<typeof getSpaceLeft> }) {
  if (space.tone === "destructive") return <Status tone="bad">{space.label}</Status>;
  if (space.tone === "warning") return <Status tone="warn">{space.label}</Status>;
  return <span>{space.label}</span>;
}

/** Beside the agenda on a computer: the session on now or next, with where it is. */
function UpNext({ groups, occupancy }: { groups: AgendaGroupItem[]; occupancy: (eventId: string) => OccupancyView | null }) {
  const group = groups.find((item) => item.group === "NOW") ?? groups.find((item) => item.group === "NEXT");
  const session = group?.sessions[0];
  if (!group || !session) return null;
  const minutes = Math.max(0, Math.round((Date.parse(session.startsAt) - now()) / 60_000));
  const space = getSpaceLeft(session, roomNow(occupancy(session.eventId), session.roomId));
  return (
    <aside aria-labelledby="up-next-title" className={`${PANEL} p-5`}>
      <p id="up-next-title" className="text-15 font-semibold text-muted-foreground">
        {group.group === "NOW" ? (
          "On now"
        ) : minutes < 120 ? (
          <>
            Up next, in <span className="font-mono">{minutes}</span> min
          </>
        ) : (
          <>Up next, {formatLongDay(session.startsAt, session.timezone)}</>
        )}
      </p>
      <p className="mt-1.5 text-[1.25rem] leading-snug font-semibold">{session.title}</p>
      <p className="mt-1 text-15 text-muted-foreground">
        <span className="font-mono">{formatTime(session.startsAt, session.timezone)}</span>
        {session.room ? ` · ${session.room}` : ""} · {session.eventTitle}
      </p>
      <p className="mt-2.5 text-15">
        <SpaceWords space={space} />
      </p>
      <Link to={`/events/${session.eventSlug}#session-${session.id}`} className={`${buttonClass("secondary", "md", "mt-4 min-h-12 w-full")}`}>
        See it in the programme
      </Link>
    </aside>
  );
}
