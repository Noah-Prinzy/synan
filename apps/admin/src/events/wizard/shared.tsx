/**
 * What the five wizard steps (D5) share: the step list, the form state each step keeps while
 * the wizard is open (so Back and the step bar never lose input), the two-column layout a step
 * sits in (form and live preview), the bar at the foot of the screen (Back · Save and close ·
 * Continue) and small helpers.
 */
import { useId, type FormEvent, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import type { AccessRule } from "@synan/contracts/rest";
import type { EventRecord, PassTemplate, RuleInput, VenueDetail, WizardStep } from "@synan/mock/command";
import { ActionButton, Button, cn } from "@synan/ui/components";
import { GUTTER_X, formatDate, formatStamp, formatTime } from "../../kit";
import type { MatrixRoom } from "../parts/tier-matrix";

export const WIZARD_STEPS: readonly WizardStep[] = ["basics", "venue", "access", "pass", "review"] as const;

export const STEP_LABEL: Record<WizardStep, string> = {
  basics: "Basics",
  venue: "Venue and rooms",
  access: "Who may enter",
  pass: "The pass",
  review: "Review",
};

export interface BasicsForm {
  title: string;
  slug: string;
  /** The address follows the title until the user edits it. */
  slugEdited: boolean;
  description: string;
  timezone: string;
  /** The zone was chosen (or came from a saved draft), so the organisation's default must not replace it. */
  timezoneSet: boolean;
  starts_at: string | null;
  ends_at: string | null;
  listed: boolean;
}

export interface VenueForm {
  venue_id: string | null;
  /** Chosen rooms with the capacity override as typed ("" = the venue's own capacity). */
  rooms: { room_id: string; override: string }[];
}

export type PassForm = PassTemplate;

/** Unsaved input per step, kept while the wizard is open. */
export interface WizardForms {
  basics?: BasicsForm;
  venue?: VenueForm;
  access?: RuleInput[];
  pass?: PassForm;
}

/** Everything a step needs from the wizard around it. */
export interface StepContext {
  record: EventRecord | null;
  forms: WizardForms;
  setForm: <K extends keyof WizardForms>(key: K, value: WizardForms[K] | undefined) => void;
  /** The server returned a newer record. */
  saved: (record: EventRecord) => void;
  /** Go to a step of this draft. */
  goto: (step: WizardStep, draftId?: string) => void;
  /** Leave the wizard for the events list, the draft kept. */
  close: (record: EventRecord | null) => void;
  /** The draft was published from the review step (the wizard keeps showing the result). */
  onPublished: (record: EventRecord) => void;
  /** A venue's layout, fetched once per wizard. */
  loadVenue: (id: string) => Promise<VenueDetail>;
}

export function defaultPass(title: string): PassTemplate {
  return {
    headline: title,
    note: "Show this at the entrance to collect your wristband.",
    show_tier: true,
    show_sessions: true,
    wallet: true,
  };
}

export const toRuleInput = ({ id: _id, event_id: _event, ...rule }: AccessRule): RuleInput => rule;

/** The event's rooms in the venue's zone order, with the event's capacity, for the matrix. */
export function matrixRooms(venue: VenueDetail, picked: { room_id: string; capacity_override: number | null }[]): MatrixRoom[] {
  const byRoom = new Map(picked.map((p) => [p.room_id, p]));
  const zoneIndex = new Map(venue.zones.map((zone, index) => [zone.id, index]));
  const manyFloors = venue.floors.length > 1;
  return venue.rooms
    .filter((room) => byRoom.has(room.id))
    .map((room, index) => ({ room, index }))
    .sort((a, b) => (zoneIndex.get(a.room.zone_id) ?? 999) - (zoneIndex.get(b.room.zone_id) ?? 999) || a.index - b.index)
    .map(({ room }) => {
      const zone = venue.zones.find((z) => z.id === room.zone_id);
      return {
        id: room.id,
        name: room.name,
        zone: zone ? (manyFloors && zone.floor ? `${zone.floor} · ${zone.name}` : zone.name) : null,
        capacity: byRoom.get(room.id)?.capacity_override ?? room.capacity,
      };
    });
}

/**
 * A step's body: the form on the left and a live preview on the right from 1024 wide, the
 * preview sticky while a long form scrolls; one column below 1024 with the preview under the
 * form. The bar (Back · Save and close · Continue) sits last and sticks to the bottom of the
 * screen. With `label` the whole step is one form, so Enter in a field still reaches Continue.
 */
export function StepLayout({
  label,
  wide = false,
  previewLabel,
  preview,
  bar,
  children,
}: {
  /** The form's accessible name. Without it the step is not a form (Review). */
  label?: string;
  /** The form column takes three fifths, for the matrix. */
  wide?: boolean;
  previewLabel: string;
  preview: ReactNode;
  bar: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const body = (
    <>
      <div
        className={cn(
          "grid flex-1 grid-cols-1 content-start gap-x-12 gap-y-10 pt-6 pb-10 2xl:gap-x-16",
          GUTTER_X,
          wide ? "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" : "lg:grid-cols-2",
        )}
      >
        <div className={cn("min-w-0", wide ? "max-w-5xl" : "max-w-160")}>{children}</div>
        <aside aria-labelledby={id} className="min-w-0 lg:sticky lg:top-6 lg:self-start">
          <h2 id={id} className="eyebrow-mono mb-5 border-b-2 border-foreground pb-2">
            <span className="sr-only">Preview: </span>
            {previewLabel}
          </h2>
          {preview}
        </aside>
      </div>
      {bar}
    </>
  );
  // Fields scroll clear of the bar when they take focus.
  const root = "flex flex-1 flex-col [&_:is(input,textarea,select,button)]:scroll-mb-28";
  return label ? (
    <form noValidate aria-label={label} onSubmit={(event: FormEvent) => event.preventDefault()} className={root}>
      {body}
    </form>
  ) : (
    <div className={root}>{body}</div>
  );
}

/** A quiet ruled heading inside a step, like the D2b form sections. */
export function StepSection({ id, title, children, meta }: { id: string; title: string; meta?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3 pb-2">
        <h2 id={id} className="text-13 font-medium">
          {title}
        </h2>
        {meta ? <span className="text-12 text-muted-foreground">{meta}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** "Draft saved 14:02" today, "Draft saved 25 Nov, 14:02" before, in the event's zone like the header. */
export function savedLine(record: EventRecord | null): string {
  if (!record) return "Not saved yet. Continue saves a draft.";
  const today = formatDate(new Date().toISOString(), record.timezone) === formatDate(record.updated_at, record.timezone);
  return `Draft saved ${today ? formatTime(record.updated_at, record.timezone) : formatStamp(record.updated_at, record.timezone)}`;
}

/**
 * The bar at the foot of every step, always in view: when the draft was saved on the left; Back,
 * Save and close and the step's completing action on the right. `onContinue` and `onSaveClose`
 * throw to show the failed state (validation messages sit on the fields). `primary` replaces
 * Continue (Publish event on Review).
 */
export function WizardBar({
  record,
  onBack,
  onSaveClose,
  onContinue,
  continueLabel = "Continue",
  failedLabel,
  primary,
}: {
  record: EventRecord | null;
  onBack?: () => void;
  onSaveClose?: () => Promise<unknown>;
  onContinue?: () => Promise<unknown>;
  continueLabel?: string;
  failedLabel?: string;
  primary?: ReactNode;
}) {
  return (
    <div className="sticky bottom-0 z-10 mt-auto border-t-2 border-foreground bg-background">
      {/* A phone has two rows: the saved time with Save and close, then Back and Continue. From
          640 it is one row: the saved time on the left, the three actions on the right. */}
      <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-3 sm:flex sm:gap-2", GUTTER_X)}>
        <p className="min-w-0 text-12 text-muted-foreground sm:mr-auto">{savedLine(record)}</p>
        {onBack ? (
          <div className="row-start-2 justify-self-start sm:order-2">
            <Button variant="secondary" size="compact" onClick={onBack}>
              <ArrowLeft size={14} strokeWidth={1.5} aria-hidden="true" />
              Back
            </Button>
          </div>
        ) : null}
        {onSaveClose ? (
          <div className="col-start-2 row-start-1 justify-self-end sm:order-3">
            <ActionButton action={onSaveClose} doneLabel="Draft saved" failedLabel={failedLabel} variant="plain" size="compact" className="text-muted-foreground hover:text-foreground">
              Save and close
            </ActionButton>
          </div>
        ) : null}
        <div className="col-start-2 row-start-2 justify-self-end sm:order-4">
          {primary ??
            (onContinue ? (
              <ActionButton type="submit" action={onContinue} doneLabel="Saved" failedLabel={failedLabel} variant="primary" size="compact">
                {continueLabel}
              </ActionButton>
            ) : null)}
        </div>
      </div>
    </div>
  );
}

/** A short block inside a preview: a quiet heading over a few lines. */
export function PreviewBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-8 first:mt-0">
      <h3 className="pb-2 text-13 font-medium">{title}</h3>
      <div className="text-13">{children}</div>
    </div>
  );
}

/** Focus the first invalid control after errors are shown. */
export function focusFirstInvalid(): void {
  window.requestAnimationFrame(() => {
    document.querySelector<HTMLElement>("main [aria-invalid='true'], [data-wizard] [aria-invalid='true']")?.focus();
  });
}
