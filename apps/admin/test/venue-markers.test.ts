/**
 * Where the venue editor (D3) draws gates and doors (venues/editor/markers.ts): derived from the
 * zone or room rectangle, never stored, and numbered the same way as the gate list.
 */
import { describe, expect, it } from "vitest";
import type { Checkpoint } from "@synan/contracts/rest";
import { gateMarkers, gateNumbers, outerEdge } from "../src/venues/editor/markers";
import type { Layout } from "../src/venues/editor/model";

const grid = { w: 96, h: 60 };

const gate = (id: string, label: string, zone_id: string, extra: Partial<Checkpoint> = {}): Checkpoint => ({
  id,
  venue_id: "v",
  zone_id,
  room_id: null,
  direction: "both",
  perimeter: true,
  hardware_id: null,
  label,
  ...extra,
});

const layout: Layout = {
  floors: [{ id: "f", name: "Ground" }],
  zones: [
    { id: "west", name: "Courtyard", floorId: "f", rect: { x: 2, y: 4, w: 40, h: 50 } },
    { id: "east", name: "Studios", floorId: "f", rect: { x: 56, y: 4, w: 38, h: 30 } },
  ],
  rooms: [
    {
      id: "stage",
      zoneId: "west",
      name: "Stage",
      capacity: "300",
      warn: "240",
      stop: "300",
      continuous: false,
      policy: "block",
      rect: { x: 4, y: 10, w: 20, h: 20 },
    },
  ],
};

describe("venue editor gate markers", () => {
  it("picks the zone edge nearest the outside of the grid, never the top", () => {
    expect(outerEdge({ x: 2, y: 4, w: 40, h: 50 }, grid)).toBe("left");
    expect(outerEdge({ x: 56, y: 4, w: 38, h: 30 }, grid)).toBe("right");
    expect(outerEdge({ x: 30, y: 0, w: 20, h: 55 }, grid)).toBe("bottom");
  });

  it("numbers perimeter gates G1, G2… in the gate list's order, doors unnumbered", () => {
    const numbers = gateNumbers([
      gate("b", "North gate", "east"),
      gate("d", "Stage door", "west", { perimeter: false, room_id: "stage" }),
      gate("a", "Main entrance", "west"),
    ]);
    expect(numbers.get("a")).toBe("G1");
    expect(numbers.get("b")).toBe("G2");
    expect(numbers.has("d")).toBe(false);
  });

  it("puts a gate on its zone's outer edge, a door on its room's bottom edge, and honours a stored position", () => {
    const markers = gateMarkers(
      [
        gate("a", "Main entrance", "west"),
        gate("d", "Stage door", "west", { perimeter: false, room_id: "stage" }),
        gate("p", "Placed gate", "east", { position: { x: 70, y: 34 } } as Partial<Checkpoint>),
      ],
      layout,
      grid,
    );
    const byId = new Map(markers.map((m) => [m.id, m]));
    expect(byId.get("a")).toMatchObject({ kind: "gate", short: "G1", x: 2 });
    expect(byId.get("d")).toMatchObject({ kind: "door", short: "", y: 30 });
    expect(byId.get("p")).toMatchObject({ x: 70, y: 34 });
  });

  it("draws nothing for a gate whose zone was deleted in the draft", () => {
    expect(gateMarkers([gate("x", "Lost gate", "gone")], layout, grid)).toEqual([]);
  });
});
