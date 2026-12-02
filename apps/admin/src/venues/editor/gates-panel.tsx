/**
 * D3 part 4, Gates and doors (`/venues/:id?part=gates`).
 *
 * Perimeter gates accept QR passes and NFC wristbands (and host registration desk shifts).
 * Room doors are interior checkpoints tied to a room so live room occupancy is counted. Each one
 * shows on the map as a square marker (G1, G2… for gates; an outlined square for a door), and
 * choosing a gate here or its marker there selects the same gate.
 *
 * Gates attach to the venue's *published* zones and rooms on the server (`POST /checkpoints`),
 * so adding a gate takes effect immediately without discarding an unpublished layout draft.
 * "Rooms with no door" adds a door in one click with the defaults the form would offer (named
 * "<room> Door", entry and exit, phone or tablet scanners); Add gate opens the full form.
 */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import type { CheckpointDirection } from "@synan/contracts/enums";
import type { Checkpoint } from "@synan/contracts/rest";
import type { VenueDetail } from "@synan/mock/command";
import { ActionButton, Button, Field, Select, TextInput, buttonClass, cn } from "@synan/ui/components";
import { Notice, errorCopy, fieldErrors } from "../../kit";
import { configure } from "../../live/backend";
import { gateNumbers, sortGates } from "./markers";

type GateKind = "perimeter" | "room";

/** Ask the panel to open the Add gate form, prefilled. `seq` changes on every request. */
export interface GateRequest {
  seq: number;
  kind?: GateKind;
  zoneId?: string;
  roomId?: string;
}

const DIRECTION_OPTIONS: { value: CheckpointDirection; label: string; description: string }[] = [
  { value: "in", label: "Entry", description: "Scans admit people into the venue or room." },
  { value: "out", label: "Exit", description: "Scans record people leaving." },
  { value: "both", label: "Entry & exit", description: "Staff can switch between entry and exit on the scanner." },
];

const DIRECTION_LABEL: Record<CheckpointDirection, string> = {
  in: "Entry",
  out: "Exit",
  both: "Entry and exit",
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

const ADD = cn(buttonClass("quiet", "compact"), "-ml-3");

export function GatesPanel({
  detail,
  dirty,
  request,
  selectedGate,
  onSelectGate,
  onCreated,
}: {
  detail: VenueDetail;
  dirty: boolean;
  /** From the map's + Gate tool or the toolbar: open the form for this zone or room. */
  request: GateRequest | null;
  selectedGate: string | null;
  onSelectGate: (id: string | null) => void;
  onCreated: (checkpoint: Checkpoint) => void;
}) {
  const labelInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listHeadId = useId();
  const doorsHeadId = useId();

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
  const sortedGates = useMemo(() => sortGates(checkpoints), [checkpoints]);
  const numbers = useMemo(() => gateNumbers(checkpoints), [checkpoints]);

  const buildInitialDraft = (override?: { kind?: GateKind; roomId?: string; zoneId?: string }): GateDraft => {
    const wantRoom =
      override?.kind === "room" ||
      (override?.kind === undefined && perimeterGates.length > 0 && doorlessRooms.length > 0);
    const chosenRoom = override?.roomId
      ? roomById.get(override.roomId)
      : wantRoom
        ? doorlessRooms[0] ?? publishedRooms[0]
        : publishedRooms[0];
    const kind: GateKind = wantRoom && chosenRoom ? "room" : "perimeter";
    const zoneId =
      kind === "room" && chosenRoom
        ? chosenRoom.zone_id
        : override?.zoneId && zoneById.has(override.zoneId)
          ? override.zoneId
          : (publishedZones[0]?.id ?? "");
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
  /** The room whose one-click door is being added, and what went wrong with the last one. */
  const [addingDoor, setAddingDoor] = useState<string | null>(null);
  const [doorProblem, setDoorProblem] = useState<string | null>(null);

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

  const openFor = (override?: { kind?: GateKind; roomId?: string; zoneId?: string }) => {
    setForm(buildInitialDraft(override));
    setErrors({});
    setProblem(null);
    setRecentNotice(null);
    setFormOpen(true);
    window.requestAnimationFrame(() => labelInputRef.current?.focus());
  };

  useEffect(() => {
    if (!request || publishedZones.length === 0) return;
    openFor(request);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.seq]);

  // A marker chosen on the map: bring its row into view (no smooth scroll: the admin does not animate).
  useEffect(() => {
    if (!selectedGate) return;
    listRef.current?.querySelector<HTMLElement>(`[data-gate="${selectedGate}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selectedGate]);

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

  const focusGate = (id: string) =>
    window.requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-gate="${id}"]`)?.focus());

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
      focusGate(created.id);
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

  /** One click: a door on this room with the form's defaults. */
  const addDoor = async (roomId: string) => {
    const room = roomById.get(roomId);
    if (!room || addingDoor) return;
    setAddingDoor(room.id);
    setDoorProblem(null);
    setRecentNotice(null);
    try {
      const created = await configure.createCheckpoint({
        venue_id: detail.venue.id,
        zone_id: room.zone_id,
        room_id: room.id,
        direction: "both",
        perimeter: false,
        hardware_id: null,
        label: defaultLabel("room", room.name, perimeterGates.length),
      });
      onCreated(created);
      setRecentNotice(`${created.label} added. It counts who is inside ${room.name}.`);
      focusGate(created.id);
    } catch (error) {
      const fields = Object.values(fieldErrors(error));
      const copy = errorCopy(error);
      setDoorProblem(fields[0] ?? `${copy.title}. ${copy.message}`);
    } finally {
      setAddingDoor(null);
    }
  };

  const closeForm = () => {
    setFormOpen(false);
    setErrors({});
    setProblem(null);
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
      meta: [zone?.name, hasDoor ? "has a door" : undefined].filter(Boolean).join(" · "),
    };
  });

  const summaryParts: string[] = [];
  if (perimeterGates.length > 0) summaryParts.push(`${perimeterGates.length} ${perimeterGates.length === 1 ? "gate" : "gates"}`);
  if (doorGates.length > 0) summaryParts.push(`${doorGates.length} ${doorGates.length === 1 ? "door" : "doors"}`);

  return (
    <div className="flex flex-col gap-5">
      {publishedZones.length === 0 ? <Notice>Publish at least one zone first: gates attach to the published layout.</Notice> : null}

      {dirty && publishedZones.length > 0 ? (
        <Notice>Gates attach to published zones and rooms. Publish your changes first if a gate belongs on a new zone or room.</Notice>
      ) : null}

      {publishedZones.length > 0 && perimeterGates.length === 0 && !formOpen ? (
        <Notice tone="warning">No gate into the venue yet. QR passes are accepted only at gates, and registration desks need one too.</Notice>
      ) : null}

      {recentNotice ? (
        <p className="text-13">
          {recentNotice}
        </p>
      ) : null}

      <section aria-labelledby={listHeadId}>
        <h3 id={listHeadId} className="flex items-baseline justify-between gap-2 pb-1 text-13 font-medium">
          Gates and doors
          <span className="text-12 font-normal text-muted-foreground">{summaryParts.join(" · ") || "None yet"}</span>
        </h3>
        {sortedGates.length > 0 ? (
          <ul ref={listRef} aria-labelledby={listHeadId}>
            {sortedGates.map((gate) => {
              const zone = zoneById.get(gate.zone_id);
              const room = gate.room_id ? roomById.get(gate.room_id) : undefined;
              const chosen = gate.id === selectedGate;
              const short = numbers.get(gate.id);
              return (
                <li key={gate.id}>
                  <button
                    type="button"
                    data-gate={gate.id}
                    aria-pressed={chosen}
                    onClick={() => onSelectGate(chosen ? null : gate.id)}
                    className={cn(
                      "relative grid w-full grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-2 py-2.5 pr-1 text-left text-13 shadow-[inset_0_-1px_0_var(--rule)] hover:bg-surface-2",
                      "before:absolute before:inset-y-1.5 before:-left-2 before:w-0.5",
                      chosen ? "bg-surface-2 before:bg-brand" : "before:bg-transparent",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 grid place-items-center font-mono text-[10px] leading-none font-semibold",
                        gate.perimeter ? "size-5.5 bg-foreground text-background" : "ml-0.5 size-4 bg-background shadow-[inset_0_0_0_1.5px_var(--foreground)]",
                      )}
                    >
                      {short ?? ""}
                    </span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="min-w-0 truncate">
                          <span className="font-medium">{gate.label}</span>
                          <span className="text-muted-foreground"> · {room ? room.name : (zone?.name ?? "Zone")}</span>
                        </span>
                        <span className="text-12 text-muted-foreground">
                          {DIRECTION_LABEL[gate.direction]} · {gate.perimeter ? "QR and wristbands" : "wristbands"}
                        </span>
                      </span>
                      <span className="mt-0.5 block truncate text-12 text-muted-foreground">
                        {gate.perimeter ? `${short ?? "Gate"} on the map` : "Door, counts the room"} ·{" "}
                        {gate.hardware_id ? <span className="font-mono text-foreground/80">{gate.hardware_id}</span> : "Phone or tablet"}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="py-2 text-12 text-muted-foreground">No gates yet. Add the way in first: a gate into the venue.</p>
        )}

        {!formOpen ? (
          <button type="button" className={cn(ADD, "mt-1")} disabled={publishedZones.length === 0} onClick={() => openFor()}>
            <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
            Add gate
          </button>
        ) : null}
      </section>

      {formOpen && publishedZones.length > 0 ? (
        <form noValidate aria-label="Add gate" onSubmit={(event: FormEvent) => event.preventDefault()} className="flex flex-col gap-4 pt-1">
          <div className="ledger-head flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-13 font-medium">New gate</h3>
            <button type="button" onClick={closeForm} className="text-12 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              Cancel
            </button>
          </div>

          <div className="grid gap-2" role="radiogroup" aria-label="Gate type">
            <button
              type="button"
              role="radio"
              aria-checked={form.kind === "perimeter"}
              onClick={() => setKind("perimeter")}
              className={cn(
                "flex flex-col items-start gap-1 px-3 py-2.5 text-left",
                form.kind === "perimeter" ? "bg-surface-2 shadow-[inset_0_0_0_2px_var(--brand)]" : "bg-surface-2/60 hover:bg-surface-2",
              )}
            >
              <span className="text-13 font-medium">Gate into the venue</span>
              <span className="text-12 text-muted-foreground">Accepts QR passes and wristbands at entry, exit or the desk.</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={form.kind === "room"}
              disabled={publishedRooms.length === 0}
              onClick={() => setKind("room")}
              className={cn(
                "flex flex-col items-start gap-1 px-3 py-2.5 text-left disabled:cursor-not-allowed disabled:opacity-50",
                form.kind === "room" ? "bg-surface-2 shadow-[inset_0_0_0_2px_var(--brand)]" : "bg-surface-2/60 hover:bg-surface-2",
              )}
            >
              <span className="text-13 font-medium">Room door</span>
              <span className="text-12 text-muted-foreground">
                {publishedRooms.length > 0 ? "Counts who is inside a room when people tap their wristbands." : "Publish at least one room to add a door."}
              </span>
            </button>
          </div>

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
            <Field label="Zone" id="gate-zone" error={errors.zone_id} hint="Where this gate opens into.">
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
            <Select options={DIRECTION_OPTIONS} value={form.direction} onChange={(direction) => setForm((cur) => ({ ...cur, direction }))} />
          </Field>

          <Field label="Reader ID" id="gate-hardware-id" optional error={errors.hardware_id} hint="Leave blank for phone or tablet scanners.">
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

          {problem ? <Notice tone="danger">{problem}</Notice> : null}

          <div className="flex flex-wrap items-center gap-3">
            <ActionButton type="submit" variant="primary" size="compact" reward doneLabel="Gate added" failedLabel="Check the fields" action={submit}>
              Create gate
            </ActionButton>
            <Button size="compact" variant="quiet" onClick={closeForm}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {publishedRooms.length > 0 ? (
        <section aria-labelledby={doorsHeadId}>
          <h3 id={doorsHeadId} className="text-13 font-medium">
            Rooms with no door
          </h3>
          {doorlessRooms.length > 0 ? (
            <>
              <p className="mt-0.5 text-12 text-muted-foreground">Add a door to count who is inside. One click each.</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {doorlessRooms.map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    disabled={addingDoor !== null}
                    aria-label={`Add a door to ${room.name}`}
                    onClick={() => void addDoor(room.id)}
                    className="inline-flex min-h-8 items-center gap-1 bg-surface-2 px-2.5 text-13 text-foreground hover:bg-surface-3 disabled:cursor-wait disabled:opacity-60 pointer-coarse:min-h-11"
                  >
                    <Plus size={12} strokeWidth={1.5} aria-hidden="true" />
                    {addingDoor === room.id ? `Adding ${room.name}…` : room.name}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p className="mt-0.5 text-12 text-muted-foreground">Every published room has a door.</p>
          )}
          {doorProblem ? (
            <div className="mt-2">
              <Notice tone="danger">{doorProblem}</Notice>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
