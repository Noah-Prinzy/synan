/**
 * D8 · Wristband desk `/desk` (docs/01 §3 desk clerk, §5.3 provisioning, §5.4 on-site fallback).
 *
 * A clerk at a venue entrance with a queue in front of them, on a tablet, a phone, or a laptop
 * with a USB band reader. One job, done fast and surely: find the person, then bind, rebind or
 * replace their band, or resend their pass. The clerk sees only the events they are assigned to
 * (a picker appears only when there is more than one) and the band stock at a glance.
 *
 * Layout: below 1024 one column — search, then the attendee in place of the results. From 1024
 * the results stay on the left and the attendee opens on the right. Every control a thumb needs
 * is at least 44px tall at every width.
 *
 * After every completed action the cursor goes back to the search, with the last name selected,
 * so typing the next name replaces it. Nothing is lost on a failure or while offline: the search
 * and the attendee stay on screen, and every step can be tried again.
 *
 * States: loading (session, events, stock), no assigned event, event not open or closed, empty
 * search, too short, no match, search failed, offline (banner; actions wait), each flow's own
 * refusals (unknown band, not in stock, bound to someone else, pass revoked or under review),
 * the second-factor prompt, and the reward after a completed action.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ScanLine, WifiOff } from "lucide-react";
import { Button, Field, Select, cn } from "@synan/ui/components";
import { SignalShape, formatNumber } from "@synan/ui/data";
import type { CommandEvent, DeskInventory, DeskRegistration } from "@synan/mock/command";
import { EmptyState, EventStateChip, GUTTER_X, LoadingState, Notice, PageHeader, useDocumentTitle, useResource, type Resource } from "../kit";
import { DEV_TOOLS } from "../live/backend";
import { useCommand } from "../live/context";
import { AttendeeCard } from "./attendee-card";
import { PhotoIdReminder, SearchField, SearchResults } from "./attendee-search";
import { useDeskSearch } from "./use-desk-search";
import { displayName, plural } from "./copy";
import { desk, deskIsMock } from "./desk-api";
import { DeskDevPanel } from "./dev-panel";
import { PassCamera } from "./pass-camera";
import { passQueryFromScan } from "./pass-code";
import { StepUpProvider } from "./step-up";
import { track, useOffline } from "./use-online";

/** Below this many bands in stock, the count turns amber and says to fetch a new box. */
const LOW_STOCK = 50;

export default function DeskScreen() {
  useDocumentTitle("Wristband desk");
  const { events, event, selectEvent } = useCommand();

  if (!events) return <LoadingState label="Opening your desk…" />;
  if (events.length === 0 || !event) {
    return (
      <EmptyState title="You are not assigned to a desk yet">
        <p>The desk shows the events you work. Ask your shift lead or an admin to assign you to an event's registration desk, then reload this page.</p>
      </EmptyState>
    );
  }
  return (
    <StepUpProvider>
      {/* A different event is a different desk: nothing carries over. */}
      <Desk key={event.id} event={event} events={events} onSelectEvent={selectEvent} />
    </StepUpProvider>
  );
}

function Desk({ event, events, onSelectEvent }: { event: CommandEvent; events: CommandEvent[]; onSelectEvent: (id: string) => void }) {
  const offline = useOffline();
  const readOnly = event.state === "closed" || event.state === "archived";
  const inventory = useResource(() => track(desk.inventory(event.id)), [event.id]);

  const [query, setQuery] = useState("");
  const { state: search, retry, patch, tooShort } = useDeskSearch(event.id, query);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [selected, setSelected] = useState<{ row: DeskRegistration; focusBand: boolean } | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchBlock = useRef<HTMLDivElement>(null);
  const listId = useId().replace(/:/g, "");
  const items = search.items ?? [];

  // New results: nothing highlighted until the clerk moves.
  useEffect(() => setActiveIndex(-1), [search.items]);

  // "Scan pass": the camera is open under the search; `fromScan` while the search is a scanned pass.
  const [cameraOpen, setCameraOpen] = useState(false);
  const [fromScan, setFromScan] = useState(false);

  const changeQuery = (next: string) => {
    // A QR reader that types like a keyboard sends the whole code: search for the pass it names.
    const scan = passQueryFromScan(next);
    if (scan.ok) return foundPass(scan.query);
    setQuery(next);
    setFromScan(false);
    enterEarly.current = false;
    // Typing a new name means the next person: close the one on screen.
    if (selected) setSelected(null);
  };

  // A pass was read: search for it and open the match as soon as it arrives.
  const foundPass = (reference: string) => {
    setCameraOpen(false);
    // The same pass again, its results already on screen: open it now (no new search will run).
    if (reference === query.trim() && current && search.items?.[0]) {
      setFromScan(true);
      return pick(search.items[0], true);
    }
    setQuery(reference);
    setFromScan(true);
    if (selected) setSelected(null);
    enterEarly.current = true;
  };

  const pick = (row: DeskRegistration, viaKeyboard: boolean) => {
    // A reader types like a keyboard: focus the band field when one is likely at hand.
    const finePointer = window.matchMedia("(pointer: fine)").matches;
    setSelected({ row, focusBand: viaKeyboard || finePointer });
    setActiveIndex(items.findIndex((item) => item.id === row.id));
  };

  // Enter pressed before the results caught up with the typing: open the first match once they do.
  const current = !search.loading && search.forQuery === query.trim();
  const enterEarly = useRef(false);
  useEffect(() => {
    if (!enterEarly.current || search.loading) return;
    if (search.error || search.forQuery !== query.trim()) {
      if (search.error) enterEarly.current = false;
      return;
    }
    enterEarly.current = false;
    const first = search.items?.[0];
    if (first) pick(first, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const backToSearch = useCallback(() => {
    setSelected(null);
    searchInput.current?.focus();
    searchInput.current?.select();
  }, []);

  const changed = useCallback(
    (row: DeskRegistration) => {
      patch(row);
      inventory.reload(true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [patch],
  );

  // Ready for the next person: the cursor in the search, the last name selected, so typing the
  // next name replaces it. On one column the search is brought into view too; the reward sits
  // just below it, under the name.
  const readyForNext = useCallback(() => {
    searchInput.current?.focus({ preventScroll: true });
    searchInput.current?.select();
    if (!wideNow()) searchBlock.current?.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
  }, []);

  const retryAll = () => {
    retry();
    inventory.reload(true);
  };

  return (
    <div className="pb-6">
      <PageHeader
        code="D8"
        title="Wristband desk"
        meta={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-foreground">{event.title}</span>
            <span aria-hidden="true">·</span>
            <span>{event.venue_name}</span>
            {event.state !== "live" ? <EventStateChip state={event.state} /> : null}
          </span>
        }
        actions={
          <>
            {events.length > 1 ? (
              <Field label="Event" className="w-full min-[480px]:w-60">
                <Select
                  options={events.map((e) => ({ value: e.id, label: e.title, meta: e.state === "live" ? "Live" : undefined }))}
                  value={event.id}
                  onChange={onSelectEvent}
                  listMinWidth={260}
                />
              </Field>
            ) : null}
            <StockCell inventory={inventory} />
          </>
        }
      />

      {offline ? <OfflineBanner onRetry={retryAll} /> : null}
      {readOnly ? (
        <div className={cn("pt-4", GUTTER_X)}>
          <Notice>This event is {event.state}. You can look people up, but bands cannot be bound or replaced, and passes are not sent.</Notice>
        </div>
      ) : event.state === "draft" ? (
        <div className={cn("pt-4", GUTTER_X)}>
          <Notice>This event is still a draft: nobody can register yet, so there is no one to find.</Notice>
        </div>
      ) : null}

      <div className="lg:grid lg:min-h-[calc(100dvh-16rem)] lg:grid-cols-12">
        <section aria-label="Find an attendee" className="min-w-0 lg:col-span-5 2xl:col-span-4">
          <div ref={searchBlock} role="search" className={cn("flex scroll-mt-14 flex-col gap-3 pt-5", GUTTER_X)}>
            <SearchField
              ref={searchInput}
              query={query}
              onQuery={changeQuery}
              items={items}
              activeIndex={activeIndex}
              onActiveIndex={setActiveIndex}
              onPick={(row) => pick(row, true)}
              listId={listId}
              expanded={items.length > 0 && !(selected && !wideNow())}
              current={current}
              onEnterEarly={() => {
                enterEarly.current = true;
              }}
            />
            {cameraOpen ? (
              <PassCamera
                onFound={foundPass}
                onClose={() => {
                  setCameraOpen(false);
                  searchInput.current?.focus();
                }}
              />
            ) : (
              <div>
                <Button type="button" variant="secondary" size="sm" onClick={() => setCameraOpen(true)}>
                  <ScanLine size={16} strokeWidth={1.5} aria-hidden="true" />
                  Scan pass
                </Button>
              </div>
            )}
            {/* On one column, an open attendee needs the room more than the reminder does. */}
            <PhotoIdReminder className={cn(selected && "max-lg:hidden")} />
          </div>

          {selected ? (
            // Below 1024 the attendee takes the results' place; a quiet way back to them.
            <div className={cn("pt-3 lg:hidden", GUTTER_X)}>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="pressable min-h-11 text-13 text-muted-foreground underline decoration-foreground/30 underline-offset-4 transition-colors duration-120 hover:text-foreground hover:decoration-brand motion-reduce:transition-none"
              >
                {items.length > 0 ? `Back to ${items.length} ${plural(items.length, "result")}` : "Back to the search"}
              </button>
            </div>
          ) : null}

          <div className={cn(selected && "max-lg:hidden")}>
            <SearchResults
              search={search}
              tooShort={tooShort}
              query={query}
              fromScan={fromScan}
              eventTitle={event.title}
              listId={listId}
              activeIndex={activeIndex}
              selectedId={selected?.row.id ?? null}
              onPick={(row) => pick(row, false)}
              onRetry={retry}
              onClear={() => changeQuery("")}
            />
          </div>
        </section>

        <section aria-label={selected ? displayName(selected.row) : "Attendee"} className={cn("min-w-0 max-lg:mt-2 lg:col-span-7 lg:mt-5 lg:mr-6 lg:self-start 2xl:col-span-8 2xl:mr-8", selected && "pb-2 lg:bg-surface lg:shadow-depth")}>
          {selected ? (
            <AttendeeCard
              key={selected.row.id}
              initial={selected.row}
              eventId={event.id}
              timeZone={event.timezone}
              readOnly={readOnly}
              offline={offline}
              focusBand={selected.focusBand}
              onClose={backToSearch}
              onChanged={changed}
              onCompleted={readyForNext}
            />
          ) : (
            <div className={cn("hidden pt-5 lg:block", GUTTER_X)}>
              <p className="text-12 text-muted-foreground">Attendee</p>
              <p className="mt-3 max-w-100 text-13 leading-relaxed text-muted-foreground">
                Choose someone from the results to see their pass and band. With a band reader, scan as soon as their name opens.
              </p>
            </div>
          )}
        </section>
      </div>

      {DEV_TOOLS && deskIsMock ? <DeskDevPanel onStockChanged={() => inventory.reload(true)} /> : null}
    </div>
  );
}

function wideNow(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(min-width: 64rem)").matches;
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Bands in the box, as a large mono numeral; amber when the box is running low. Under it, today's
 * work at this desk in words: only what happened, so a quiet morning reads "None handed out yet".
 */
function StockCell({ inventory }: { inventory: Resource<DeskInventory> & { reload: (quiet?: boolean) => void } }) {
  const stock = inventory.status === "ready" ? inventory.data.by_state.stock : null;
  const low = stock !== null && stock < LOW_STOCK;
  const today = inventory.status === "ready" ? inventory.data.today : null;
  const done = today
    ? [
        [today.bound, "bound"],
        [today.replaced, "replaced"],
        [today.resent, today.resent === 1 ? "pass resent" : "passes resent"],
      ].filter(([n]) => (n as number) > 0)
    : [];
  return (
    <div
      className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1 max-sm:w-full sm:grid-cols-1 sm:justify-items-end sm:text-right"
      role="group"
      aria-label="Band stock"
    >
      {inventory.status === "error" ? (
        <button type="button" onClick={() => inventory.reload()} className="min-h-11 text-left text-13 text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-brand sm:order-2">
          Stock not loaded · try again
        </button>
      ) : (
        <span className={cn("flex items-center gap-2 font-mono text-28 leading-none tabular-nums sm:order-2", low && "text-warning")} aria-live="polite">
          {low ? <SignalShape state="warn" /> : null}
          {stock === null ? <span className="text-muted-foreground">—</span> : formatNumber(stock)}
        </span>
      )}
      <span className="text-12 text-muted-foreground sm:order-1">Bands in stock</span>
      {/* Always one line under the number, so the header never changes height. */}
      <span className={cn("col-span-2 text-12 sm:order-3 sm:col-span-1", low ? "text-warning" : "text-muted-foreground")}>
        {low ? (
          "Running low: ask for a new box"
        ) : done.length === 0 ? (
          "None handed out yet today"
        ) : (
          <>
            Today{" "}
            {done.map(([n, words], i) => (
              <span key={words as string}>
                {i > 0 ? " · " : null}
                <span className="font-mono text-foreground tabular-nums">{n}</span> {words}
              </span>
            ))}
          </>
        )}
      </span>
    </div>
  );
}

function OfflineBanner({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="status" className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 bg-warning/10 py-2.5 text-13", GUTTER_X)}>
      <span className="flex min-w-0 flex-1 items-start gap-2 text-warning-on-tint">
        <WifiOff size={16} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span>
          <span className="font-medium">Offline.</span>{" "}
          <span className="text-foreground">Your search and the attendee stay on screen. Binding, replacing and resending wait for the connection.</span>
        </span>
      </span>
      <button
        type="button"
        onClick={onRetry}
        className="pressable min-h-11 bg-surface-2 px-3 text-13 font-medium hover:bg-surface-3"
      >
        Try again
      </button>
    </div>
  );
}
