/**
 * An honest placeholder: which screen this is, that it is coming, what it will offer and where
 * to go meanwhile. No mock data dressed up as a screen.
 */
import { Link } from "react-router-dom";
import { GUTTER_X, PageHeader, linkClass } from "../kit";
import { SCREENS, type ScreenId } from "../routes";

/** The shared page header (kit PageHeader); `children` sit on the right as actions. */
export function ScreenHeader({ code, title, children }: { code: string; title: string; children?: React.ReactNode }) {
  return <PageHeader code={code} title={title} actions={children} />;
}

/**
 * What an operator reads on a screen that is not built yet: what it will offer, in plain words,
 * and where the same work can be done today. Never routes, endpoints or spec references: those
 * belong in `routes.ts` and docs/06, not in front of an operator.
 */
const COMING: Partial<Record<ScreenId, { will: string; meanwhile: string; to: string; label: string }>> = {
  reports: {
    will: "Every report across your events in one place, ready to download.",
    meanwhile: "Each event has its own reports and a one-page summary with downloads.",
    to: "/events",
    label: "Open an event",
  },
  eventReport: {
    will: "Charts for one event: entries, rooms, gates and alerts over time.",
    meanwhile: "The event's summary page already has its figures and the Excel workbook.",
    to: "/events",
    label: "Open an event",
  },
  settings: {
    will: "Your organisation's details, email, connections to other services, data retention and the audit log.",
    meanwhile: "An event's own settings (time zone, capacity, retention) are on its Settings tab.",
    to: "/events",
    label: "Open an event",
  },
};

export function Placeholder({ id }: { id: ScreenId }) {
  const screen = SCREENS[id];
  const coming = COMING[id];
  return (
    <div className="min-h-full pb-8">
      <PageHeader code={screen.code} title={screen.title} meta="Coming soon." />
      <div className={`flex max-w-160 flex-col gap-3 py-6 text-13 ${GUTTER_X}`}>
        {coming ? (
          <>
            <p>{coming.will}</p>
            <p className="text-muted-foreground">{coming.meanwhile}</p>
          </>
        ) : (
          <p>This page is not ready yet.</p>
        )}
        <p className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
          {coming ? (
            <Link to={coming.to} className={linkClass}>
              {coming.label}
            </Link>
          ) : null}
          <Link to="/" className={linkClass}>
            Back to the Command Center
          </Link>
        </p>
      </div>
    </div>
  );
}

export function NotFound() {
  return (
    <div className="min-h-full">
      <PageHeader
        code="404"
        title="No such screen"
        meta={
          <>
            This address is not an Admin Command route.{" "}
            <Link to="/" className={linkClass}>
              Go to the Command Center
            </Link>
            .
          </>
        }
      />
    </div>
  );
}

/** Outside the shell: sign-in and first run have no chrome. */
export function Standalone({ id }: { id: ScreenId }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-background p-6 text-13 text-foreground">
      <div className="w-full max-w-120 bg-surface shadow-depth">
        <Placeholder id={id} />
      </div>
    </div>
  );
}
