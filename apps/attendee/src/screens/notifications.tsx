import { pageTitle } from "@synan/ui/brand";
import { useEffect } from "react";
import { getNotifications, loadNotifications, markAllRead, type Notification } from "../data/notifications";
import { useDataVersion } from "../data/live";
import { useResource } from "../data/resource";
import { usePass } from "../data/pass";
import { PANEL, PageHeader, PageShell } from "../components/page";
import { buttonClass } from "@synan/ui/components";
import { ErrorState, OfflineState, SkeletonCells, StateBlock } from "../components/states";

/** In the event's own time zone, like every time on the portal. */
function formatDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(new Date(iso));
}

/** Every kind gets a glyph and a word, so the kind never relies on colour (docs/05 §1.9). */
const kindLabel: Record<Notification["kind"], { glyph: string; label: string }> = {
  pass: { glyph: "▤", label: "Your pass" },
  session: { glyph: "◷", label: "Schedule" },
  capacity: { glyph: "▲", label: "Room capacity" },
  event: { glyph: "◇", label: "Event news" },
  security: { glyph: "!", label: "Safety" },
};

function NotificationRow({ notification, timeZone }: { notification: Notification; timeZone: string }) {
  const unread = !notification.read;
  const kind = kindLabel[notification.kind];
  return (
    <li className={`-mx-3 grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-4 px-3 py-4 sm:grid-cols-[9rem_minmax(0,1fr)] ${unread ? PANEL : ""}`}>
      <p className="font-mono text-15 text-muted-foreground">
        <time dateTime={notification.at}>{formatDate(notification.at, timeZone)}</time>
      </p>
      <div className="min-w-0">
        <p className={`flex flex-wrap items-center gap-x-2.5 text-[1.125rem] leading-snug ${unread ? "font-semibold" : "font-medium"}`}>
          {notification.title}
          {unread ? <span className="bg-action px-1.5 py-0.5 font-sans text-12 font-semibold text-action-foreground">New</span> : null}
        </p>
        <p className="mt-1 max-w-[62ch] text-15 text-muted-foreground">{notification.body}</p>
        <p className="mt-1.5 text-13 font-medium text-muted-foreground">
          <span aria-hidden="true" className="mr-1.5 font-mono">
            {kind.glyph}
          </span>
          {kind.label}
        </p>
      </div>
    </li>
  );
}

export default function Notifications() {
  useEffect(() => {
    document.title = pageTitle("Updates");
  }, []);

  // Load once (the screen's loading/error/offline states); afterwards read live, so
  // "Mark all read" updates in place without a reload.
  useDataVersion();
  const notifications = useResource("notifications", loadNotifications);
  const list = notifications.status === "ready" ? getNotifications() : [];
  const unread = list.filter((item) => !item.read).length;
  // Times read in the event's zone; without a pass on this device, in the device's own zone.
  const pass = usePass();
  const timeZone = pass.status === "ready" ? pass.data.event.timezone : Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <PageShell>
      <PageHeader
        title="Updates"
        more={
          unread > 0 ? (
            <>
              Messages from the organisers and the venue. <span className="font-mono">{unread}</span> new.
            </>
          ) : (
            "Messages from the organisers and the venue. We only message you when it matters."
          )
        }
        aside={
          unread > 0 ? (
            <button
              type="button"
              onClick={() => void markAllRead()}
              className={buttonClass("secondary", "md")}
            >
              Mark all read
            </button>
          ) : undefined
        }
      />

      {notifications.status === "loading" ? (
        <SkeletonCells count={2} />
      ) : notifications.status === "offline" ? (
        <OfflineState what="Your updates" onRetry={notifications.retry} />
      ) : notifications.status === "error" ? (
        <ErrorState what="your updates" onRetry={notifications.retry} />
      ) : list.length === 0 ? (
        <StateBlock glyph="·" title="Nothing yet.">
          We'll only message you when it matters.
        </StateBlock>
      ) : (
        <ul className="rise mt-8 flex max-w-3xl flex-col gap-1" style={{ ["--i" as string]: 1 }}>
          {list.map((notification) => (
            <NotificationRow key={notification.id} notification={notification} timeZone={timeZone} />
          ))}
        </ul>
      )}
    </PageShell>
  );
}
