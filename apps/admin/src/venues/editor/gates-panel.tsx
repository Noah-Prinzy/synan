/**
 * Gates (checkpoints) panel for D3 · Spatial editor (`/venues/:id`).
 *
 * Perimeter gates accept QR passes and NFC wristbands (and host registration desk shifts).
 * Room doors are interior checkpoints tied to a room so live room occupancy is counted.
 *
 * Gates attach to the venue's *published* zones and rooms on the server (`POST /checkpoints`),
 * so adding a gate takes effect immediately without discarding an unpublished layout draft.
 */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { DoorOpen, Plus } from "lucide-react";
import type { CheckpointDirection } from "@synan/contracts/enums";
import type { Checkpoint } from "@synan/contracts/rest";
import type { VenueDetail } from "@synan/mock/command";
import { ActionButton, Badge, Button, Field, Select, TextInput, cn } from "@synan/ui/components";
import { Notice, errorCopy, fieldErrors } from "../../kit";
import { configure } from "../../live/backend";

type GateKind = "perimeter" | "room";

const DIRECTION_OPTIONS: { value: CheckpointDirection; label: string; description: string }[] = [
  { value: "in", label: "Entry", description: "Scans admit people into the venue or room." },
  { value: "out", label: "Exit", description: "Scans record people leaving." },
  { value: "both", label: "Entry & exit", description: "Staff can switch between entry and exit on the scanner." },
];

const DIRECTION_LABEL: Record<CheckpointDirection, string> = {
  in: "Entry",
  out: "Exit",
  both: "Entry & exit",
};

interface GateDraft {
  kind: GateKind;
  zoneId: string;
  roomId: string;
  direction: CheckpointDirection;
  label: string;
  labelEdited: boolean;
  hardwareId: string;
}

function defaultLabel(kind: GateKind, roomName: string | undefined, perimeterCount: number): string {
  if (kind === "room") return roomName ? `${roomName} Door` : "Room Door";
  return perimeterCount === 0 ? "Main Entrance" : `Entrance ${perimeterCount + 1}`;
}

export function GatesPanel({
  detail,
  dirty,
  openTrigger,
  onCreated,
}: {
  detail: VenueDetail;
  dirty: boolean;
  /** Incremented by the header button to scroll here and open the Add gate form. */
  openTrigger: number;
  onCreated: (checkpoint: Checkpoint) => void;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const labelInputRef = useRef<HTMLInputElement>(null);
  const headingId = useId();

  const publishedZones = detail.zones;
  const publishedRooms = detail.rooms;
  const checkpoints = detail.checkpoints;

  const zoneById = useMemo(() => new Map(publishedZones.map((z) => [z.id, z])), [publishedZones]);
  const roomById = useMemo(() => new Map(publishedRooms.map((r) => [r.id, r])), [publishedRooms]);

  const perimeterGates = useMemo(() => checkpoints.filter((c) => c.perimeter), [checkpoints]);
  const doorGates = useMemo(() => checkpoints.filter((c) => !c.perimeter), [checkpoints]);
  const doorlessRooms = useMemo(
    () => publishedRooms.filter((r) => !checkpoints.some((c) => c.room_id === r.id)),
    [publishedRooms, checkpoints],
  );

  const sortedGates = useMemo(
    () =>
      [...checkpoints].sort((a, b) => {
        if (a.perimeter !== b.perimeter) return a.perimeter ? -1 : 1;
        return a.label.localeCompare(b.label);
      }),
    [checkpoints],
  );

  const buildInitialDraft = (override?: { kind?: GateKind; roomId?: string }): GateDraft => {
    const wantRoom =
      override?.kind === "room" ||
      (override?.kind === undefined && perimeterGates.length > 0 && doorlessRooms.length > 0);
    const chosenRoom = override?.roomId
      ? roomById.get(override.roomId)
      : wantRoom
        ? doorlessRooms[0] ?? publishedRooms[0]
        : publishedRooms[0];
    const kind: GateKind = wantRoom && chosenRoom ? "room" : "perimeter";
    const zoneId = kind === "room" && chosenRoom ? chosenRoom.zone_id : (publishedZones[0]?.id ?? "");
    const roomId = chosenRoom?.id ?? "";
    const direction: CheckpointDirection = kind === "room" ? "both" : "in";
    return {
      kind,
      zoneId,
      roomId,
      direction,
      label: defaultLabel(kind, chosenRoom?.name, perimeterGates.length),
      labelEdited: false,
      hardwareId: "",
    };
  };

  // Start open when a published venue has no gates yet so first-time setup is one click away.
  const [formOpen, setFormOpen] = useState(() => publishedZones.length > 0 && checkpoints.length === 0);
  const [form, setForm] = useState<GateDraft>(() => buildInitialDraft());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [recentNotice, setRecentNotice] = useState<string | null>(null);

  // Sync default zone/room when the venue publishes its first zones.
  useEffect(() => {
    if (publishedZones.length === 0) return;
    setForm((current) => {
      const zoneValid = publishedZones.some((z) => z.id === current.zoneId);
      const roomValid = publishedRooms.some((r) => r.id === current.roomId);
      if (zoneValid && (current.kind === "perimeter" || roomValid)) return current;
      return buildInitialDraft();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail.layout_version, publishedZones.length, publishedRooms.length]);

  useEffect(() => {
    if (openTrigger === 0) return;
    if (publishedZones.length > 0) {
      setForm(buildInitialDraft());
      setErrors({});
      setProblem(null);
      setFormOpen(true);
    }
    sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.requestAnimationFrame(() => labelInputRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTrigger]);

  const openFor = (override?: { kind?: GateKind; roomId?: string }) => {
    setForm(buildInitialDraft(override));
    setErrors({});
    setProblem(null);
    setRecentNotice(null);
    setFormOpen(true);
    window.requestAnimationFrame(() => labelInputRef.current?.focus());
  };

  const setKind = (kind: GateKind) => {
    const room = roomById.get(form.roomId) ?? doorlessRooms[0] ?? publishedRooms[0];
    const nextRoomId = room?.id ?? "";
    const nextZoneId = kind === "room" && room ? room.zone_id : (zoneById.has(form.zoneId) ? form.zoneId : (publishedZones[0]?.id ?? ""));
    const nextDirection: CheckpointDirection = kind === "room" ? "both" : "in";
    setForm((cur) => ({
      ...cur,
      kind,
      zoneId: nextZoneId,
      roomId: nextRoomId,
      direction: nextDirection,
      label: cur.labelEdited ? cur.label : defaultLabel(kind, room?.name, perimeterGates.length),
    }));
    setErrors({});
    setProblem(null);
  };

  const setRoom = (roomId: string) => {
    const room = roomById.get(roomId);
    setForm((cur) => ({
      ...cur,
      roomId,
      zoneId: room?.zone_id ?? cur.zoneId,
      label: cur.labelEdited ? cur.label : defaultLabel("room", room?.name, perimeterGates.length),
    }));
    setErrors((cur) => {
      const { room_id: _r, zone_id: _z, ...rest } = cur;
      return rest;
    });
  };

  const submit = async () => {
    setProblem(null);
    const nextErrors: Record<string, string> = {};
    const label = form.label.trim();
    if (!label) nextErrors.label = "Give the gate a name.";
    else if (label.length > 200) nextErrors.label = "Keep the name under 200 characters.";
    const room = form.kind === "room" ? roomById.get(form.roomId) : undefined;
    const zoneId = form.kind === "room" ? (room?.zone_id ?? "") : form.zoneId;
    if (!zoneId || !zoneById.has(zoneId)) nextErrors.zone_id = "Choose a published zone in this venue.";
    if (form.kind === "room" && !room) nextErrors.room_id = "Choose a published room in this venue.";
    const hardwareId = form.hardwareId.trim() || null;
    if (hardwareId && hardwareId.length > 200) nextErrors.hardware_id = "Keep the hardware ID under 200 characters.";
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      throw new Error("VALIDATION");
    }
    setErrors({});
    try {
      const created = await configure.createCheckpoint({
        venue_id: detail.venue.id,
        zone_id: zoneId,
        room_id: form.kind === "room" && room ? room.id : null,
        direction: form.direction,
        perimeter: form.kind === "perimeter",
        hardware_id: hardwareId,
        label,
      });
      onCreated(created);
      setRecentNotice(`${created.label} added.`);
      setFormOpen(false);
    } catch (error) {
      const fields = fieldErrors(error);
      if (Object.keys(fields).length > 0) {
        setErrors(fields);
      } else {
        const copy = errorCopy(error);
        setProblem(`${copy.title}. ${copy.message}`);
      }
      throw error;
    }
  };

  const zoneOptions = publishedZones.map((z) => ({
    value: z.id,
    label: z.name,
    meta: z.floor ?? undefined,
  }));

  const roomOptions = publishedRooms.map((r) => {
    const zone = zoneById.get(r.zone_id);
    const hasDoor = checkpoints.some((c) => c.room_id === r.id);
    return {
      value: r.id,
      label: r.name,
      meta: [zone?.name, hasDoor ? "has door" : undefined].filter(Boolean).join(" · "),
    };
  });

  const summaryParts: string[] = [];
  if (perimeterGates.length > 0) summaryParts.push(`${perimeterGates.length} perimeter`);
  if (doorGates.length > 0) summaryParts.push(`${doorGates.length} ${doorGates.length === 1 ? "room door" : "room doors"}`);

  return (
    <section
      id="venue-gates"
      ref={sectionRef}
      aria-labelledby={headingId}
      className="bg-surface-1 px-4 py-5 sm:px-6"
    >
      <div className="mx-auto flex max-w-260 flex-col gap-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 id={headingId} className="flex items-center gap-2 text-14 font-medium">
              <DoorOpen size={15} strokeWidth={1.5} aria-hidden="true" className="text-muted-foreground" />
              Gates
              <span className="font-mono text-12 font-normal text-muted-foreground tabular-nums">{checkpoints.length}</span>
            </h2>
            <p className="mt-0.5 text-12 text-muted-foreground">
              {summaryParts.length > 0
                ? `${summaryParts.join(" · ")}. Perimeter gates accept QR passes and wristbands; room doors count room occupancy.`
                : "Add a perimeter entrance to scan QR passes at arrival, and door gates on rooms to count live occupancy."}
            </p>
          </div>
          {!formOpen ? (
            <Button
              size="compact"
              variant={checkpoints.length === 0 && publishedZones.length > 0 ? "primary" : "secondary"}
              disabled={publishedZones.length === 0}
              onClick={() => openFor()}
            >
              <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
              Add gate
            </Button>
          ) : null}
        </header>

        {publishedZones.length === 0 ? (
          <Notice>Draw and publish at least one zone on the layout above before adding gates.</Notice>
        ) : null}

        {dirty && publishedZones.length > 0 ? (
          <Notice>
            Gates attach to published zones and rooms. Publish your layout draft first if you need to place a gate on a new zone or room.
          </Notice>
        ) : null}

        {publishedZones.length > 0 && perimeterGates.length === 0 && !formOpen ? (
          <Notice tone="warning">
            No perimeter entrance yet. QR codes are accepted only at perimeter gates, and registration desks need one too.
          </Notice>
        ) : null}

        {recentNotice ? <Notice>{recentNotice}</Notice> : null}

        {formOpen && publishedZones.length > 0 ? (
          <form
            noValidate
            aria-label="Add gate"
            onSubmit={(event: FormEvent) => event.preventDefault()}
            className="flex flex-col gap-4 bg-solid p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-13 font-medium">New gate</h3>
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setErrors({});
                  setProblem(null);
                }}
                className="text-12 text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
            </div>

            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Gate type">
              <button
                type="button"
                role="radio"
                aria-checked={form.kind === "perimeter"}
                onClick={() => setKind("perimeter")}
                className={cn(
                  "flex flex-col items-start gap-1 px-3 py-2.5 text-left transition-colors duration-120 ease-standard motion-reduce:transition-none",
                  form.kind === "perimeter"
                    ? "bg-surface-2 shadow-[inset_0_0_0_2px_var(--brand)]"
                    : "bg-surface-1 hover:bg-surface-2",
                )}
              >
                <span className="text-13 font-medium">Perimeter entrance</span>
                <span className="text-12 text-muted-foreground">Accepts QR passes and wristbands at venue entry, exit, or the desk.</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={form.kind === "room"}
                disabled={publishedRooms.length === 0}
                onClick={() => setKind("room")}
                className={cn(
                  "flex flex-col items-start gap-1 px-3 py-2.5 text-left transition-colors duration-120 ease-standard disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
                  form.kind === "room"
                    ? "bg-surface-2 shadow-[inset_0_0_0_2px_var(--brand)]"
                    : "bg-surface-1 hover:bg-surface-2",
                )}
              >
                <span className="text-13 font-medium">Room door</span>
                <span className="text-12 text-muted-foreground">
                  {publishedRooms.length > 0
                    ? "Counts live room occupancy when attendees tap wristbands."
                    : "Publish at least one room to add a room door."}
                </span>
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Gate name" id="gate-label" error={errors.label} hint="Shown to gate staff on the scanner.">
                <TextInput
                  ref={labelInputRef}
                  value={form.label}
                  maxLength={200}
                  autoComplete="off"
                  placeholder={form.kind === "perimeter" ? "Main Entrance" : "Hall A Door"}
                  onChange={(event) => {
                    setForm((cur) => ({ ...cur, label: event.target.value, labelEdited: true }));
                    if (errors.label) setErrors((cur) => ({ ...cur, label: "" }));
                  }}
                />
              </Field>

              {form.kind === "perimeter" ? (
                <Field label="Zone" id="gate-zone" error={errors.zone_id} hint="Where this entrance opens into.">
                  <Select
                    options={zoneOptions}
                    value={form.zoneId}
                    onChange={(zoneId) => {
                      setForm((cur) => ({ ...cur, zoneId }));
                      if (errors.zone_id) setErrors((cur) => ({ ...cur, zone_id: "" }));
                    }}
                  />
                </Field>
              ) : (
                <Field
                  label="Room"
                  id="gate-room"
                  error={errors.room_id || errors.zone_id}
                  hint={(() => {
                    const room = roomById.get(form.roomId);
                    const zone = room ? zoneById.get(room.zone_id) : undefined;
                    return zone ? `In ${zone.name}.` : "Choose which room this door counts.";
                  })()}
                >
                  <Select options={roomOptions} value={form.roomId} onChange={setRoom} />
                </Field>
              )}

              <Field label="Direction" id="gate-direction" error={errors.direction}>
                <Select
                  options={DIRECTION_OPTIONS}
                  value={form.direction}
                  onChange={(direction) => setForm((cur) => ({ ...cur, direction }))}
                />
              </Field>

              <Field
                label="Reader ID"
                id="gate-hardware-id"
                optional
                error={errors.hardware_id}
                hint="Leave blank for phone or tablet scanners."
              >
                <TextInput
                  value={form.hardwareId}
                  maxLength={200}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Optional"
                  className="font-mono"
                  onChange={(event) => {
                    setForm((cur) => ({ ...cur, hardwareId: event.target.value }));
                    if (errors.hardware_id) setErrors((cur) => ({ ...cur, hardware_id: "" }));
                  }}
                />
              </Field>
            </div>

            {problem ? <Notice tone="danger">{problem}</Notice> : null}

            <div className="flex flex-wrap items-center gap-3">
              <ActionButton
                type="submit"
                variant="primary"
                size="compact"
                reward
                doneLabel="Gate added"
                failedLabel="Check the fields"
                action={submit}
              >
                Create gate
              </ActionButton>
              <Button
                size="compact"
                variant="quiet"
                onClick={() => {
                  setFormOpen(false);
                  setErrors({});
                  setProblem(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : null}

        {sortedGates.length > 0 ? (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {sortedGates.map((gate) => {
              const zone = zoneById.get(gate.zone_id);
              const room = gate.room_id ? roomById.get(gate.room_id) : undefined;
              return (
                <li key={gate.id} className="flex flex-col justify-between gap-2 bg-solid px-3.5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-13 font-medium">{gate.label}</p>
                      <p className="mt-0.5 truncate text-12 text-muted-foreground">
                        {room ? `${zone?.name ?? "Zone"} · ${room.name}` : (zone?.name ?? "Zone")}
                      </p>
                    </div>
                    <Badge tone={gate.perimeter ? "brand" : "neutral"} className="shrink-0 text-11">
                      {gate.perimeter ? "Perimeter · QR" : "Room door"}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-11 text-muted-foreground">
                    <span>{DIRECTION_LABEL[gate.direction]}</span>
                    <span className={gate.hardware_id ? "truncate font-mono text-foreground/80" : undefined}>
                      {gate.hardware_id ?? "Phone / tablet"}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}

        {publishedRooms.length > 0 && doorlessRooms.length > 0 && !formOpen ? (
          <div className="flex flex-wrap items-center gap-2 text-12 text-muted-foreground">
            <span>Rooms without a door gate:</span>
            {doorlessRooms.map((room) => (
              <button
                key={room.id}
                type="button"
                onClick={() => openFor({ kind: "room", roomId: room.id })}
                className="inline-flex items-center gap-1 bg-surface-2 px-2 py-1 text-12 text-foreground transition-colors duration-120 ease-standard hover:bg-solid motion-reduce:transition-none"
              >
                <Plus size={12} strokeWidth={1.5} aria-hidden="true" />
                {room.name}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
