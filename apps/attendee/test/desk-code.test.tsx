// @vitest-environment happy-dom
/**
 * D-42 · the desk code on the pass (screens/desk-code.tsx): derived on the phone exactly as the
 * server checks it, shown with no connection, and brought forward when the desk asks.
 */
import { createHmac } from "node:crypto";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The server's derivation (apps/api/src/lib/crypto.ts deskCodeForStep), with node:crypto. */
function serverCode(secretB64url: string, atMs: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(atMs / 30_000)));
  const h = createHmac("sha256", Buffer.from(secretB64url, "base64url")).update(msg).digest();
  const offset = h[h.length - 1]! & 0x0f;
  return ((h.readUInt32BE(offset) & 0x7fffffff) % 10_000).toString().padStart(4, "0");
}

const SECRET = Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString("base64url"); // bytes 0..31
const AT = 59_866_667 * 30_000 + 12_000; // 12 s into a step

let nowMs = AT;
let secret: string | null = SECRET;
let online = true;
let deskListener: ((r: { eventId: string; expiresAt: string }) => void) | null = null;

beforeEach(() => {
  vi.resetModules();
  nowMs = AT;
  secret = SECRET;
  online = true;
  deskListener = null;
  vi.doMock("../src/data/backend", () => ({
    backend: {
      now: () => nowMs,
      deskSecret: () => secret,
      watchDesk: (cb: (r: { eventId: string; expiresAt: string }) => void) => {
        deskListener = cb;
        return () => (deskListener = null);
      },
    },
  }));
  vi.doMock("../src/data/live", () => ({ useNow: () => nowMs, useDataVersion: () => 0 }));
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
});
afterEach(() => {
  vi.doUnmock("../src/data/backend");
  vi.doUnmock("../src/data/live");
  document.body.innerHTML = "";
});

async function mount(node: () => ReturnType<typeof createElement>) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(node()));
  return { container, rerender: () => act(async () => root.render(node())) };
}

describe("the desk code", () => {
  it("is the code the server accepts, for fixed times (known answers too)", async () => {
    const { deskCodeView } = await import("../src/screens/desk-code");
    expect(deskCodeView(SECRET, AT)!.code).toBe("1150");
    expect(deskCodeView("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", AT)!.code).toBe("8299");
    for (const at of [AT, AT + 18_000, AT + 30_000, 1_796_000_000_000, 0]) expect(deskCodeView(SECRET, at)!.code).toBe(serverCode(SECRET, at));
    expect(deskCodeView(SECRET, AT)).toMatchObject({ secondsLeft: 18, fraction: 0.6 });
    expect(deskCodeView(null, AT)).toBeNull();
    expect(deskCodeView("not base64url!", AT)).toBeNull();
  });

  it("shows on the pass with no connection, and moves to the next code with the clock", async () => {
    online = false;
    const { DeskCodeBlock } = await import("../src/screens/desk-code");
    const view = await mount(() => createElement(DeskCodeBlock));
    const digits = () => view.container.querySelector("[data-testid=desk-code-digits]")?.textContent;
    expect(view.container.textContent).toContain("Desk code");
    expect(digits()).toBe(serverCode(SECRET, AT));
    expect(view.container.textContent).toContain("0:18");
    nowMs = AT + 30_000;
    await view.rerender();
    expect(digits()).toBe(serverCode(SECRET, AT + 30_000));
  });

  it("says plainly when this phone has no desk code yet", async () => {
    secret = null;
    const { DeskCodeBlock } = await import("../src/screens/desk-code");
    const view = await mount(() => createElement(DeskCodeBlock));
    expect(view.container.querySelector("[data-testid=desk-code-digits]")).toBeNull();
    expect(view.container.textContent).toContain("photo ID");
  });

  it("comes to the front when the desk asks (online), not for a stale or another pass's request", async () => {
    const { useDeskRequest, DeskCodeSheet } = await import("../src/screens/desk-code");
    function Screen() {
      const { request, dismiss } = useDeskRequest("event-1", true);
      return request ? createElement(DeskCodeSheet, { onClose: dismiss }) : null;
    }
    const view = await mount(() => createElement(Screen));
    expect(deskListener).not.toBeNull();
    await act(async () => deskListener!({ eventId: "event-2", expiresAt: new Date(AT + 60_000).toISOString() }));
    await act(async () => deskListener!({ eventId: "event-1", expiresAt: new Date(AT - 1).toISOString() }));
    expect(view.container.textContent).toBe("");
    await act(async () => deskListener!({ eventId: "event-1", expiresAt: new Date(AT + 120_000).toISOString() }));
    expect(view.container.textContent).toContain("The desk is setting up your wristband. Read this code to the clerk.");
    expect(view.container.querySelector("[data-testid=desk-code-digits]")?.textContent).toBe(serverCode(SECRET, AT));
    // It lets go when the desk's request runs out.
    nowMs = AT + 120_000;
    await view.rerender();
    expect(view.container.textContent).toBe("");
  });

  it("offline, there is no pop-up: nothing listens to the live feed", async () => {
    const { useDeskRequest } = await import("../src/screens/desk-code");
    function Screen() {
      useDeskRequest("event-1", false);
      return null;
    }
    await mount(() => createElement(Screen));
    expect(deskListener).toBeNull();
  });
});
