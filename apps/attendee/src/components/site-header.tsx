import { NavLink, Link } from "react-router-dom";
import { BRAND, Wordmark } from "@synan/ui/brand";
import { buttonClass } from "@synan/ui/components";
import { useSession } from "../data/auth";

/**
 * The four places (2026-12-02 redesign). The top bar names them from md up; on a phone the
 * bottom bar (components/tab-bar.tsx) carries the same four with an icon each.
 */
export const mainLinks = [
  { to: "/", label: "Events", icon: "events" },
  { to: "/pass", label: "My pass", icon: "pass" },
  { to: "/agenda", label: "Agenda", icon: "agenda" },
  { to: "/notifications", label: "Updates", icon: "updates" },
] as const;

/** "Amara Okafor" → "AO"; an email → its first letter. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/**
 * The one top bar: the wordmark, the four places (from md up), and one action: Sign in, or the
 * holder's initials (their account). It stays at the top of the screen on an opaque ground.
 * There is no phone menu any more: the bottom bar replaces it.
 *
 * `over`, `onPhoto` and `action` are accepted for older callers and no longer change the bar
 * (the event page no longer lays the bar over its picture).
 */
export default function SiteHeader(_props: { over?: boolean; onPhoto?: boolean; action?: unknown } = {}) {
  const session = useSession();
  const holder = session ? session.name || session.email : "";

  return (
    <header className="sticky top-0 z-40 bg-background">
      <div className="mx-auto flex h-16 w-full max-w-360 items-center gap-2 px-4 md:px-8 lg:px-14">
        <Link to="/" aria-label={`${BRAND.name} home`} className="flex min-h-11 items-center text-21 text-foreground">
          <Wordmark small />
        </Link>

        <nav aria-label="Main" className="ml-auto hidden gap-1 md:flex">
          {mainLinks.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) =>
                `inline-flex min-h-11 items-center px-3.5 text-15 transition-colors duration-150 ease-standard motion-reduce:transition-none ${
                  isActive ? "font-semibold text-foreground shadow-[inset_0_-2px_0_var(--brand)]" : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center md:ml-4">
          {session ? (
            <Link
              to="/account"
              className="grid size-11 place-items-center bg-surface-2 text-13 font-bold transition-colors duration-150 ease-standard hover:bg-surface-3 motion-reduce:transition-none"
            >
              <span aria-hidden="true">{initials(holder)}</span>
              <span className="sr-only">Your account, {holder}</span>
            </Link>
          ) : (
            <Link to="/sign-in" className={buttonClass("secondary", "sm", "min-h-11 text-15")}>
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
