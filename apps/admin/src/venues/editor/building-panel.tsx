/**
 * D3 part 1, Building (`/venues/:id?part=building`): the venue's name, city and time zone (shown;
 * they are set when the venue is created and there is no call to change them here) and its floors,
 * from the bottom up. Floors are part of the layout draft: rename, add, move up or down, and
 * remove a floor that has no zones on it. Nothing changes for gates until Publish layout.
 *
 * Every control is a button or a field, so it all works from the keyboard and on touch. Focus
 * follows the floor that moved, and a new floor's name field takes focus.
 */
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { TextInput, buttonClass, cn } from "@synan/ui/components";
import type { VenueDetail } from "@synan/mock/command";
import { zoneLabel } from "../../kit";
import { iconButtonClass } from "../floors-field";
import type { Layout } from "./model";

export interface FloorCommands {
  onAddFloor: () => string;
  onRenameFloor: (id: string, name: string) => void;
  onMoveFloor: (id: string, by: -1 | 1) => void;
  onRemoveFloor: (id: string) => void;
}

export function BuildingPanel({
  detail,
  layout,
  floorErrors,
  commands,
  onNext,
}: {
  detail: VenueDetail;
  layout: Layout;
  /** A message per floor id, from the draft's checks. */
  floorErrors: Record<string, string>;
  commands: FloorCommands;
  onNext: () => void;
}) {
  const refs = useRef(new Map<string, HTMLElement | null>());
  const [focus, setFocus] = useState<string | null>(null);
  const v = detail.venue;

  useEffect(() => {
    if (!focus) return;
    refs.current.get(focus)?.focus();
    setFocus(null);
  }, [focus]);

  const ref = (key: string) => (el: HTMLElement | null) => {
    refs.current.set(key, el);
  };

  const facts: [string, string][] = [
    ["Name", v.name],
    ["City", v.city || "Not given"],
    ["Time zone", zoneLabel(v.timezone)],
  ];

  return (
    <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-[minmax(6rem,auto)_minmax(0,1fr)] text-13">
        {facts.map(([key, value]) => (
          <div key={key} className="contents">
            <dt className="py-2 text-12 text-muted-foreground shadow-[inset_0_-1px_0_var(--rule)]">{key}</dt>
            <dd className="min-w-0 py-2 pl-3 shadow-[inset_0_-1px_0_var(--rule)]">{value}</dd>
          </div>
        ))}
      </dl>

      <fieldset className="min-w-0">
        <legend className="pb-1 text-13 font-medium">Floors, from the bottom up</legend>
        <ol>
          {layout.floors.map((floor, index) => {
            const zones = layout.zones.filter((z) => z.floorId === floor.id).length;
            const name = floor.name.trim() || `floor ${index + 1}`;
            const error = floorErrors[floor.id];
            return (
              <li key={floor.id} className="py-1.5 shadow-[inset_0_-1px_0_var(--rule)]">
                <div className="flex items-center gap-2">
                  <TextInput
                    ref={ref(`${floor.id}:input`)}
                    aria-label={`Floor ${index + 1} name`}
                    aria-describedby={error ? `floor-${floor.id}-error` : `floor-${floor.id}-zones`}
                    invalid={Boolean(error)}
                    value={floor.name}
                    maxLength={50}
                    onChange={(event) => commands.onRenameFloor(floor.id, event.target.value)}
                  />
                  <span id={`floor-${floor.id}-zones`} className="w-14 shrink-0 text-right text-12 text-muted-foreground">
                    {zones} {zones === 1 ? "zone" : "zones"}
                  </span>
                  <span className="flex shrink-0 items-center">
                    <button
                      type="button"
                      ref={ref(`${floor.id}:up`)}
                      className={iconButtonClass}
                      aria-label={`Move ${name} up`}
                      disabled={index === 0}
                      onClick={() => {
                        commands.onMoveFloor(floor.id, -1);
                        setFocus(`${floor.id}:${index - 1 === 0 ? "down" : "up"}`);
                      }}
                    >
                      <ArrowUp size={14} strokeWidth={1.5} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      ref={ref(`${floor.id}:down`)}
                      className={iconButtonClass}
                      aria-label={`Move ${name} down`}
                      disabled={index === layout.floors.length - 1}
                      onClick={() => {
                        commands.onMoveFloor(floor.id, 1);
                        setFocus(`${floor.id}:${index + 1 === layout.floors.length - 1 ? "up" : "down"}`);
                      }}
                    >
                      <ArrowDown size={14} strokeWidth={1.5} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={cn(iconButtonClass, "hover:text-destructive")}
                      aria-label={`Remove ${name}`}
                      disabled={zones > 0 || layout.floors.length <= 1}
                      title={zones > 0 ? "Move or delete its zones first" : layout.floors.length <= 1 ? "A venue needs at least one floor" : undefined}
                      onClick={() => {
                        commands.onRemoveFloor(floor.id);
                        const neighbour = layout.floors[index - 1] ?? layout.floors[index + 1];
                        setFocus(neighbour ? `${neighbour.id}:input` : "add");
                      }}
                    >
                      <X size={14} strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  </span>
                </div>
                {error ? (
                  <p id={`floor-${floor.id}-error`} className="mt-1 text-12 text-destructive">
                    {error}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          ref={ref("add")}
          onClick={() => setFocus(`${commands.onAddFloor()}:input`)}
          className={cn(buttonClass("quiet", "compact"), "mt-1 -ml-3")}
        >
          <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
          Add floor
        </button>
        <p className="mt-1 text-12 text-muted-foreground">A floor with zones on it cannot be removed. Move or delete its zones first.</p>
      </fieldset>

      <p className="flex flex-wrap items-baseline gap-x-2 pt-3 text-13 shadow-[inset_0_2px_0_var(--foreground)]">
        Next: name the spaces people move between.
        <button type="button" onClick={onNext} className="underline decoration-foreground/30 underline-offset-4 hover:decoration-brand">
          Go to Spaces
        </button>
      </p>
    </div>
  );
}
