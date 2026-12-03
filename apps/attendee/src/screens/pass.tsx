import { pageTitle } from "@synan/ui/brand";
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { COLUMN, PANEL, PageShell } from "../components/page";
import { Icon, type IconName } from "../components/icons";
import { ErrorState, SkeletonCells } from "../components/states";
import { useOnline } from "../components/use-online";
import {
  emailPassCopy,
  getCodes,
  initialCodes,
  passChoices,
  selectPass,
  tierLabel,
  usePass,
  watchPass,
  type CredentialState,
  type Pass,
  type PassChoice,
  type PortalCodeBatch,
} from "../data/pass";
import { formatDay, formatTime } from "../data/format";
import { useNow } from "../data/live";
import { codeState, shouldUpgradeForEventDay, type CodeState } from "../offline/codes";
import { ActionButton, DrawnCheck, buttonClass } from "@synan/ui/components";
import { PhotoIdLine } from "../components/photo-id";
import { useDeskRequest } from "./desk-request";
import { useDevicePreference, useWakeLock } from "@synan/ui/mobile";

/** Real API only, and rare: someone signed in with no pass issued. */
const NoPass = lazy(() => import("./no-pass"));
/** The save prompt and its picture-maker load after the code: they never hold up the pass (docs/02 §9 budget). */
const SavePassPrompt = lazy(() => import("../offline/save-pass").then((module) => ({ default: module.SavePassPrompt })));
/** The desk code block and sheet (and their SHA-256 implementation) load after the QR code (precached offline by sw.js). */
const DeskCodeBlock = lazy(() => import("./desk-code").then((module) => ({ default: module.DeskCodeBlock })));
const DeskCodeSheet = lazy(() => import("./desk-code").then((module) => ({ default: module.DeskCodeSheet })));

/**
 * The state as a word and a sign, never colour alone (approved layout, 2026-12-02). The
 * credential state itself is also shown verbatim beside it (docs/06 A4).
 */
const statusFor: Record<CredentialState, { words: string; icon: IconName; tone: string }> = {
  READY: { words: "Ready for the gate", icon: "check", tone: "text-success" },
  "NOT YET BOUND": { words: "Ready for the entrance", icon: "check", tone: "text-success" },
  "UNDER REVIEW": { words: "On hold", icon: "warn", tone: "text-warning" },
  REVOKED: { words: "Cancelled", icon: "stop", tone: "text-destructive" },
  REPLACED: { words: "Replaced", icon: "band", tone: "text-muted-foreground" },
};

const descriptionFor: Record<CredentialState, string> = {
  READY: "Your wristband is your key inside the venue. Tap it at every door. The code is for the entrance and the desk.",
  "NOT YET BOUND": "Show this at the desk when you arrive to collect your wristband.",
  "UNDER REVIEW":
    "Your pass is on hold while staff check a recent scan. Go to the nearest desk; doors will not open for this pass until it is cleared.",
  REVOKED: "This pass was cancelled. Ask at the desk for a replacement.",
  REPLACED: "This pass was replaced. Your access now lives on the wristband issued at the desk.",
};

/**
 * The rotating signed codes (D-05, D-12). A batch covers the next 15 minutes (up to 4 hours during
 * the event, D-41) and is kept on the device, so the QR keeps rotating offline until it runs out;
 * it is refreshed while online when fewer than five remain, or once when entering the event-day
 * window with a pre-event batch. Against the real API the first batch may still be on its way.
 */
function useRotatingCode(
  online: boolean,
  event: { startsAt: string | null; endsAt?: string | null },
): { state: CodeState; now: number; ttlMs: number; waiting: boolean; retry: () => void } {
  const now = useNow();
  const [batch, setBatch] = useState<PortalCodeBatch | null>(() => initialCodes());
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const upgradeTriedFor = useRef<string | null>(null);
  const remaining = batch ? batch.codes.filter((code) => Date.parse(code.expires_at) > now).length : 0;
  const upgrade = shouldUpgradeForEventDay(batch, now, event);

  const retry = useCallback(() => {
    upgradeTriedFor.current = null;
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!online) {
      upgradeTriedFor.current = null;
      setFailed(false);
      return;
    }
    const needLow = remaining < 5;
    const needUpgrade = upgrade && batch !== null && upgradeTriedFor.current !== batch.server_time;
    if (!needLow && !needUpgrade) return;
    if (needUpgrade && batch) upgradeTriedFor.current = batch.server_time;
    let live = true;
    setFailed(false);
    Promise.resolve(getCodes()).then(
      (next) => {
        if (!live) return;
        setBatch(next);
        setFailed(false);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [online, remaining, upgrade, attempt]);

  const state = codeState(batch, now);
  return {
    state,
    now,
    ttlMs: (batch?.rotate_every_s ?? 60) * 1000,
    waiting: state.kind !== "live" && online && !failed,
    retry,
  };
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function NextCodeRule({ leftMs, ttlMs, codeKey }: { leftMs: number; ttlMs: number; codeKey: string }) {
  const seconds = Math.max(0, Math.ceil(leftMs / 1000));
  const fraction = Math.min(1, leftMs / ttlMs);
  // One CSS animation per code drains the track; it is created when the code changes,
  // not on every one-second tick. Reduced motion: the track steps once a second.
  const animated = useMemo(
    () => ({
      transform: `scaleX(${fraction})`,
      animation: `drainX ${leftMs}ms linear forwards`,
      ["--drain-from" as string]: String(fraction),
    }),
    [codeKey],
  );
  const style = prefersReducedMotion() ? { transform: `scaleX(${fraction})` } : animated;
  return (
    <div className="mt-4 w-full">
      <div className="h-0.5 w-full bg-qr-ink/12" aria-hidden="true">
        <div key={codeKey} className="h-full origin-left bg-qr-ink" style={style} />
      </div>
      <p className="mt-2 flex justify-between text-13 text-qr-ink/70">
        <span>The code changes every minute</span>
        <span className="font-mono" aria-hidden="true">
          0:{String(seconds).padStart(2, "0")}
        </span>
      </p>
    </div>
  );
}

/**
 * Once the first entry scan has let them in: the time, in the event's time zone. The day is added
 * only when it was not today there, for an event that runs over several days.
 */
function CheckedIn({ at, timezone }: { at: string; timezone: string }) {
  const now = useNow();
  const sameDay = formatDay(at, timezone) === formatDay(new Date(now).toISOString(), timezone);
  return (
    <p className="mt-3 flex items-center gap-2 text-15 text-muted-foreground">
      <span aria-hidden="true" className="inline-block size-2 rounded-full bg-success" />
      <span>
        Checked in {sameDay ? null : <>{formatDay(at, timezone)} </>}at <span className="font-mono text-foreground">{formatTime(at, timezone)}</span>
      </span>
    </p>
  );
}

/** The code's card: opaque white in both themes (the QR is black on white, always), so the field never shows through. */
const codeCard = "w-full bg-qr-field p-5 text-qr-ink shadow-depth";
const codeColumn = "mx-auto w-full max-w-88 md:mx-0 md:w-80 short-landscape:max-w-[min(20rem,calc(100dvh-8rem))]";

/**
 * Under the card, plainly: how long the pass works with no connection, and whether this is the
 * copy kept on the phone (docs/06 A4).
 */
function OfflineLine({ online, until, timezone }: { online: boolean; until: number; timezone: string }) {
  const time = <span className="font-mono">{formatTime(new Date(until).toISOString(), timezone)}</span>;
  return (
    <p role="status" className="mt-3 flex items-start gap-2 text-15">
      <span aria-hidden="true" className={`mt-2 inline-block size-2 shrink-0 rounded-full ${online ? "bg-success" : "bg-warning"}`} />
      {online ? (
        <span className="text-muted-foreground">Kept on this phone: works with no signal until {time}.</span>
      ) : (
        <span>
          <span className="font-medium">Offline copy.</span>{" "}
          <span className="text-muted-foreground">The code works at the gate until {time}.</span>
        </span>
      )}
    </p>
  );
}

function QrBlock({ pass, online }: { pass: Pass; online: boolean }) {
  const { state, now, ttlMs, waiting, retry } = useRotatingCode(online, pass.event);

  if (waiting) {
    // The first codes are on their way: the empty card holds the QR's place.
    return (
      <div aria-busy="true" className={codeCard}>
        <div className="aspect-square w-full" />
      </div>
    );
  }

  if (state.kind !== "live") {
    return (
      <div role="status" className={`${PANEL} flex w-full flex-col gap-3 px-6 py-10`}>
        <p className="flex items-center gap-2 text-17 font-medium text-warning">
          <Icon name="warn" size={20} />
          {online ? "Couldn't load a fresh code" : "Your pass needs a connection"}
        </p>
        <p className="text-15 leading-relaxed text-muted-foreground">
          {online
            ? "We couldn't reach the server for a fresh code. Try again, or show the emailed copy at the entrance (it works once) or go to the desk with photo ID."
            : "This phone has been offline too long to show a fresh code. Connect for a moment and the code comes back. Until then, show the emailed copy at the entrance (it works once), or go to the desk with photo ID."}
        </p>
        {online ? (
          <div className="pt-1">
            <button type="button" onClick={retry} className={buttonClass("secondary", "md")}>
              Try again
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  const { code, goodUntilMs } = state;
  return (
    <div>
      <div className={codeCard}>
        <QRCodeSVG
          key={code.code}
          value={code.code}
          size={300}
          marginSize={2}
          level="M"
          bgColor="#ffffff"
          fgColor="#0a0a0a"
          className="fade-in"
          style={{ width: "100%", height: "auto" }}
          title={`Arrival code for ${pass.holder}`}
          role="img"
        />
        <NextCodeRule leftMs={Date.parse(code.expires_at) - now} ttlMs={ttlMs} codeKey={code.code} />
      </div>
      <OfflineLine online={online} until={goodUntilMs} timezone={pass.event.timezone} />
    </div>
  );
}

/** A stopped pass: the panel stands where the code would. */
function Stopped({ pass, liveChange }: { pass: Pass; liveChange: boolean }) {
  const state = pass.state;
  const tone = state === "REVOKED" ? "text-destructive" : state === "UNDER REVIEW" ? "text-warning" : "text-muted-foreground";
  return (
    <div role="status" className={`${PANEL} flex w-full flex-col gap-3 px-6 py-10`}>
      <p className={`flex items-center gap-2 text-21 font-medium ${tone}`}>
        <Icon name={statusFor[state].icon} size={22} />
        {state === "REVOKED" && liveChange ? "Revoked just now" : state === "UNDER REVIEW" ? "On hold" : state === "REVOKED" ? "Revoked" : "Replaced"}
      </p>
      <p className="text-15 leading-relaxed">{descriptionFor[state]}</p>
      {state !== "REPLACED" ? <p className="text-15 text-muted-foreground">{pass.nearestDesk}</p> : null}
    </div>
  );
}

function BandValue({ pass }: { pass: Pass }) {
  if (pass.band) {
    return (
      <span className="inline-flex items-center gap-1.5 font-medium text-success">
        <Icon name="band" size={18} />
        Bound · ends <span className="font-mono">{pass.band.hint}</span>
      </span>
    );
  }
  if (pass.bandLost) {
    return (
      <span>
        <span className="inline-flex items-center gap-1.5 font-medium text-warning">
          <Icon name="warn" size={18} />
          Reported lost
        </span>
        <span className="text-muted-foreground"> — it no longer opens doors. Collect a new one at {pass.nearestDesk}</span>
      </span>
    );
  }
  return (
    <span>
      <span className="font-medium">Not bound yet</span>
      <span className="text-muted-foreground"> — collect it at {pass.nearestDesk}</span>
    </span>
  );
}

/**
 * "Keep screen on" (docs/06 A4): a toggle, remembered on this device. The lock is taken
 * again whenever the page comes back into view, because browsers drop it when hidden.
 */
function KeepScreenOn({ onNotice }: { onNotice: (message: string) => void }) {
  const [wanted, setWanted] = useDevicePreference("synan.pass.keepScreenOn", false);
  const state = useWakeLock(wanted);
  const on = wanted && state === "on";
  useEffect(() => {
    if (!wanted) return;
    if (state === "unsupported") onNotice("This browser can't keep the screen on. Turn up the brightness instead.");
    if (state === "failed") onNotice("Couldn't keep the screen on. Your phone may be in battery saver.");
  }, [wanted, state, onNotice]);
  return (
    <button type="button" aria-pressed={wanted} onClick={() => setWanted(!wanted)} className={buttonClass("secondary", "md")}>
      {on ? <DrawnCheck className="text-brand" /> : null}
      {on ? "Screen stays on" : "Keep screen on"}
    </button>
  );
}

/**
 * The pass, in the approved layout (2026-12-02): the code first and biggest on its white card,
 * then who, what and where; status as a word and a sign; the wristband in the same view. On a
 * computer the code and the details stand side by side.
 */
export function PassTicket({
  pass,
  online = true,
  liveChange = false,
  onNotice,
  before,
  after,
  checkedInAt = null,
  deskRequested = false,
}: {
  pass: Pass;
  /** D-42: the wristband desk has just asked for the desk code: the block is marked. */
  deskRequested?: boolean;
  /** First admission at this event, or null until then: "Checked in at 19:42". */
  checkedInAt?: string | null;
  online?: boolean;
  liveChange?: boolean;
  onNotice?: (message: string) => void;
  /** Above everything: the switch between several passes. */
  before?: ReactNode;
  /** Under the details: the "Save your pass" prompt. */
  after?: ReactNode;
}) {
  const usable = pass.state === "READY" || pass.state === "NOT YET BOUND";
  const notify = (message: string) => onNotice?.(message);
  const status = statusFor[pass.state];
  const { event } = pass;

  return (
    <article
      aria-label={`Pass for ${event.title}`}
      className="grid w-full gap-8 md:grid-cols-[auto_minmax(0,1fr)] md:items-start md:gap-14"
    >
      {before ? <div className="md:col-span-2">{before}</div> : null}

      <div className={codeColumn}>
        {usable ? <QrBlock key={pass.eventId} pass={pass} online={online} /> : <Stopped pass={pass} liveChange={liveChange} />}
        {/* D-42: always on a usable pass, offline included (derived on the phone, precached by sw.js). */}
        {usable ? (
          <Suspense fallback={null}>
            <DeskCodeBlock highlighted={deskRequested} />
          </Suspense>
        ) : null}
      </div>

      <div className="min-w-0">
        <p className={`flex flex-wrap items-center gap-x-2 text-15 font-medium ${status.tone}`}>
          <Icon name={status.icon} size={18} />
          <span>{status.words}</span>
          <span className="font-mono text-13 text-muted-foreground">{pass.state}</span>
        </p>
        <h1 className="mt-2 font-display text-40 leading-[1.05] font-medium tracking-tight wrap-break-word md:text-56">{pass.holder}</h1>
        <p className="mt-2 text-17 text-muted-foreground">
          {tierLabel[pass.tier]} · {event.title}
        </p>
        {checkedInAt ? <CheckedIn at={checkedInAt} timezone={event.timezone} /> : null}

        <dl className="mt-6 grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-15">
          {event.startsAt ? (
            <>
              <dt className="text-muted-foreground">Day</dt>
              <dd className="font-mono">{formatDay(event.startsAt, event.timezone)}</dd>
              <dt className="text-muted-foreground">Doors</dt>
              <dd className="font-mono">{formatTime(event.startsAt, event.timezone)}</dd>
            </>
          ) : null}
          {event.venue ? (
            <>
              <dt className="text-muted-foreground">Venue</dt>
              <dd>{event.venue}</dd>
            </>
          ) : null}
          <dt className="text-muted-foreground">Wristband</dt>
          <dd>
            <BandValue pass={pass} />
          </dd>
        </dl>

        {usable ? <p className="mt-5 max-w-[52ch] text-15 text-muted-foreground">{descriptionFor[pass.band ? "READY" : "NOT YET BOUND"]}</p> : null}
        {/* Still to collect a wristband at the desk: say to bring photo ID (owner's decision with D-42). */}
        {usable && !pass.band ? <PhotoIdLine className="mt-4 max-w-[52ch]" /> : null}

        {usable ? (
          <div className="mt-6 flex flex-wrap gap-2">
            {!pass.band ? (
              <Link to="/pass/pair" className={buttonClass("secondary", "md")}>
                {pass.bandLost ? "Bind a new band" : "Bind a band"}
              </Link>
            ) : null}
            <ActionButton
              variant="quiet"
              doneLabel="Sent to your email"
              failedLabel="Couldn't send. Try again"
              action={async () => {
                await emailPassCopy();
                notify("A copy is in your inbox. The emailed code works once, at the first entrance where it's scanned.");
              }}
              className="min-h-12 px-5 text-15"
            >
              Email me a copy
            </ActionButton>
            <KeepScreenOn onNotice={notify} />
          </div>
        ) : null}

        {after}
      </div>
    </article>
  );
}

/**
 * Someone holding passes for several events chooses which one to show: tonal chips above the
 * code, the current one ink (D-37). Absent for the usual single pass.
 */
function PassSwitch({ choices, current, onSelect }: { choices: PassChoice[]; current: string | null; onSelect: (eventId: string) => void }) {
  return (
    <div role="group" aria-label="Your passes" className="flex w-full gap-2 overflow-x-auto scrollbar-none">
      {choices.map((choice) => (
        <button
          key={choice.eventId}
          type="button"
          aria-pressed={choice.eventId === current}
          onClick={() => onSelect(choice.eventId)}
          className="flex min-h-12 max-w-72 min-w-36 flex-1 flex-col items-start justify-center px-3.5 py-2 text-left transition-colors duration-120 ease-standard not-aria-pressed:bg-surface-2 not-aria-pressed:hover:bg-surface-3 aria-pressed:bg-action aria-pressed:text-action-foreground motion-reduce:transition-none"
        >
          <span className="w-full truncate text-15 font-medium">{choice.title}</span>
          {choice.startsAt ? <span className="font-mono text-13 opacity-70">{formatDay(choice.startsAt, choice.timezone)}</span> : null}
        </button>
      ))}
    </div>
  );
}

export default function Pass() {
  useEffect(() => {
    document.title = pageTitle("My pass");
  }, []);

  const [params] = useSearchParams();
  const resource = usePass(params.get("state"));
  const pass = resource.status === "ready" ? resource.data : null;
  const online = useOnline();
  const [notice, setNotice] = useState<string | null>(null);
  const choices = passChoices();
  const [picked, setPicked] = useState<string | null>(null);
  const choose = (eventId: string) => {
    if (eventId === pass?.eventId) return;
    setPicked(eventId);
    setNotice(null);
    selectPass(eventId);
    resource.retry();
  };
  const passSwitch =
    choices.length > 1 ? <PassSwitch choices={choices} current={pass?.eventId ?? picked} onSelect={choose} /> : null;
  const showNotice = useCallback((message: string) => setNotice(message), []);
  // D-42: the wristband desk opened this person: bring the desk code forward (online only).
  const desk = useDeskRequest(pass?.eventId ?? "", online);

  // stream/me: a revocation or hold lands here while the screen is open (P-16).
  const [announcement, setAnnouncement] = useState("");
  // The state each pass first showed in this visit: a later change is news ("Revoked just now").
  const firstState = useRef(new Map<string, CredentialState>());
  if (pass && !firstState.current.has(pass.eventId)) firstState.current.set(pass.eventId, pass.state);
  useEffect(() => {
    return watchPass((state) => {
      if (state === "revoked") setAnnouncement("Your pass was revoked.");
      if (state === "suspended_review") setAnnouncement("Your pass is on hold for review.");
    });
  }, []);

  if (!pass) {
    // Real API only: the mock always has the pass. Nothing kept on this device yet, or no pass issued.
    return (
      <PageShell bleed>
        <h1 className="sr-only">My pass</h1>
        {passSwitch ? <div className={`${COLUMN} pt-8`}>{passSwitch}</div> : null}
        {resource.status === "loading" ? (
          <SkeletonCells count={1} />
        ) : resource.status === "none" ? (
          <Suspense fallback={null}>
            <NoPass />
          </Suspense>
        ) : (
          <ErrorState what="your pass" onRetry={resource.retry} />
        )}
      </PageShell>
    );
  }

  const usable = pass.state === "READY" || pass.state === "NOT YET BOUND";

  return (
    <PageShell>
      <div className="pt-6 md:pt-10 short-landscape:pt-2">
        <p role="status" aria-live="assertive" className="sr-only">
          {announcement}
        </p>
        <div key={pass.eventId} className="enter">
          <PassTicket
            pass={pass}
            online={online}
            liveChange={pass.state !== firstState.current.get(pass.eventId)}
            onNotice={showNotice}
            before={passSwitch}
            checkedInAt={choices.find((choice) => choice.eventId === pass.eventId)?.checkedInAt ?? null}
            deskRequested={desk.request !== null}
            after={
              <>
                <p role="status" className="mt-3 min-h-5 text-15 text-muted-foreground">
                  {notice}
                </p>
                {usable ? (
                  <Suspense fallback={null}>
                    <SavePassPrompt pass={pass} className="mt-6" />
                  </Suspense>
                ) : null}
              </>
            }
          />
        </div>
      </div>
      {desk.request && usable ? (
        <Suspense fallback={null}>
          <DeskCodeSheet onClose={desk.dismiss} />
        </Suspense>
      ) : null}
    </PageShell>
  );
}
