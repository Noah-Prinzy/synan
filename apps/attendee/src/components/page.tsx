import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import SiteHeader from "./site-header";
import SiteFooter from "./site-footer";
import TabBar from "./tab-bar";
import { ErrorBoundary } from "./error-boundary";
import { useOnline } from "./use-online";

/**
 * The page column (2026-12-02 redesign): left-aligned, 1440 wide at most, 16px gutters on a
 * phone, 32 from md, 56 from lg. Pages are no longer centred statements.
 */
export const COLUMN = "mx-auto w-full max-w-360 px-4 md:px-8 lg:px-14";
/** A panel: a tonal step from the ground (soft depth on light). */
export const PANEL = "bg-surface shadow-depth";

export function SkipLink() {
  return (
    <a
      href="#content"
      className="absolute top-0 left-[-9999px] z-50 bg-solid px-3 py-2 text-15 shadow-pop focus:top-4 focus:left-4"
    >
      Skip to content
    </a>
  );
}

function OfflineStrip() {
  const online = useOnline();
  if (online) return null;
  return (
    <p role="status" className={`${COLUMN} flex items-center gap-2 py-3 text-15`}>
      <span aria-hidden="true" className="font-mono text-warning">!</span>
      You're offline. Your pass still works; other pages show what was last loaded.
    </p>
  );
}

/**
 * The page frame: the top bar, the page, a quiet footer, and on a phone the bottom bar
 * (components/tab-bar.tsx). `bleed` lets a screen draw its own full-width parts; otherwise the
 * content sits in the column. `side` is the second column on a computer (lg and up: what helps
 * next, pinned beside the page); on a phone it follows the page, unless `sideOnPhone` is false.
 *
 * `over`, `onPhoto` and `action` are kept so older callers still compile; they no longer change
 * the frame.
 */
export function PageShell({
  children,
  bleed = false,
  side,
  sideOnPhone = true,
}: {
  children: ReactNode;
  bleed?: boolean;
  over?: boolean;
  onPhoto?: boolean;
  action?: ReactNode;
  side?: ReactNode;
  sideOnPhone?: boolean;
}) {
  const { pathname } = useLocation();
  return (
    <div className="flex min-h-dvh flex-col pb-(--tabbar-h) text-17 text-foreground">
      <SkipLink />
      <SiteHeader />
      <OfflineStrip />
      <main id="content" key={pathname} className="flex-1">
        <ErrorBoundary resetKey={pathname}>
          {bleed ? (
            children
          ) : side ? (
            <div className={`${COLUMN} lg:grid lg:grid-cols-[minmax(0,1fr)_25rem] lg:items-start lg:gap-14`}>
              <div className="min-w-0">{children}</div>
              <div className={`rise min-w-0 lg:sticky lg:top-24 lg:mt-10 ${sideOnPhone ? "mt-12" : "hidden lg:block"}`} style={{ ["--i" as string]: 3 }}>
                {side}
              </div>
            </div>
          ) : (
            <div className={COLUMN}>{children}</div>
          )}
        </ErrorBoundary>
      </main>
      <SiteFooter />
      <TabBar />
    </div>
  );
}

/**
 * A page's opening, left-aligned: an optional line above, the title, then the lede (`more`, and
 * any `children`), then the actions (`aside`). `hero` sets the title large (the home page and an
 * invitation). The parts rise once as the page opens (index.css, `rise`).
 */
export function PageHeader({
  label,
  title,
  more,
  children,
  aside,
  hero = false,
}: {
  label?: ReactNode;
  title: ReactNode;
  more?: ReactNode;
  children?: ReactNode;
  aside?: ReactNode;
  hero?: boolean;
}) {
  return (
    <div className={`rise flex max-w-200 flex-col items-start ${hero ? "pt-8 md:pt-14" : "pt-6 md:pt-10"}`}>
      {label ? <p className="mb-2 text-15 font-semibold text-muted-foreground">{label}</p> : null}
      <h1 className={`font-display font-semibold tracking-[-0.03em] leading-[1.04] wrap-anywhere ${hero ? "text-[2.75rem] md:text-[4.75rem]" : "text-40"}`}>
        {title}
      </h1>
      {more ? <p className="mt-3 max-w-[52ch] text-17 text-muted-foreground md:text-[1.125rem]">{more}</p> : null}
      {children ? <div className="mt-3 max-w-[52ch] text-17 text-muted-foreground">{children}</div> : null}
      {aside ? <div className="mt-6 flex flex-wrap items-center gap-2">{aside}</div> : null}
    </div>
  );
}

/**
 * A section of a page: its title, then its content on a tonal panel, held apart from the next
 * by space (no rules).
 */
export function Section({ label, children, id }: { label: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className="mt-10 scroll-mt-24 md:mt-12">
      <h2 id={id ? `${id}-title` : undefined} className="mb-4 font-display text-[1.5rem] leading-tight font-semibold tracking-[-0.02em]">
        {label}
      </h2>
      <div className={`${PANEL} p-5 md:p-6`}>{children}</div>
    </section>
  );
}

/** A panel: a tonal step, padded. */
export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`${PANEL} p-5 md:p-6 ${className}`}>{children}</section>;
}

/**
 * A form's main action. On a phone it stays on screen: it sticks to the foot of the screen,
 * just above the bottom bar (or on the keyboard while typing), for as long as its form is in
 * view. From md up it sits in the flow.
 */
export function StickyAction({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`sticky bottom-(--tabbar-h) z-30 -mx-5 flex flex-wrap items-center gap-3 bg-solid px-5 py-3 shadow-[0_-1px_0_var(--surface-3)] md:static md:mx-0 md:bg-transparent md:px-0 md:py-0 md:shadow-none ${className}`}
    >
      {children}
    </div>
  );
}

/** The heading over a group of rows on a page ("Coming up", "Programme"). */
export function RowsTitle({ id, children, className = "" }: { id?: string; children: ReactNode; className?: string }) {
  return (
    <h2 id={id} className={`mb-2 font-display text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] md:text-28 ${className}`}>
      {children}
    </h2>
  );
}
