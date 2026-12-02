/**
 * D3 part 2, Spaces (`/venues/:id?part=spaces`): zones grouped by floor, each with its rooms
 * beneath it and each room's capacity editable in place. "Add room to <zone>" and "Add zone to
 * <floor>" work without drawing: the new space is put in a free spot of its zone (or of the grid)
 * by the editor, then named here. The selected zone shows its tools: rename, move up or down (across
 * floors at the ends) and delete. Selecting a room opens its warn and stop levels below the list.
 *
 * The list is also the keyboard and screen-reader way into the layout: every zone and room is a
 * button that selects it, on the map too.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { TextInput, buttonClass, cn } from "@synan/ui/components";
import { iconButtonClass } from "../floors-field";
import { orderZones, type Layout, type Selection } from "./model";

export interface SpacesCommands {
  onSelect: (selection: Selection) => void;
  onAddZone: (floorId: string) => void;
  onAddRoom: (zoneId: string) => void;
  onRenameZone: (id: string, name: string) => void;
  onMoveZone: (id: string, by: -1 | 1) => void;
  onDeleteZone: (id: string) => void;
  onCapacity: (roomId: string, capacity: string) => void;
}

const ADD = cn(buttonClass("quiet", "compact"), "-ml-3 text-foreground");

export function SpacesPanel({
  layout,
  selection,
  invalid,
  capacityErrors,
  marks,
  commands,
}: {
  layout: Layout;
  selection: Selection;
  invalid: Set<string>;
  /** Room ids whose capacity needs fixing. */
  capacityErrors: Set<string>;
  marks: Map<string, "new" | "changed">;
  commands: SpacesCommands;
}) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const zones = orderZones(layout.floors, layout.zones);

  return (
    <div className="flex flex-col gap-2">
      {layout.floors.map((floor) => {
        const onFloor = zones.filter((z) => z.floorId === floor.id);
        const headId = `spaces-floor-${floor.id}`;
        const floorName = floor.name.trim() || "Unnamed floor";
        return (
          <section key={floor.id} aria-labelledby={headId}>
            <h3 id={headId} className="pt-3 pb-1 font-mono text-12 tracking-[0.08em] text-muted-foreground uppercase">
              {floorName}
            </h3>
            {onFloor.length === 0 ? <p className="py-1 text-12 text-muted-foreground">No zones on this floor yet.</p> : null}
            <ul>
              {onFloor.map((zone) => {
                const index = zones.indexOf(zone);
                const rooms = layout.rooms.filter((r) => r.zoneId === zone.id);
                const zoneSelected = selection?.kind === "zone" && selection.id === zone.id;
                const zoneName = zone.name.trim() || "Unnamed zone";
                return (
                  <li key={zone.id}>
                    {renaming === zone.id ? (
                      <div className="py-1">
                        <InlineName
                          label="Zone name"
                          initial={zone.name}
                          onDone={(name) => {
                            if (name !== null) commands.onRenameZone(zone.id, name);
                            setRenaming(null);
                          }}
                        />
                      </div>
                    ) : (
                      <Row
                        selected={zoneSelected}
                        invalid={invalid.has(zone.id)}
                        mark={marks.get(zone.id)}
                        onClick={() => commands.onSelect({ kind: "zone", id: zone.id })}
                        label={<span className="font-medium">{zoneName}</span>}
                        meta={`zone · ${rooms.length} ${rooms.length === 1 ? "room" : "rooms"}`}
                      />
                    )}

                    {zoneSelected && renaming !== zone.id ? (
                      <div role="group" aria-label={`${zoneName} tools`} className="flex items-center gap-0.5 py-1 shadow-[inset_0_-1px_0_var(--rule)]">
                        <button type="button" className={iconButtonClass} aria-label={`Rename ${zoneName}`} onClick={() => setRenaming(zone.id)}>
                          <Pencil size={13} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={iconButtonClass}
                          aria-label={`Move ${zoneName} up`}
                          disabled={index === 0 && layout.floors[0]?.id === zone.floorId}
                          onClick={() => commands.onMoveZone(zone.id, -1)}
                        >
                          <ArrowUp size={14} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className={iconButtonClass}
                          aria-label={`Move ${zoneName} down`}
                          disabled={index === zones.length - 1 && layout.floors[layout.floors.length - 1]?.id === zone.floorId}
                          onClick={() => commands.onMoveZone(zone.id, 1)}
                        >
                          <ArrowDown size={14} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                        <span className="flex-1" />
                        <button
                          type="button"
                          className={cn(iconButtonClass, "hover:text-destructive")}
                          aria-label={`Delete ${zoneName}`}
                          onClick={() => commands.onDeleteZone(zone.id)}
                        >
                          <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      </div>
                    ) : null}

                    <ul aria-label={`Rooms in ${zoneName}`}>
                      {rooms.map((room) => {
                        const roomName = room.name.trim() || "Unnamed room";
                        const selected = selection?.kind === "room" && selection.id === room.id;
                        return (
                          <li
                            key={room.id}
                            className={cn(
                              "relative flex items-center gap-2 pl-4 shadow-[inset_0_-1px_0_var(--rule)]",
                              "before:absolute before:inset-y-1.5 before:left-0 before:w-0.5",
                              selected ? "bg-surface-2 before:bg-brand" : "before:bg-transparent",
                            )}
                          >
                            <button
                              type="button"
                              aria-current={selected ? "true" : undefined}
                              onClick={() => commands.onSelect({ kind: "room", id: room.id })}
                              className="flex min-h-10 min-w-0 flex-1 items-center gap-1.5 text-left text-13 hover:underline hover:decoration-foreground/30 hover:underline-offset-4 pointer-coarse:min-h-11"
                            >
                              <span className={cn("truncate", invalid.has(room.id) && "text-destructive")}>{roomName}</span>
                              {invalid.has(room.id) ? <span className="sr-only">, needs fixing</span> : null}
                              <Mark mark={marks.get(room.id)} />
                            </button>
                            <span className="flex shrink-0 items-center gap-1.5 py-1">
                              <span className="block w-20">
                                <TextInput
                                  aria-label={`Capacity of ${roomName}, people`}
                                  value={room.capacity}
                                  inputMode="numeric"
                                  invalid={capacityErrors.has(room.id)}
                                  className="text-right font-mono tabular-nums"
                                  onChange={(event) => commands.onCapacity(room.id, event.target.value.replace(/[^\d]/g, "").slice(0, 6))}
                                />
                              </span>
                              <span aria-hidden="true" className="text-12 text-muted-foreground">
                                people
                              </span>
                            </span>
                          </li>
                        );
                      })}
                      <li className="pl-4">
                        <button type="button" className={ADD} onClick={() => commands.onAddRoom(zone.id)}>
                          <Plus size={14} strokeWidth={1.5} aria-hidden="true" className="text-muted-foreground" />
                          Add room to {zoneName}
                        </button>
                      </li>
                    </ul>
                  </li>
                );
              })}
            </ul>
            <button type="button" className={ADD} onClick={() => commands.onAddZone(floor.id)}>
              <Plus size={14} strokeWidth={1.5} aria-hidden="true" className="text-muted-foreground" />
              Add zone to {floorName}
            </button>
          </section>
        );
      })}
    </div>
  );
}

function Mark({ mark }: { mark?: "new" | "changed" }) {
  if (!mark) return null;
  return <span className="shrink-0 text-12 text-muted-foreground">{mark === "new" ? "New" : "Edited"}</span>;
}

function Row({
  label,
  meta,
  selected,
  invalid,
  mark,
  onClick,
}: {
  label: ReactNode;
  meta: string;
  selected: boolean;
  invalid: boolean;
  mark?: "new" | "changed";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      onClick={onClick}
      className={cn(
        "relative grid min-h-10 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-left text-13 shadow-[inset_0_-1px_0_var(--rule)] pointer-coarse:min-h-11",
        "before:absolute before:inset-y-1.5 before:-left-2 before:w-0.5",
        selected ? "bg-surface-2 before:bg-brand" : "hover:bg-surface-2 before:bg-transparent",
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span className={cn("truncate", invalid && "text-destructive")}>{label}</span>
        {invalid ? <span className="sr-only">, needs fixing</span> : null}
        <Mark mark={mark} />
      </span>
      <span className="text-12 text-muted-foreground">{meta}</span>
    </button>
  );
}

/** Rename in place: Enter or leaving the field keeps it, Escape puts it back. Empty is refused. */
function InlineName({ label, initial, onDone }: { label: string; initial: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const commit = () => {
    if (done.current) return;
    if (!value.trim()) {
      setError("A name is needed. Escape keeps the old one.");
      input.current?.focus();
      return;
    }
    done.current = true;
    onDone(value.trim());
  };

  return (
    <div className="min-w-0 flex-1">
      <TextInput
        ref={input}
        aria-label={label}
        value={value}
        maxLength={200}
        invalid={Boolean(error)}
        aria-describedby={error ? "inline-name-error" : undefined}
        onChange={(event) => {
          setValue(event.target.value);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            done.current = true;
            onDone(null);
          }
        }}
        onBlur={() => {
          if (!done.current && value.trim()) commit();
          else if (!done.current) {
            done.current = true;
            onDone(null);
          }
        }}
      />
      {error ? (
        <p id="inline-name-error" className="mt-1 text-12 text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
