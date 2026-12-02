/**
 * The venue's rooms as a small plan for the wizard's preview (D5 step 2): the rooms the event
 * uses are filled in ink, the others stay a faint tint. Drawn from the shapes on the venue's
 * grid, cropped to what is drawn; a venue whose rooms are not all drawn shows a plain grid of
 * room names instead. Static: no selection, no hover, no animation.
 */
import type { Geometry } from "@synan/contracts/rest";
import type { VenueDetail } from "@synan/mock/command";
import { cn } from "@synan/ui/components";
import { formatNumber } from "@synan/ui/data";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function boxOf(shape: Geometry): Box | null {
  if (!shape) return null;
  if (shape.kind === "rect") return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
  const xs = shape.points.map(([x]) => x);
  const ys = shape.points.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Room id → the capacity this event uses there. */
export function VenueMap({ venue, chosen }: { venue: VenueDetail; chosen: Map<string, number> }) {
  const names = venue.rooms.filter((room) => chosen.has(room.id)).map((room) => room.name);
  const label =
    venue.rooms.length === 0
      ? `${venue.venue.name} has no rooms yet`
      : `Plan of ${venue.venue.name}: ${names.length} of ${venue.rooms.length} rooms chosen${names.length ? `: ${names.join(", ")}` : ""}`;

  const roomBoxes = venue.rooms.map((room) => ({ room, box: boxOf(room.geometry) }));
  const drawn = roomBoxes.length > 0 && roomBoxes.every((entry) => entry.box && entry.box.w > 0 && entry.box.h > 0);

  if (!drawn) {
    return (
      <ul role="img" aria-label={label} className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        {venue.rooms.map((room) => {
          const on = chosen.has(room.id);
          return (
            <li key={room.id} aria-hidden="true" className={cn("min-w-0 px-2 py-2.5 text-12", on ? "bg-foreground text-background" : "bg-foreground/[0.06] text-foreground")}>
              <span className="block truncate">{room.name}</span>
              <span className="font-mono text-11 tabular-nums opacity-80">{formatNumber(chosen.get(room.id) ?? room.capacity)}</span>
            </li>
          );
        })}
      </ul>
    );
  }

  const zoneBoxes = venue.zones.map((zone) => ({ zone, box: boxOf(zone.geometry) }));
  const all = [...roomBoxes.map((entry) => entry.box), ...zoneBoxes.map((entry) => entry.box)].filter((b): b is Box => b !== null);
  const minX = Math.min(...all.map((b) => b.x));
  const minY = Math.min(...all.map((b) => b.y));
  const w = Math.max(...all.map((b) => b.x + b.w)) - minX;
  const h = Math.max(...all.map((b) => b.y + b.h)) - minY;
  const place = (b: Box) => ({
    left: `${((b.x - minX) / w) * 100}%`,
    top: `${((b.y - minY) / h) * 100}%`,
    width: `${(b.w / w) * 100}%`,
    height: `${(b.h / h) * 100}%`,
  });
  const manyFloors = venue.floors.length > 1;

  return (
    <div role="img" aria-label={label} className="relative w-full" style={{ aspectRatio: `${w} / ${h}` }}>
      {zoneBoxes.map(({ zone, box }) =>
        box ? (
          <div key={zone.id} aria-hidden="true" className="absolute bg-foreground/[0.04]" style={place(box)}>
            <span className="absolute top-1 left-1.5 truncate text-11 text-muted-foreground">
              {zone.name}
              {manyFloors && zone.floor ? ` · ${zone.floor}` : ""}
            </span>
          </div>
        ) : null,
      )}
      {roomBoxes.map(({ room, box }) => {
        const on = chosen.has(room.id);
        return box ? (
          <div
            key={room.id}
            aria-hidden="true"
            className={cn(
              "absolute flex flex-col justify-between overflow-hidden p-1.5 text-11 leading-tight shadow-[inset_0_0_0_1px_var(--color-background)]",
              on ? "bg-foreground text-background" : "bg-foreground/[0.08] text-foreground",
            )}
            style={place(box)}
          >
            <span className="truncate">{room.name}</span>
            <span className="font-mono tabular-nums opacity-80">{formatNumber(chosen.get(room.id) ?? room.capacity)}</span>
          </div>
        ) : null;
      })}
    </div>
  );
}
