import { useEffect } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useTyping } from "@synan/ui/mobile";
import { Icon } from "./icons";
import { mainLinks } from "./site-header";

/** Pages that are a single task on their own: no bottom bar (signing in, a staff link). */
const HIDDEN_ON = ["/sign-in", "/verify", "/auth/verify", "/staff/activate"];

/** True where the bottom bar belongs (phones only; CSS hides it from md up). */
export function useTabBarVisible(): boolean {
  const { pathname } = useLocation();
  return !HIDDEN_ON.includes(pathname);
}

/**
 * The phone's bottom bar (2026-12-02 redesign): Events, My pass, Agenda, Updates, so the pass is
 * one tap from anywhere. It replaces the old menu sheet and the separate My pass bar. While a
 * field has focus the on-screen keyboard is up: the bar steps aside so the form's own action
 * sits on the keyboard. It publishes its height as --tabbar-h (index.css) so a page's sticky
 * action can sit just above it.
 */
export default function TabBar() {
  const visible = useTabBarVisible();
  const typing = useTyping();
  const shown = visible && !typing;

  useEffect(() => {
    const root = document.documentElement;
    if (shown) root.setAttribute("data-tabbar", "");
    else root.removeAttribute("data-tabbar");
    return () => root.removeAttribute("data-tabbar");
  }, [shown]);

  if (!shown) return null;
  return (
    <nav
      aria-label="Sections"
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 bg-solid pb-[env(safe-area-inset-bottom)] shadow-[0_-1px_0_var(--surface-3)] md:hidden"
    >
      {mainLinks.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.to === "/"}
          className={({ isActive }) =>
            `group flex min-h-15 flex-col items-center justify-center gap-0.5 text-13 font-semibold transition-[color,transform] duration-100 ease-standard active:scale-[0.97] motion-reduce:transition-none ${
              isActive ? "text-foreground" : "text-muted-foreground"
            }`
          }
        >
          {({ isActive }) => (
            <>
              <Icon name={item.icon} size={22} className={isActive ? "text-brand" : ""} />
              {item.label}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
