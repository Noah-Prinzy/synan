/**
 * D5 step 1 · Basics: the event's name, web address, description, time zone, dates and whether
 * it is listed on the public site. The address follows the name until it is edited. Dates are
 * entered as wall time in the event's own zone; changing the zone keeps the wall time.
 * The first Continue creates the draft. Beside the form, the event as the public site will show
 * it, updated as the organiser types.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { EventPatch, EventRecord, VenueDetail } from "@synan/mock/command";
import { Checkbox, Field, TextArea, TextInput } from "@synan/ui/components";
import { DateTimeInput, Notice, TimeZoneSelect, errorCode, errorCopy, fieldErrors, formatDate, formatDateRange, formatTime, fromLocalInput, linkClass, slugify, toLocalInput, useResource, zoneLabel } from "../../kit";
import { configure } from "../../live/backend";
import { StepLayout, StepSection, WizardBar, focusFirstInvalid, type BasicsForm, type StepContext } from "./shared";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function fromRecord(record: EventRecord | null): BasicsForm {
  if (!record) {
    return {
      title: "",
      slug: "",
      slugEdited: false,
      description: "",
      timezone: "Africa/Kampala",
      timezoneSet: false,
      starts_at: null,
      ends_at: null,
      listed: true,
    };
  }
  return {
    title: record.title,
    slug: record.slug,
    slugEdited: record.slug !== slugify(record.title),
    description: record.description,
    timezone: record.timezone,
    timezoneSet: true,
    starts_at: record.starts_at,
    ends_at: record.ends_at,
    listed: record.listed,
  };
}

type Errors = Record<string, string>;

/** `full` = everything Continue needs; otherwise only what a saved draft must have. */
function validate(form: BasicsForm, full: boolean): Errors {
  const errors: Errors = {};
  const title = form.title.trim();
  if (!title) errors.title = "Give the event a name.";
  else if (title.length > 200) errors.title = "Keep the name under 200 characters.";
  if (!form.slug) errors.slug = "Add a web address, e.g. founders-forum-2027.";
  else if (!SLUG_RE.test(form.slug)) errors.slug = "Use lowercase letters, numbers and single hyphens, with no hyphen at either end.";
  if (form.description.length > 2000) errors.description = "Keep the description under 2,000 characters.";
  if (!form.timezone) errors.timezone = "Choose the time zone the event runs in.";
  if (full && !form.starts_at) errors.starts_at = "Set when the event starts.";
  if (full && !form.ends_at) errors.ends_at = "Set when the event ends.";
  if (form.starts_at && form.ends_at && Date.parse(form.ends_at) <= Date.parse(form.starts_at)) {
    errors.ends_at = "The event must end after it starts. Check the end date and time.";
  }
  return errors;
}

export function BasicsStep({ record, forms, setForm, saved, goto, close, loadVenue }: StepContext) {
  const form = forms.basics ?? fromRecord(record);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  // A draft that already has a venue names it in the preview (fetched once per wizard).
  const venueId = record?.venue_id ?? null;
  const venue = useResource<VenueDetail | null>(() => (venueId ? loadVenue(venueId) : Promise.resolve(null)), [venueId]);

  const update = (patch: Partial<BasicsForm>, clear: string[] = []) => {
    setForm("basics", { ...form, ...patch });
    if (clear.some((key) => errors[key])) setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !clear.includes(key))));
  };

  const latest = useRef(form);
  latest.current = form;

  // A new event needs the organisation to exist first, and starts in its time zone unless one was already chosen.
  useEffect(() => {
    if (record) return;
    let cancelled = false;
    configure.setupStatus().then(
      (status) => {
        if (cancelled) return;
        if (!status.organization) {
          setNeedsSetup(true);
          return;
        }
        const zone = status.organization.timezone;
        const current = latest.current;
        if (!zone || current.timezoneSet) return;
        const move = (iso: string | null) => (iso ? fromLocalInput(toLocalInput(iso, current.timezone), zone) : null);
        setForm("basics", { ...current, timezone: zone, timezoneSet: true, starts_at: move(current.starts_at), ends_at: move(current.ends_at) });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
    // Once, on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const patchOf = (): EventPatch => ({
    title: form.title.trim(),
    slug: form.slug,
    description: form.description.trim(),
    timezone: form.timezone,
    starts_at: form.starts_at,
    ends_at: form.ends_at,
    listed: form.listed,
  });

  const persist = async (next: "venue" | null): Promise<EventRecord> => {
    setProblem(null);
    const found = validate(form, next !== null);
    if (Object.keys(found).length) {
      setErrors(found);
      setFailure("Check the marked fields");
      focusFirstInvalid();
      throw new Error("VALIDATION");
    }
    setErrors({});
    try {
      const patch = { ...patchOf(), wizard_step: next ?? "basics" } satisfies EventPatch;
      const result = record ? await configure.updateEvent(record.id, patch) : await configure.createDraft(patch);
      saved(result);
      setForm("basics", fromRecord(result));
      return result;
    } catch (error) {
      const fields = fieldErrors(error);
      if (Object.keys(fields).length) {
        setErrors(fields);
        setFailure("Check the marked fields");
        focusFirstInvalid();
      } else if (!record && errorCode(error) === "CONFLICT") {
        setNeedsSetup(true);
        setProblem("Complete first-run setup first: create your organisation before creating an event.");
        setFailure(undefined);
      } else {
        const copy = errorCopy(error);
        setProblem(`${copy.title}. ${copy.message}`);
        setFailure(undefined);
      }
      throw error;
    }
  };

  const saveAndClose = async () => {
    // Nothing typed into a new event: there is nothing to keep.
    if (!record && !form.title.trim() && !form.description.trim() && !form.starts_at && !form.ends_at) return close(null);
    const result = await persist(null);
    close(result);
  };

  const changeZone = (zone: string) => {
    // Keep the wall time the user typed; only the zone it is read in changes.
    const move = (iso: string | null) => (iso ? fromLocalInput(toLocalInput(iso, form.timezone), zone) : null);
    update({ timezone: zone, timezoneSet: true, starts_at: move(form.starts_at), ends_at: move(form.ends_at) }, ["timezone"]);
  };

  const zone = zoneLabel(form.timezone, form.starts_at ? Date.parse(form.starts_at) : Date.now());
  const address = form.slug || "your-event";

  const datesValid = Boolean(form.starts_at && form.ends_at && Date.parse(form.ends_at) > Date.parse(form.starts_at));
  const venueName = venue.status === "ready" && venue.data ? venue.data.venue.name : null;

  const preview = (
    <article aria-label="The event's page" className="shadow-[inset_0_0_0_1px_var(--rule)]">
      <div className="flex min-h-36 items-end bg-foreground px-4 py-4 text-background sm:px-5">
        <p className="font-display text-28 leading-[1.05] [overflow-wrap:anywhere]">{form.title.trim() || "Your event's name"}</p>
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 px-4 py-4 text-13 sm:grid-cols-2 sm:px-5">
        <div className="min-w-0">
          <dt className="text-12 text-muted-foreground">When</dt>
          <dd className="mt-0.5">
            {datesValid && form.starts_at && form.ends_at ? (
              <>
                <span className="font-mono tabular-nums">{formatDateRange(form.starts_at, form.ends_at, form.timezone)}</span>
                <span className="block text-12 text-muted-foreground">
                  From <span className="font-mono tabular-nums">{formatTime(form.starts_at, form.timezone)}</span> to{" "}
                  <span className="font-mono tabular-nums">{formatTime(form.ends_at, form.timezone)}</span> · {zone}
                </span>
              </>
            ) : (
              <span className="text-muted-foreground">Dates not set yet</span>
            )}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-12 text-muted-foreground">Where</dt>
          <dd className="mt-0.5">{venueName ?? <span className="text-muted-foreground">Chosen in the next step</span>}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-12 text-muted-foreground">Web address</dt>
          <dd className="mt-0.5 font-mono text-12 [overflow-wrap:anywhere]">…/events/{address}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-12 text-muted-foreground">Listed</dt>
          <dd className="mt-0.5">{form.listed ? "Yes: anyone can find it and register" : "No: only people with an invitation link"}</dd>
        </div>
      </dl>
      {form.description.trim() ? <p className="line-clamp-4 px-4 pb-5 text-13 whitespace-pre-line text-muted-foreground sm:px-5">{form.description.trim()}</p> : null}
    </article>
  );

  return (
    <StepLayout
      label="Basics"
      previewLabel="On the public site"
      preview={preview}
      bar={<WizardBar record={record} onSaveClose={saveAndClose} onContinue={async () => goto("venue", (await persist("venue")).id)} failedLabel={failure} />}
    >
      <div className="flex flex-col gap-8">
        {needsSetup ? (
          <Notice tone="warning">
            <span>
              Complete first-run setup before creating an event: create your organisation and first venue in{" "}
              <Link to="/setup" className={linkClass}>
                Setup
              </Link>
              .
            </span>
          </Notice>
        ) : null}
        <StepSection id="basics-what" title="The event">
          <Field label="Name" id="event-title" error={errors.title} hint="As attendees will see it, e.g. Founders Forum 2027.">
            <TextInput
              value={form.title}
              maxLength={200}
              autoComplete="off"
              autoFocus={!record}
              onChange={(event) => {
                const title = event.target.value;
                update({ title, ...(form.slugEdited ? {} : { slug: slugify(title) }) }, form.slugEdited ? ["title"] : ["title", "slug"]);
              }}
            />
          </Field>
          <Field
            label="Web address"
            id="event-slug"
            error={errors.slug}
            hint={
              <>
                The event's page: <span className="font-mono text-foreground/80">…/events/{address}</span>
              </>
            }
            aside={
              form.slugEdited && form.title.trim() ? (
                <button type="button" className={linkClass} onClick={() => update({ slug: slugify(form.title), slugEdited: false }, ["slug"])}>
                  Match the name
                </button>
              ) : undefined
            }
          >
            <TextInput
              value={form.slug}
              maxLength={80}
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              onChange={(event) => update({ slug: event.target.value.toLowerCase().replace(/\s+/g, "-"), slugEdited: true }, ["slug"])}
            />
          </Field>
          <Field label="Description" id="event-description" optional error={errors.description} hint="A few lines for the event page. You can change it later.">
            <TextArea value={form.description} rows={4} maxLength={2000} onChange={(event) => update({ description: event.target.value }, ["description"])} />
          </Field>
        </StepSection>

        <StepSection id="basics-when" title="When" meta={zone}>
          <Field label="Time zone" id="event-timezone" error={errors.timezone} hint="Times on passes, schedules and reports are shown in this zone.">
            <TimeZoneSelect value={form.timezone} onChange={changeZone} invalid={Boolean(errors.timezone)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starts" id="event-starts_at" error={errors.starts_at}>
              <DateTimeInput
                value={form.starts_at}
                timeZone={form.timezone}
                invalid={Boolean(errors.starts_at)}
                onChange={(iso) => update({ starts_at: iso }, ["starts_at", "ends_at"])}
              />
            </Field>
            <Field
              label="Ends"
              id="event-ends_at"
              error={errors.ends_at}
              hint={form.starts_at && form.ends_at ? `${formatDate(form.starts_at, form.timezone, { weekday: true })} to ${formatDate(form.ends_at, form.timezone, { weekday: true })}` : undefined}
            >
              <DateTimeInput
                value={form.ends_at}
                timeZone={form.timezone}
                min={form.starts_at}
                invalid={Boolean(errors.ends_at)}
                onChange={(iso) => update({ ends_at: iso }, ["ends_at"])}
              />
            </Field>
          </div>
        </StepSection>

        <StepSection id="basics-who" title="Who can find it">
          <Checkbox
            label="List on the public site"
            description={form.listed ? "Anyone can find the event and register." : "Unlisted: private, by invitation only. Only people with an invitation link can see it."}
            checked={form.listed}
            onChange={(event) => update({ listed: event.target.checked })}
          />
        </StepSection>

        {problem ? <Notice tone="danger">{problem}</Notice> : null}
      </div>
    </StepLayout>
  );
}
