/**
 * The selected event is the global context of every admin screen (docs/06 §2.2).
 * One store, opened for that event; the chrome (live pill, alert notice, status bar)
 * and D1 read from it.
 *
 * The events offered are the ones the signed-in user may work (a desk clerk sees only the
 * events they are assigned to), and the live store opens only for a role that watches.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSession } from "../access/session";
import { api, connect, mode } from "./backend";
import { CommandStore } from "./store";
import type { CommandEvent, OperatorContext } from "./transport";

export const store = new CommandStore(api, connect);

const EVENT_KEY_PREFIX = "synan.admin.event";
const eventKeyFor = (owner: string | null) => (owner && owner !== "mock" ? `${EVENT_KEY_PREFIX}:${owner}` : EVENT_KEY_PREFIX);

function readStoredEvent(owner: string | null): string | null {
  if (owner === null) return null;
  try {
    return window.localStorage.getItem(eventKeyFor(owner));
  } catch {
    return null;
  }
}

function writeStoredEvent(owner: string | null, id: string): void {
  if (owner === null) return;
  try {
    window.localStorage.setItem(eventKeyFor(owner), id);
  } catch {
    /* storage unavailable: the choice lasts for this page only */
  }
}

interface CommandContextValue {
  store: CommandStore;
  /** The events this user may work (all of them for an operator). */
  events: CommandEvent[] | null;
  event: CommandEvent | null;
  selectEvent: (id: string) => void;
  /** Fetch the event list again (after an event is published, closed or renamed). */
  refreshEvents: () => Promise<void>;
  operator: OperatorContext | null;
}

const CommandContext = createContext<CommandContextValue | null>(null);

export function CommandProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const operator = session.user;
  const scope = session.eventScope;
  const watches = session.can("live.view");

  // The mock: once, at start. The real API: per signed-in person (none before sign-in; another
  // person's list and last-chosen event never linger after a sign-out), and an empty list rather
  // than a spinner on failure.
  const listFor = mode === "api" ? (operator?.id ?? null) : "mock";
  const [all, setAll] = useState<CommandEvent[] | null>(null);
  const [selected, setSelected] = useState<string | null>(() => readStoredEvent(listFor));

  useEffect(() => {
    setSelected(readStoredEvent(listFor));
    if (listFor === null) {
      setAll(null);
      return;
    }
    let cancelled = false;
    api.events().then(
      (list) => !cancelled && setAll(list),
      () => !cancelled && mode === "api" && setAll([]),
    );
    return () => {
      cancelled = true;
    };
  }, [listFor]);

  const events = useMemo(() => (all && scope ? all.filter((e) => scope.has(e.id)) : all), [all, scope]);

  const event = useMemo(() => {
    if (!events) return null;
    return (
      events.find((e) => e.id === selected) ??
      events.find((e) => e.state === "live") ??
      events[0] ??
      null
    );
  }, [events, selected]);

  useEffect(() => {
    if (event && watches) void store.open(event);
    else {
      store.close();
      store.load.set({ status: "idle" });
    }
  }, [event, watches]);

  const refreshEvents = useCallback(async () => {
    const list = await api.events();
    setAll(list);
  }, []);

  const selectEvent = useCallback(
    (id: string) => {
      writeStoredEvent(listFor, id);
      setSelected(id);
    },
    [listFor],
  );

  const value = useMemo(
    () => ({ store, events, event, selectEvent, refreshEvents, operator }),
    [events, event, selectEvent, refreshEvents, operator],
  );
  return <CommandContext.Provider value={value}>{children}</CommandContext.Provider>;
}

export function useCommand(): CommandContextValue {
  const value = useContext(CommandContext);
  if (!value) throw new Error("useCommand outside CommandProvider");
  return value;
}

/** The venue's time zone: every clock and timestamp on the surface is venue-local. */
export function useTimeZone(): string {
  const { event } = useCommand();
  return event?.timezone ?? "Africa/Kampala";
}
