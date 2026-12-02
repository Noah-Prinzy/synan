/**
 * Where gates and doors are drawn on D3's map. A gate that already carries a grid position (the
 * contract's optional `position`) is drawn there. Otherwise its place is derived, never stored: a
 * perimeter gate sits on the edge of its zone that faces the outside of the grid (the nearest grid
 * boundary, never the top edge, which carries the zone's name), and a room door on the bottom
 * edge of its room. Several on the same edge are spread evenly along it. Positions are in grid units, so the canvas scales them like everything else.
 *
 * Perimeter gates are numbered G1, G2… in the same order as the gate list (by name), so the
 * label on the map and the label in the list always agree.
 */
import type { Checkpoint } from "@synan/contracts/rest";
import type { Layout, Rect } from "./model";

export interface GateMarker {
  id: string;
  /** "G1" for a perimeter gate; "" for a room door, which is drawn as an outlined square. */
  short: string;
  kind: "gate" | "door";
  /** Centre of the marker, grid units. */
  x: number;
  y: number;
  /** Spoken name: "Gate G1, Main Entrance, Courtyard". */
  name: string;
}

/** Perimeter gates first, then doors, each by name: the gate list's order. */
export function sortGates(checkpoints: Checkpoint[]): Checkpoint[] {
  return [...checkpoints].sort((a, b) => {
    if (a.perimeter !== b.perimeter) return a.perimeter ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
}

/** "G1", "G2"… for perimeter gates, by gate id. */
export function gateNumbers(checkpoints: Checkpoint[]): Map<string, string> {
  const out = new Map<string, string>();
  let n = 0;
  for (const gate of sortGates(checkpoints)) if (gate.perimeter) out.set(gate.id, `G${++n}`);
  return out;
}

type Edge = "left" | "top" | "right" | "bottom";

/**
 * The edge of a zone closest to the outside of the grid; ties go left, bottom, right. The top edge
 * is never used: it carries the zone's name, which a marker would cover.
 */
export function outerEdge(rect: Rect, grid: { w: number; h: number }): Edge {
  const gaps: [Edge, number][] = [
    ["left", rect.x],
    ["bottom", grid.h - (rect.y + rect.h)],
    ["right", grid.w - (rect.x + rect.w)],
  ];
  let best = gaps[0] as [Edge, number];
  for (const gap of gaps) if (gap[1] < best[1] - 0.001) best = gap;
  return best[0];
}

/** The point `t` (0–1) of the way along an edge of `rect`. */
function along(rect: Rect, edge: Edge, t: number): { x: number; y: number } {
  switch (edge) {
    case "left":
      return { x: rect.x, y: rect.y + rect.h * t };
    case "right":
      return { x: rect.x + rect.w, y: rect.y + rect.h * t };
    case "top":
      return { x: rect.x + rect.w * t, y: rect.y };
    default:
      return { x: rect.x + rect.w * t, y: rect.y + rect.h };
  }
}

/**
 * One marker per gate whose zone (and room, for a door) is still in the draft. A gate on a zone or
 * room deleted in the draft is not drawn: it has nowhere to sit until the change is published or
 * discarded.
 */
export function gateMarkers(checkpoints: Checkpoint[], layout: Layout, grid: { w: number; h: number }): GateMarker[] {
  const numbers = gateNumbers(checkpoints);
  const sorted = sortGates(checkpoints);
  const out: GateMarker[] = [];

  const byZone = new Map<string, Checkpoint[]>();
  const byRoom = new Map<string, Checkpoint[]>();
  for (const gate of sorted) {
    if (gate.perimeter || !gate.room_id) {
      const list = byZone.get(gate.zone_id) ?? [];
      list.push(gate);
      byZone.set(gate.zone_id, list);
    } else {
      const list = byRoom.get(gate.room_id) ?? [];
      list.push(gate);
      byRoom.set(gate.room_id, list);
    }
  }

  for (const [zoneId, gates] of byZone) {
    const zone = layout.zones.find((z) => z.id === zoneId);
    if (!zone) continue;
    const edge = outerEdge(zone.rect, grid);
    gates.forEach((gate, i) => {
      const at = gate.position ? { x: gate.position.x, y: gate.position.y } : along(zone.rect, edge, (i + 1) / (gates.length + 1));
      const short = numbers.get(gate.id) ?? "";
      out.push({
        id: gate.id,
        short,
        kind: gate.perimeter ? "gate" : "door",
        ...at,
        name: `${gate.perimeter ? `Gate ${short}` : "Door"}, ${gate.label}, ${zone.name.trim() || "Unnamed zone"}`,
      });
    });
  }

  for (const [roomId, gates] of byRoom) {
    const room = layout.rooms.find((r) => r.id === roomId);
    if (!room) continue;
    gates.forEach((gate, i) => {
      const at = gate.position ? { x: gate.position.x, y: gate.position.y } : along(room.rect, "bottom", (i + 1) / (gates.length + 1));
      out.push({ id: gate.id, short: "", kind: "door", ...at, name: `Door, ${gate.label}, ${room.name.trim() || "Unnamed room"}` });
    });
  }
  return out;
}
