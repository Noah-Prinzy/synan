/**
 * D3 · Spatial editor `/venues/:id` (docs/06 §2.3). One page in four labelled parts, as tabs:
 * 1 Building (name, city, time zone, floors), 2 Spaces (zones and rooms by floor, capacity in
 * place, add by button without drawing), 3 Map (the drawing tools and the selection's details),
 * 4 Gates and doors (the gate list, Add gate, one-click doors). The map stays beside the left
 * panel in every part; only the panel changes. The part is kept in the URL (`?part=gates`) so a
 * link lands on it; `#gates` (from the overview) opens part 4.
 *
 * Every layout change is a local draft (floors, zones, rooms) until Publish layout, in the bar at
 * the foot of the page, which shows a plain-words summary of what changed first and is checked
 * against the version the draft started from, so two people cannot silently overwrite each other.
 * Gates are not part of the draft: they are added straight to the published layout.
 *
 * Editing needs no switch: anyone allowed on this screen (venues.edit) can change the draft. The
 * map draws, moves and resizes in the Spaces and Map parts; below 768px it can be inspected but not
 * drawn. `?edit=1` (D2b lands here after creating a venue) opens on Spaces. Leaving with an
 * unpublished draft asks first.
 *
 * States: loading, error with retry (and not found), nothing drawn yet, inspecting, editing,
 * draft with changes, publishing, conflict, refused by the server.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { Pencil } from "lucide-react";
import { Button, cn } from "@synan/ui/components";
import type { VenueDetail } from "@synan/mock/command";
import {
  ErrorState,
  GUTTER_X,
  LoadingState,
  Notice,
  PageHeader,
  errorCode,
  errorCopy,
  fieldErrors,
  serverCode,
  formatDate,
  linkClass,
  useDocumentTitle,
  useResource,
  zoneLabel,
} from "../../kit";
import { configure } from "../../live/backend";
import { BuildingPanel, type FloorCommands } from "./building-panel";
import { LayoutCanvas, describeRect, type CanvasCommands, type Tool } from "./canvas";
import { ConfirmDialog, PublishDialog } from "./dialogs";
import { GatesPanel, type GateRequest } from "./gates-panel";
import { Inspector, type InspectorCommands } from "./inspector";
import {
  changeMarks,
  diffLayouts,
  findSpot,
  issuesFor,
  issuesOf,
  layoutOf,
  nameOf,
  newId,
  nextName,
  orderZones,
  publishBody,
  rectOf,
  roomBlocked,
  roundRect,
  spotForRoom,
  withZoneRect,
  zoneBlocked,
  type DraftRoom,
  type DraftZone,
  type Issue,
  type Layout,
  type Rect,
  type Selection,
} from "./model";
import { gateMarkers } from "./markers";
import { SpacesPanel, type SpacesCommands } from "./spaces-panel";
import { useLeaveGuard } from "./use-leave-guard";

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const onChange = () => setMatches(list.matches);
    onChange();
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

type Part = "building" | "spaces" | "map" | "gates";

const PARTS: { id: Part; label: string }[] = [
  { id: "building", label: "Building" },
  { id: "spaces", label: "Spaces" },
  { id: "map", label: "Map" },
  { id: "gates", label: "Gates and doors" },
];

const isPart = (value: string | null): value is Part => PARTS.some((p) => p.id === value);

const backLink = (
  <Link to="/venues" className={linkClass}>
    Venues
  </Link>
);

export default function VenueEditor() {
  const { id = "" } = useParams();
  const [search, setSearch] = useSearchParams();
  const location = useLocation();
  const venue = useResource(() => configure.venue(id), [id]);
  const canDraw = useMediaQuery("(min-width: 48rem)");
  useDocumentTitle(venue.status === "ready" ? `${venue.data.venue.name} · Layout` : "Spatial editor");

  const asked = search.get("part");
  // `#gates` (the overview's link) and `?edit=1` (after creating a venue) still land right.
  const part: Part = isPart(asked) ? asked : location.hash === "#gates" ? "gates" : "spaces";
  const onPart = useCallback(
    (next: Part) =>
      setSearch(
        (current) => {
          const params = new URLSearchParams(current);
          params.set("part", next);
          return params;
        },
        { replace: true, state: location.state },
      ),
    [setSearch, location.state],
  );

  if (venue.status === "loading") {
    return (
      <div>
        <PageHeader code="D3" back={backLink} title="Spatial editor" />
        <LoadingState label="Loading the venue and its layout…" />
      </div>
    );
  }
  if (venue.status === "error") {
    const notFound = errorCode(venue.error) === "NOT_FOUND";
    return (
      <div>
        <PageHeader code="D3" back={backLink} title="Spatial editor" />
        <ErrorState
          title={notFound ? "This venue was not found" : "Could not load the venue"}
          error={venue.error}
          onRetry={notFound ? undefined : () => venue.reload()}
        />
      </div>
    );
  }

  const created = (location.state as { created?: string } | null)?.created ?? null;
  return (
    <Editor
      key={`${venue.data.venue.id}:${venue.data.layout_version}`}
      initial={venue.data}
      part={part}
      onPart={onPart}
      canDraw={canDraw}
      created={created}
      onReload={() => venue.reload()}
    />
  );
}

/* ------------------------------------------------------------------ editor */

type Confirm = { type: "delete"; target: NonNullable<Selection> } | { type: "discard" } | null;

function Editor({
  initial,
  part,
  onPart,
  canDraw,
  created,
  onReload,
}: {
  initial: VenueDetail;
  part: Part;
  onPart: (part: Part) => void;
  canDraw: boolean;
  created: string | null;
  onReload: () => void;
}) {
  const [detail, setDetail] = useState(initial);
  const [tool, setTool] = useState<Tool>(part === "gates" ? "gate" : "select");
  const [gateRequest, setGateRequest] = useState<GateRequest | null>(null);
  const [selectedGate, setSelectedGate] = useState<string | null>(null);
  const [published, setPublished] = useState<Layout>(() => layoutOf(initial));
  const [draft, setDraft] = useState<Layout>(published);
  const [rawSelection, setSelection] = useState<Selection>(null);
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [problem, setProblem] = useState<ReactNode>(null);
  const [serverIssues, setServerIssues] = useState<Issue[]>([]);
  /** The server's issues are "still in use" (its 409, re-coded), not a stale version or bad input. */
  const [inUse, setInUse] = useState(false);
  const [showIssues, setShowIssues] = useState(false);
  const [justPublished, setJustPublished] = useState<number | null>(null);
  const canvasBox = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const tabsId = useId();
  const tabRefs = useRef(new Map<Part, HTMLButtonElement | null>());
  const closeTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  const changes = useMemo(() => diffLayouts(published, draft), [published, draft]);
  const issues = useMemo(() => [...issuesOf(draft), ...serverIssues], [draft, serverIssues]);
  const invalid = useMemo(() => new Set(issues.map((i) => i.id)), [issues]);
  const marks = useMemo(() => changeMarks(changes), [changes]);
  const dirty = changes.length > 0;
  const guard = useLeaveGuard(dirty);

  // A selection whose item was deleted (or discarded) is simply no selection.
  const selection: Selection =
    rawSelection && (rawSelection.kind === "zone" ? draft.zones : draft.rooms).some((item) => item.id === rawSelection.id) ? rawSelection : null;

  const editing = canDraw && (part === "spaces" || part === "map");
  // The tool that applies: drawing tools only where the map draws, + Gate only in Gates and doors.
  const activeTool: Tool = !canDraw
    ? "select"
    : part === "gates"
      ? tool === "gate"
        ? "gate"
        : "select"
      : part === "building" || tool === "gate"
        ? "select"
        : tool;

  const goPart = (next: Part, nextTool: Tool = next === "gates" ? "gate" : "select") => {
    if (next !== part) onPart(next);
    setTool(nextTool);
  };

  const liveEvents = detail.events.filter((e) => e.state === "live").map((e) => e.title);
  const say = useCallback((text: string) => setMessage(text), []);
  const update = (fn: (layout: Layout) => Layout) => {
    setDraft(fn);
    setJustPublished(null);
    if (serverIssues.length) setServerIssues([]);
  };

  // Once everything is fixed, the issue list goes away by itself.
  useEffect(() => {
    if (showIssues && issues.length === 0) setShowIssues(false);
  }, [showIssues, issues.length]);

  const focusCanvas = () => window.requestAnimationFrame(() => canvasBox.current?.querySelector<HTMLElement>("[role=application]")?.focus());

  /* ------------------------------------------------------------- commands */

  const select = (next: Selection) => setSelection(next);

  const floorForNewZone = (): string => {
    const zoneId = selection?.kind === "zone" ? selection.id : selection?.kind === "room" ? draft.rooms.find((r) => r.id === selection.id)?.zoneId : null;
    return draft.zones.find((z) => z.id === zoneId)?.floorId ?? (draft.floors[0]?.id as string);
  };

  const addZoneAt = (rect: Rect, floorId: string = floorForNewZone(), how: "drawn" | "added" = "drawn") => {
    const zone: DraftZone = { id: newId(), name: nextName("Zone", draft.zones.map((z) => z.name)), floorId, rect };
    update((l) => ({ ...l, zones: orderZones(l.floors, [...l.zones, zone]) }));
    setSelection({ kind: "zone", id: zone.id });
    const floor = draft.floors.find((f) => f.id === zone.floorId)?.name ?? "";
    say(
      how === "drawn"
        ? `${zone.name} drawn on ${floor}, ${rect.w} × ${rect.h}. Name it in the panel; draw rooms inside it.`
        : `${zone.name} added on ${floor} and placed on the map, ${rect.w} × ${rect.h}. Rename it with the pencil; move it on the map.`,
    );
  };

  const addZoneOn = (floorId: string) => {
    const taken = draft.zones.map((z) => z.rect);
    const area = { x: 0, y: 0, w: detail.grid.w, h: detail.grid.h };
    const spot = findSpot(area, 20, 14, taken) ?? findSpot(area, 12, 8, taken) ?? findSpot(area, 6, 4, taken);
    if (!spot) {
      say("There is no free space on the map for another zone. Make a zone smaller or move it first.");
      return;
    }
    addZoneAt(spot, floorId, "added");
  };

  const addRoomAt = (zoneId: string, rect: Rect, how: "drawn" | "added" = "drawn") => {
    const zone = draft.zones.find((z) => z.id === zoneId);
    const room: DraftRoom = {
      id: newId(),
      zoneId,
      name: nextName("Room", draft.rooms.map((r) => r.name)),
      capacity: String(detail.capacity_default ?? 50),
      warn: "85",
      stop: "100",
      continuous: false,
      policy: "block",
      rect,
    };
    update((l) => ({ ...l, rooms: [...l.rooms, room] }));
    setSelection({ kind: "room", id: room.id });
    say(
      how === "drawn"
        ? `${room.name} drawn in ${zone?.name ?? "the zone"}, ${rect.w} × ${rect.h}, capacity ${room.capacity}. Set its details in the panel.`
        : `${room.name} added to ${zone?.name ?? "the zone"} and placed on the map, ${rect.w} × ${rect.h}, capacity ${room.capacity}. Name it and set its levels in the panel.`,
    );
  };

  const canvasCommands: CanvasCommands = {
    onSelect: (next) => {
      select(next);
      if (next) say(`Selected ${nameOf(draft, next)}.`);
    },
    onDrawZone: (rect) => {
      addZoneAt(rect);
      setTool("select");
    },
    onDrawRoom: (zoneId, rect) => {
      addRoomAt(zoneId, rect);
      setTool("select");
    },
    onGateAt: (target) => {
      const name = nameOf(draft, target);
      const room = target.kind === "room" ? draft.rooms.find((r) => r.id === target.id) : undefined;
      const published = target.kind === "zone" ? detail.zones.some((z) => z.id === target.id) : detail.rooms.some((r) => r.id === target.id);
      if (!published) {
        say(`${name} is not published yet. Publish the layout first, then add its ${target.kind === "zone" ? "gate" : "door"}.`);
        return;
      }
      setGateRequest((current) => ({
        seq: (current?.seq ?? 0) + 1,
        kind: target.kind === "zone" ? "perimeter" : "room",
        zoneId: target.kind === "zone" ? target.id : room?.zoneId,
        roomId: room?.id,
      }));
      say(target.kind === "zone" ? `New gate into ${name}. Check its details and create it.` : `New door for ${name}. Check its details and create it.`);
    },
    onPickGate: (gateId) => {
      setSelectedGate(gateId);
      if (part !== "gates") goPart("gates");
      const gate = detail.checkpoints.find((c) => c.id === gateId);
      if (gate) say(`Selected ${gate.label}.`);
    },
    onPlace: (target, rect, mode) => {
      if (target.kind === "room") update((l) => ({ ...l, rooms: l.rooms.map((r) => (r.id === target.id ? { ...r, rect } : r)) }));
      else update((l) => withZoneRect(l, target.id, rect, mode === "move"));
      say(`${nameOf(draft, target)} ${mode === "move" ? "moved" : "resized"}, now ${describeRect(rect)}.`);
    },
    onNudge: (dx, dy, resize) => {
      if (!selection) {
        say("Select a zone or room first: click it, or choose it in the list.");
        return;
      }
      const from = rectOf(draft, selection);
      if (!from) return;
      const rect = resize ? { ...from, w: from.w + dx, h: from.h + dy } : { ...from, x: from.x + dx, y: from.y + dy };
      let blocked: string | null;
      if (selection.kind === "room") {
        const room = draft.rooms.find((r) => r.id === selection.id);
        blocked = room ? roomBlocked(draft, room.id, room.zoneId, rect) : null;
      } else blocked = zoneBlocked(draft, selection.id, rect, detail.grid, !resize);
      if (blocked) {
        say(blocked);
        return;
      }
      canvasCommands.onPlace(selection, rect, resize ? "resize" : "move");
    },
    onDelete: () => {
      if (selection) setConfirm({ type: "delete", target: selection });
      else say("Select a zone or room to delete.");
    },
    announce: say,
  };

  const moveZone = (zoneId: string, by: -1 | 1) => {
    const ordered = orderZones(draft.floors, draft.zones);
    const zone = ordered.find((z) => z.id === zoneId);
    if (!zone) return;
    const siblings = ordered.filter((z) => z.floorId === zone.floorId);
    const at = siblings.indexOf(zone);
    const neighbour = siblings[at + by];
    let next: DraftZone[];
    let words: string;
    if (neighbour) {
      next = [...ordered];
      const i = next.indexOf(zone);
      const j = next.indexOf(neighbour);
      next[i] = neighbour;
      next[j] = zone;
      words = `${zone.name} moved ${by < 0 ? "up" : "down"}.`;
    } else {
      const floorIndex = draft.floors.findIndex((f) => f.id === zone.floorId);
      const floor = draft.floors[floorIndex + by];
      if (!floor) return;
      const moved = { ...zone, floorId: floor.id };
      const rest = ordered.filter((z) => z.id !== zoneId);
      // Up: last on the floor above. Down: first on the floor below.
      next = by < 0 ? [...rest, moved] : [moved, ...rest];
      words = `${zone.name} moved to ${floor.name}.`;
    }
    update((l) => ({ ...l, zones: orderZones(l.floors, next) }));
    say(words);
  };

  const floorCommands: FloorCommands = {
    onAddFloor: () => {
      const floor = { id: newId(), name: nextName("Level", draft.floors.map((f) => f.name)) };
      update((l) => ({ ...l, floors: [...l.floors, floor] }));
      say(`${floor.name} added. Type its name.`);
      return floor.id;
    },
    onRenameFloor: (floorId, name) => update((l) => ({ ...l, floors: l.floors.map((f) => (f.id === floorId ? { ...f, name } : f)) })),
    onMoveFloor: (floorId, by) => {
      const index = draft.floors.findIndex((f) => f.id === floorId);
      const target = index + by;
      if (index < 0 || target < 0 || target >= draft.floors.length) return;
      const floors = [...draft.floors];
      const [item] = floors.splice(index, 1);
      if (!item) return;
      floors.splice(target, 0, item);
      update((l) => ({ ...l, floors, zones: orderZones(floors, l.zones) }));
      say(`${item.name.trim() || "Floor"} moved to position ${target + 1} of ${floors.length}.`);
    },
    onRemoveFloor: (floorId) => {
      const floor = draft.floors.find((f) => f.id === floorId);
      if (draft.zones.some((z) => z.floorId === floorId) || draft.floors.length <= 1) return;
      update((l) => ({ ...l, floors: l.floors.filter((f) => f.id !== floorId) }));
      say(`${floor?.name ?? "Floor"} removed.`);
    },
  };

  const inspectorCommands: InspectorCommands = {
    onRoom: (roomId, patch) => update((l) => ({ ...l, rooms: l.rooms.map((r) => (r.id === roomId ? { ...r, ...patch } : r)) })),
    onZone: (zoneId, patch) =>
      update((l) => ({ ...l, zones: orderZones(l.floors, l.zones.map((z) => (z.id === zoneId ? { ...z, ...patch } : z))) })),
    onRoomZone: (roomId, zoneId) => {
      const room = draft.rooms.find((r) => r.id === roomId);
      const zone = draft.zones.find((z) => z.id === zoneId);
      if (!room || !zone) return;
      const others = draft.rooms.filter((r) => r.zoneId === zoneId).map((r) => r.rect);
      const r = roundRect(room.rect);
      const spot = spotForRoom(zone.rect, others, { w: r.w, h: r.h });
      if (!spot) {
        say(`${room.name} does not fit in ${zone.name}. Make space there first.`);
        return;
      }
      update((l) => ({ ...l, rooms: l.rooms.map((x) => (x.id === roomId ? { ...x, zoneId, rect: spot } : x)) }));
      say(`${room.name} moved to ${zone.name}${spot.w !== r.w || spot.h !== r.h ? `, made ${spot.w} × ${spot.h} to fit` : ""}.`);
    },
    onAddRoom: (zoneId) => {
      const zone = draft.zones.find((z) => z.id === zoneId);
      if (!zone) return;
      const spot = spotForRoom(zone.rect, draft.rooms.filter((r) => r.zoneId === zoneId).map((r) => r.rect), { w: 8, h: 6 });
      if (!spot) {
        say(`${zone.name} has no free space for another room. Make the zone bigger on the map, or move a room.`);
        return;
      }
      addRoomAt(zoneId, spot, "added");
    },
    onDelete: (target) => setConfirm({ type: "delete", target }),
    onSelect: select,
  };

  const spacesCommands: SpacesCommands = {
    onSelect: select,
    onAddZone: addZoneOn,
    onAddRoom: inspectorCommands.onAddRoom,
    onRenameZone: (zoneId, name) => {
      update((l) => ({ ...l, zones: l.zones.map((z) => (z.id === zoneId ? { ...z, name } : z)) }));
      say(`Zone renamed to ${name}.`);
    },
    onMoveZone: moveZone,
    onDeleteZone: (zoneId) => setConfirm({ type: "delete", target: { kind: "zone", id: zoneId } }),
    onCapacity: (roomId, capacity) => inspectorCommands.onRoom(roomId, { capacity }),
  };

  /* ------------------------------------------------------------ delete, discard */

  const confirmDelete = (target: NonNullable<Selection>) => {
    const name = nameOf(draft, target);
    if (target.kind === "zone") {
      update((l) => ({ ...l, zones: l.zones.filter((z) => z.id !== target.id), rooms: l.rooms.filter((r) => r.zoneId !== target.id) }));
      setSelection(null);
    } else {
      const zoneId = draft.rooms.find((r) => r.id === target.id)?.zoneId;
      update((l) => ({ ...l, rooms: l.rooms.filter((r) => r.id !== target.id) }));
      setSelection(zoneId ? { kind: "zone", id: zoneId } : null);
    }
    setConfirm(null);
    say(`${name} deleted from the draft. Nothing changes for attendees until you publish.`);
    focusCanvas();
  };

  const discard = () => {
    setDraft(published);
    setServerIssues([]);
    setShowIssues(false);
    setConfirm(null);
    say(detail.layout_version > 0 ? `Draft discarded. Back to version ${detail.layout_version}.` : "Draft discarded.");
  };

  /* --------------------------------------------------------------- publish */

  const firstIssueSelection = (list: Issue[]): Selection => {
    for (const issue of list) {
      if (issue.kind === "zone" || issue.kind === "room") return { kind: issue.kind, id: issue.id };
    }
    return null;
  };

  const startPublish = () => {
    setProblem(null);
    if (issues.length > 0) {
      setShowIssues(true);
      const first = firstIssueSelection(issues);
      if (first) setSelection(first);
      say(`Fix ${issues.length} ${issues.length === 1 ? "thing" : "things"} before publishing. The first is selected.`);
      return;
    }
    setPublishOpen(true);
  };

  const publish = async () => {
    setProblem(null);
    try {
      const result = await configure.publishLayout(detail.venue.id, publishBody(draft, detail.layout_version));
      closeTimer.current = window.setTimeout(() => {
        closeTimer.current = null;
        const next = layoutOf(result);
        setDetail(result);
        setPublished(next);
        setDraft(next);
        setPublishOpen(false);
        setJustPublished(result.layout_version);
        say(`Layout published. ${result.venue.name} is on version ${result.layout_version}.`);
      }, 900);
    } catch (error) {
      const code = errorCode(error);
      if (code === "CONFLICT") {
        setProblem(
          <Notice tone="danger">
            <span>
              Someone else published a new layout for this venue while you were editing. Reload to see theirs; your draft here will be
              dropped.{" "}
              <button type="button" onClick={onReload} className="font-medium underline underline-offset-4">
                Reload layout
              </button>
            </span>
          </Notice>,
        );
      } else if (code === "VALIDATION_FAILED") {
        const found: Issue[] = Object.entries(fieldErrors(error)).map(([key, text]) =>
          key.startsWith("room:")
            ? { kind: "room", id: key.slice(5), field: "server", message: text }
            : key.startsWith("zone:")
              ? { kind: "zone", id: key.slice(5), field: "server", message: text }
              : { kind: "layout", id: "layout", field: key, message: text },
        );
        setServerIssues(found);
        setShowIssues(true);
        setPublishOpen(false);
        const first = firstIssueSelection(found);
        if (first) setSelection(first);
        // The real API: a zone or room an event still uses cannot be removed (the server's 409,
        // re-coded so the editor can mark it). Not a stale version: the draft stays as it is.
        const blocked = serverCode(error) === "CONFLICT";
        setInUse(blocked);
        if (blocked) {
          say(`The layout was not published: ${found.length} ${found.length === 1 ? "zone or room is" : "zones or rooms are"} still in use.`);
        } else {
          say(`The layout was not published: ${found.length} ${found.length === 1 ? "thing needs" : "things need"} fixing.`);
        }
      } else {
        const copy = errorCopy(error);
        setProblem(<Notice tone="danger">{`${copy.title}. ${copy.message}`}</Notice>);
      }
      throw error;
    }
  };

  /* ----------------------------------------------------------------- render */

  const empty = draft.zones.length === 0;
  const selectedErrors = selection ? issuesFor(issues, selection.id) : {};
  const v = detail.venue;
  const canvasLabel = `${v.name} layout: ${draft.zones.length} zones, ${draft.rooms.length} rooms, ${detail.checkpoints.length} gates and doors. ${
    editing ? "Editing." : "Inspecting."
  } ${selection ? `Selected ${nameOf(draft, selection)}, ${selection.kind}, ${describeRect(rectOf(draft, selection) ?? { x: 0, y: 0, w: 0, h: 0 })}.` : "Nothing selected."}`;
  const markers = gateMarkers(detail.checkpoints, draft, detail.grid);
  const floorErrors: Record<string, string> = {};
  for (const issue of issues) if (issue.kind === "floor" && !floorErrors[issue.id]) floorErrors[issue.id] = issue.message;
  const capacityErrors = new Set(issues.filter((i) => i.kind === "room" && i.field === "capacity").map((i) => i.id));

  const doorless = detail.rooms.filter((r) => !detail.checkpoints.some((c) => c.room_id === r.id)).length;
  const done: Record<Part, boolean> = {
    building: !issues.some((i) => i.kind === "floor"),
    spaces: !empty && draft.zones.every((z) => draft.rooms.some((r) => r.zoneId === z.id)) && !issues.some((i) => i.kind === "zone" || i.kind === "room"),
    map: false,
    gates: detail.checkpoints.some((c) => c.perimeter) && detail.rooms.length > 0 && doorless === 0,
  };

  const notices: ReactNode[] = [];
  if (created && empty) {
    notices.push(
      <Notice key="created">
        {created} is created. Add its first zone in Spaces, or draw one on the map with + Zone.
      </Notice>,
    );
  }
  if (liveEvents.length > 0) {
    notices.push(
      <Notice key="live" tone="warning">
        {liveEvents.join(", ")} {liveEvents.length === 1 ? "is" : "are"} live at this venue. Publishing changes the rooms gate staff and attendees
        are using right now.
      </Notice>,
    );
  }
  if (showIssues && inUse && serverIssues.length > 0) {
    notices.push(
      <Notice key="in-use" tone="warning">
        The layout was not published: the server keeps zones, rooms and gates that are still in use. Put back what is listed below, or move its
        gates and events elsewhere first. The rest of your draft is kept; nothing changed for attendees.
      </Notice>,
    );
  }
  if (showIssues && issues.length > 0) {
    notices.push(<IssueList key="issues" issues={issues} draft={draft} published={published} onSelect={setSelection} />);
  }

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = PARTS.findIndex((p) => p.id === part);
    const to =
      event.key === "ArrowRight" ? (index + 1) % PARTS.length
      : event.key === "ArrowLeft" ? (index - 1 + PARTS.length) % PARTS.length
      : event.key === "Home" ? 0
      : event.key === "End" ? PARTS.length - 1
      : null;
    if (to === null) return;
    event.preventDefault();
    const next = (PARTS[to] as (typeof PARTS)[number]).id;
    goPart(next);
    tabRefs.current.get(next)?.focus();
  };

  const chooseTool = (next: Tool) => {
    if (next === "gate") {
      goPart("gates", "gate");
      say("Click a zone on the map to add a gate into it, or a room to give it a door.");
    } else if (next === "zone" || next === "room") {
      goPart(part === "spaces" ? "spaces" : "map", next);
    } else setTool("select");
  };

  const hint = !canDraw
    ? "Tap a zone or room to see it. Drawing needs a wider screen."
    : activeTool === "zone"
      ? "Drag on empty grid to draw a zone."
      : activeTool === "room"
        ? "Drag inside a zone to draw a room."
        : activeTool === "gate"
          ? "Click a zone to add a gate into it, or a room to give it a door."
          : editing
            ? "Click a space to select it. Drag a room, or a zone by its name, to move it; the blue corner resizes."
            : "Click a space to see it.";

  const panelTitle: Record<Part, [string, string]> = {
    building: ["The building", "Its name, where it is, and its floors."],
    spaces: [
      "Spaces",
      "Name each zone (a hall, wing or garden) and the rooms inside it. No drawing needed: new spaces appear on the map in a free spot, ready to move.",
    ],
    map: [
      "Map",
      canDraw
        ? "Arrange the spaces as they sit in the building. Pick a tool above the map, or select a space and move it."
        : "See how the spaces sit in the building. Arranging them needs a wider screen.",
    ],
    gates: ["Gates and doors", "Gates let people into the venue; doors count people in and out of a room. Each one shows on the map."],
  };

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        code="D3"
        back={backLink}
        title={v.name}
        className="ledger-head"
        meta={
          <>
            {v.city && !zoneLabel(v.timezone).startsWith(v.city) ? `${v.city} · ` : ""}
            {zoneLabel(v.timezone)} ·{" "}
            {detail.layout_published_at ? (
              <>
                Layout <span className="font-mono tabular-nums">v{detail.layout_version}</span>, published{" "}
                <span className="font-mono tabular-nums">{formatDate(detail.layout_published_at, v.timezone)}</span>
              </>
            ) : (
              "No layout published yet"
            )}
          </>
        }
      />

      <div role="tablist" aria-label="Parts of the venue" onKeyDown={onTabKey} className={cn("flex gap-x-3 overflow-x-auto pt-3 whitespace-nowrap sm:gap-x-5", GUTTER_X)}>
        {PARTS.map((p, index) => {
          const selected = p.id === part;
          return (
            <button
              key={p.id}
              ref={(el) => {
                tabRefs.current.set(p.id, el);
              }}
              type="button"
              role="tab"
              id={`${tabsId}-tab-${p.id}`}
              aria-selected={selected}
              aria-controls={`${tabsId}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => goPart(p.id)}
              className={cn(
                "flex min-h-10 shrink-0 items-baseline gap-1.5 py-2.5 text-13 pointer-coarse:min-h-11",
                selected ? "text-foreground shadow-[inset_0_-2px_0_var(--foreground)]" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span className="font-mono text-12 tabular-nums">{index + 1}</span>
              {p.label}
              {done[p.id] ? (
                <span className="text-12 text-success">
                  <span aria-hidden="true">✓</span>
                  <span className="sr-only">, done</span>
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {notices.length > 0 ? <div className={cn("flex flex-col gap-2 pt-4", GUTTER_X)}>{notices}</div> : null}

      <div className={cn("grid flex-1 content-start grid-cols-1 gap-x-8 gap-y-8 pt-6 pb-10 lg:grid-cols-[20rem_minmax(0,1fr)] xl:grid-cols-[22rem_minmax(0,1fr)]", GUTTER_X)}>
        <section role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-tab-${part}`} className="min-w-0">
          <h2 className="font-display text-21 leading-tight">{panelTitle[part][0]}</h2>
          <p className="mt-1 mb-4 text-13 text-muted-foreground">{panelTitle[part][1]}</p>

          {part === "building" ? (
            <BuildingPanel detail={detail} layout={draft} floorErrors={floorErrors} commands={floorCommands} onNext={() => goPart("spaces")} />
          ) : part === "spaces" ? (
            <>
              <SpacesPanel
                layout={draft}
                selection={selection}
                invalid={invalid}
                capacityErrors={capacityErrors}
                marks={marks}
                commands={spacesCommands}
              />
              {selection ? (
                <div className="mt-6 pt-2 shadow-[inset_0_2px_0_var(--foreground)]">
                  <Inspector layout={draft} detail={detail} selection={selection} editing errors={selectedErrors} commands={inspectorCommands} />
                </div>
              ) : (
                <p className="mt-6 pt-3 text-12 text-muted-foreground shadow-[inset_0_2px_0_var(--foreground)]">
                  Warning and stop levels for each room are set when you select it: 85% and 100% to begin with.
                </p>
              )}
            </>
          ) : part === "map" ? (
            <>
              <Inspector layout={draft} detail={detail} selection={selection} editing errors={selectedErrors} commands={inspectorCommands} />
              {canDraw ? (
                <p className="mt-4 pt-3 text-12 text-muted-foreground shadow-[inset_0_-1px_0_var(--rule),inset_0_1px_0_var(--rule)] pb-3">
                  On the map: arrow keys move the selection, Shift+arrows resize it, Delete removes it, Escape clears it.
                </p>
              ) : null}
            </>
          ) : (
            <GatesPanel
              detail={detail}
              dirty={dirty}
              request={gateRequest}
              selectedGate={selectedGate}
              onSelectGate={(gateId) => {
                setSelectedGate(gateId);
                const gate = gateId ? detail.checkpoints.find((c) => c.id === gateId) : undefined;
                if (gate) say(`${gate.label} is marked on the map.`);
              }}
              onCreated={(checkpoint) => {
                setDetail((current) => ({ ...current, checkpoints: [...current.checkpoints, checkpoint] }));
                setSelectedGate(checkpoint.id);
                say(`${checkpoint.label} added.`);
              }}
            />
          )}
        </section>

        <section aria-label="Venue map" className="flex min-w-0 flex-col gap-2 lg:sticky lg:top-4 lg:self-start">
          {canDraw ? (
            <div role="toolbar" aria-label="Map tools" className="flex flex-wrap items-center gap-1">
              {(
                [
                  ["select", "Select"],
                  ["zone", "+ Zone"],
                  ["room", "+ Room"],
                  ["gate", "+ Gate"],
                ] as [Tool, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={activeTool === id}
                  onClick={() => chooseTool(id)}
                  className={cn(
                    "inline-flex h-8 items-center px-3 text-13 pointer-coarse:h-11",
                    activeTool === id ? "bg-foreground text-background" : "bg-surface-2 text-foreground hover:bg-surface-3",
                  )}
                >
                  {label}
                </button>
              ))}
              <p id={hintId} className="ml-2 min-w-0 flex-1 basis-60 text-12 text-muted-foreground">
                {hint}
              </p>
            </div>
          ) : (
            <p id={hintId} className="text-12 text-muted-foreground">
              {hint}
            </p>
          )}
          <div
            ref={canvasBox}
            className="relative aspect-(--grid-aspect) max-h-[70dvh] w-full shadow-[inset_0_0_0_1px_var(--rule)] lg:max-h-[max(20rem,calc(100dvh-17rem))]"
            style={{ ["--grid-aspect" as string]: `${detail.grid.w} / ${detail.grid.h}` }}
          >
            <LayoutCanvas
              layout={draft}
              grid={detail.grid}
              selection={selection}
              editing={editing}
              tool={activeTool}
              markers={markers}
              selectedGate={part === "gates" ? selectedGate : null}
              invalid={invalid}
              label={canvasLabel}
              hintId={hintId}
              commands={canvasCommands}
            >
              {empty ? (
                <EmptyOverlay
                  drawing={editing && activeTool === "zone"}
                  canDraw={canDraw}
                  venueName={v.name}
                  onStart={() => {
                    goPart(part === "spaces" ? "spaces" : "map", "zone");
                    say("Drag anywhere on the grid to draw the first zone.");
                    focusCanvas();
                  }}
                />
              ) : null}
            </LayoutCanvas>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-12 text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-block size-3 bg-foreground" />
              Gate into the venue
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-block size-3 bg-background shadow-[inset_0_0_0_1.5px_var(--foreground)]" />
              Door that counts a room
            </span>
            <span>
              Grid{" "}
              <span className="font-mono tabular-nums">
                {detail.grid.w} × {detail.grid.h}
              </span>
              {draft.floors.length > 1 ? ` · ${draft.floors.length} floors shown together` : ""}
            </span>
          </div>
          <p role="status" aria-live="polite" className="min-h-4 text-12 text-foreground/80">
            {message}
          </p>
        </section>
      </div>

      <div role="region" aria-label="Publish layout" className="sticky bottom-0 z-20 bg-background shadow-[0_-2px_0_var(--foreground)]">
        <div className={cn("flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3", GUTTER_X)}>
          <p className="min-w-0 text-13">
            {dirty ? (
              <>
                <span className="font-mono font-medium tabular-nums">{changes.length}</span> {changes.length === 1 ? "change" : "changes"} not published
                yet ·{" "}
                <span className="text-muted-foreground">
                  {detail.layout_version > 0
                    ? <>Gates and the Command Center keep using <span className="font-mono tabular-nums">v{detail.layout_version}</span> until you publish.</>
                    : "Gates and the Command Center have no layout until you publish."}
                </span>
              </>
            ) : justPublished !== null ? (
              <>
                Published as <span className="font-mono tabular-nums">v{justPublished}</span>.{" "}
                <span className="text-muted-foreground">Gates and the Command Center use it now.</span>
              </>
            ) : detail.layout_version > 0 ? (
              <>
                All changes published <span className="text-muted-foreground">· Layout <span className="font-mono tabular-nums">v{detail.layout_version}</span></span>
              </>
            ) : (
              <span className="text-muted-foreground">Nothing published yet. Add a zone to begin.</span>
            )}
          </p>
          {dirty ? (
            <div className="flex shrink-0 gap-2">
              <Button size="compact" variant="quiet" onClick={() => setConfirm({ type: "discard" })}>
                Discard
              </Button>
              <Button size="compact" variant="primary" onClick={startPublish}>
                Publish layout
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      <PublishDialog
        open={publishOpen}
        onClose={() => {
          if (closeTimer.current !== null) return; // publishing has finished; it closes itself
          setPublishOpen(false);
          setProblem(null);
        }}
        changes={changes}
        version={detail.layout_version}
        liveEvents={liveEvents}
        problem={problem}
        onPublish={publish}
        onPick={(change) => {
          setPublishOpen(false);
          if (change.select) setSelection(change.select);
        }}
      />

      <ConfirmDialog
        open={confirm?.type === "delete"}
        onClose={() => setConfirm(null)}
        title={confirm?.type === "delete" ? `Delete ${nameOf(draft, confirm.target)}?` : ""}
        description={
          confirm?.type === "delete"
            ? confirm.target.kind === "zone"
              ? deleteZoneWords(draft, confirm.target.id)
              : "Events that use this room lose it when you publish. Until then it is only gone from the draft."
            : undefined
        }
        confirmLabel={confirm?.type === "delete" ? `Delete ${confirm.target.kind}` : "Delete"}
        onConfirm={() => confirm?.type === "delete" && confirmDelete(confirm.target)}
      />

      <ConfirmDialog
        open={confirm?.type === "discard"}
        onClose={() => setConfirm(null)}
        title={`Discard ${changes.length} ${changes.length === 1 ? "change" : "changes"}?`}
        description={
          detail.layout_version > 0
            ? `The layout goes back to the published version ${detail.layout_version}. This cannot be undone.`
            : "The layout goes back to empty. This cannot be undone."
        }
        cancelLabel="Keep editing"
        confirmLabel="Discard changes"
        onConfirm={discard}
      />

      <ConfirmDialog
        open={guard.pending !== null}
        onClose={guard.stay}
        title="Leave without publishing?"
        description={`You have ${changes.length} unpublished ${changes.length === 1 ? "change" : "changes"} to this layout. They are lost if you leave.`}
        cancelLabel="Stay"
        confirmLabel="Leave without publishing"
        onConfirm={guard.leave}
      />
    </div>
  );
}

function deleteZoneWords(layout: Layout, zoneId: string): string {
  const n = layout.rooms.filter((r) => r.zoneId === zoneId).length;
  const rooms = n === 0 ? "It has no rooms." : `Its ${n} ${n === 1 ? "room is" : "rooms are"} deleted with it.`;
  return `${rooms} Nothing changes for attendees until you publish.`;
}

/* ------------------------------------------------------------------ parts */

function IssueList({
  issues,
  draft,
  published,
  onSelect,
}: {
  issues: Issue[];
  draft: Layout;
  /** What is published: the server can name a zone or room this draft no longer has. */
  published: Layout;
  onSelect: (selection: Selection) => void;
}) {
  return (
    <div role="alert" className="bg-destructive/10 px-3 py-2.5 text-12">
      <p className="font-medium text-destructive-on-tint">Fix {issues.length === 1 ? "this" : `these ${issues.length}`} before publishing:</p>
      <ul className="mt-1 flex flex-col gap-0.5">
        {issues.map((issue, index) => {
          const ref: Selection = issue.kind === "zone" || issue.kind === "room" ? { kind: issue.kind, id: issue.id } : null;
          const inDraft = ref ? (ref.kind === "zone" ? draft.zones : draft.rooms).some((item) => item.id === ref.id) : false;
          const removed = ref !== null && !inDraft && (ref.kind === "zone" ? published.zones : published.rooms).some((item) => item.id === ref.id);
          const target: Selection = inDraft ? ref : null;
          // A removed zone or room cannot be selected; the server's message names it already.
          const name = removed ? "Removed in this draft" : ref ? nameOf(draft, ref) : issue.kind === "floor" ? "Floors" : "Layout";
          return (
            <li key={`${issue.id}:${issue.field}:${index}`} className="text-muted-foreground">
              {target ? (
                <button type="button" onClick={() => onSelect(target)} className="font-medium text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-brand">
                  {name}
                </button>
              ) : (
                <span className="font-medium text-foreground">{name}</span>
              )}
              : {issue.message}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function EmptyOverlay({ drawing, canDraw, venueName, onStart }: { drawing: boolean; canDraw: boolean; venueName: string; onStart: () => void }) {
  if (drawing) {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 grid place-items-center p-6 text-center">
        <div>
          <p className="font-display text-21 leading-tight text-foreground/80">Drag anywhere on the grid to draw the first zone</p>
          <p className="mt-2 text-13 text-muted-foreground">Or use Add zone in Spaces, then move it with the arrow keys.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="absolute inset-0 grid place-items-center p-4">
      <div className="max-w-104 bg-background px-5 py-4">
        <h2 className="font-display text-21 leading-tight">Nothing drawn yet</h2>
        <p className="mt-2 text-13 leading-relaxed text-muted-foreground">
          Start with the zones: the large areas of {venueName}, such as a hall, a wing or a garden. Then add rooms inside them, each with its own
          capacity. Nothing is visible to attendees until you publish.
        </p>
        <div className="mt-4">
          {canDraw ? (
            <Button size="compact" variant="secondary" onClick={onStart}>
              <Pencil size={14} strokeWidth={1.5} aria-hidden="true" />
              Draw the first zone
            </Button>
          ) : (
            <p className="text-12 text-muted-foreground">Add zones in Spaces. Drawing them needs a wider screen.</p>
          )}
        </div>
      </div>
    </div>
  );
}
