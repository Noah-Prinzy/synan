/**
 * Attendee Portal service worker (packages/ui pwa-plugin.ts): the root-scoped worker must never
 * hijack same-origin navigations or fetches belonging to sibling apps (/admin, /scan) or /api.
 */
import { describe, expect, it, vi } from "vitest";
import { pwa } from "../../../packages/ui/src/components/mobile/pwa-plugin";

function buildWorker(excludePaths: string[] = ["/admin", "/scan", "/api"]): string {
  const emitted: { fileName: string; source: string }[] = [];
  const plugin = pwa({
    surface: "attendee",
    base: "/",
    startPath: "pass",
    shortName: "Synan",
    description: "Test",
    excludePaths,
  });
  plugin.generateBundle.call(
    { emitFile: (file) => emitted.push({ fileName: file.fileName, source: file.source }) },
    {},
    {
      "assets/index.js": { fileName: "assets/index.js" },
      "assets/index.css": { fileName: "assets/index.css" },
    },
  );
  const sw = emitted.find((f) => f.fileName === "sw.js");
  if (!sw) throw new Error("sw.js was not emitted");
  return sw.source;
}

function loadFetchHandler(source: string) {
  const listeners = new Map<string, (event: unknown) => void>();
  const shellResponse = new Response("<html>attendee shell</html>", { status: 200 });
  const cache = {
    match: vi.fn(async (req: unknown) => (req === "/" ? shellResponse : undefined)),
    addAll: vi.fn(async () => undefined),
    put: vi.fn(async () => undefined),
  };
  const self = {
    location: { origin: "https://synan.example" },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined) },
  };
  const caches = {
    open: vi.fn(async () => cache),
    keys: vi.fn(async () => []),
    match: vi.fn(async () => undefined),
    delete: vi.fn(async () => true),
  };
  // Execute the generated worker source in an isolated Function scope.
  new Function("self", "caches", "URL", "Request", "Response", source)(self, caches, URL, Request, Response);
  const onFetch = listeners.get("fetch");
  if (!onFetch) throw new Error("fetch listener missing");
  return (path: string, mode: "navigate" | "cors" = "navigate") => {
    const respondWith = vi.fn();
    onFetch({
      request: { method: "GET", url: `https://synan.example${path}`, mode },
      respondWith,
    });
    return respondWith;
  };
}

describe("attendee service worker scope exclusions", () => {
  it("never intercepts /admin, /scan, or /api navigations or asset requests", () => {
    const dispatch = loadFetchHandler(buildWorker());
    for (const path of ["/admin", "/admin/", "/admin/activate", "/admin/events/123", "/scan", "/scan/", "/scan/pair", "/api", "/api/v1/events"]) {
      expect(dispatch(path, "navigate"), `navigate ${path}`).not.toHaveBeenCalled();
      expect(dispatch(path, "cors"), `get ${path}`).not.toHaveBeenCalled();
    }
  });

  it("still serves the cached Attendee shell for portal routes (including prefix-similar slugs)", () => {
    const dispatch = loadFetchHandler(buildWorker());
    for (const path of ["/", "/pass", "/events/summit", "/staff/activate", "/admin-info", "/scanner-guide"]) {
      expect(dispatch(path, "navigate"), `navigate ${path}`).toHaveBeenCalledTimes(1);
    }
  });
});

describe("attendee service worker offline lookups", () => {
  it("finds a precached file whatever the request's headers, so a 'Vary: Origin' answer cannot break offline loading", () => {
    const source = buildWorker();
    // Every cache-first lookup of a hashed file ignores Vary (module scripts carry an Origin header).
    expect(source).toMatch(/caches\.match\(request, \{ ignoreVary: true \}\)/);
    expect(source).not.toMatch(/caches\.match\(request\)/);
  });
});
