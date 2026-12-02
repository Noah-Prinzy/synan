// @vitest-environment happy-dom
/**
 * A5 · Bind wristband (screens/pass-pair.tsx):
 * - Web NFC scanning passes an AbortSignal and tears down its reading listener on Stop, on moving
 *   to the desk code, on unmount, and after the first tag read.
 * - Direct mount triggers loadPass() via usePass() so an already-bound pass is never shown unbound.
 */
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface FakeNdefInstance {
  signal: AbortSignal | undefined;
  fireReading(serialNumber: string): void;
}

describe("PassPair Web NFC lifecycle", () => {
  let instances: FakeNdefInstance[] = [];
  let bindTappedBandMock: ReturnType<typeof vi.fn>;
  let loadPassMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    instances = [];
    bindTappedBandMock = vi.fn(async (uid: string) => ({ ok: true as const, band: { uid, hint: uid.slice(-4) } }));
    loadPassMock = vi.fn(async () => ({ pass: null }));

    class FakeNDEFReader {
      signal: AbortSignal | undefined;
      private listeners = new Set<(event: { serialNumber: string }) => void>();
      constructor() {
        instances.push(this);
      }
      async scan(options?: { signal?: AbortSignal }) {
        this.signal = options?.signal;
      }
      addEventListener(
        type: string,
        listener: (event: { serialNumber: string }) => void,
        options?: { once?: boolean; signal?: AbortSignal },
      ) {
        if (type !== "reading" || options?.signal?.aborted) return;
        const wrapped = (event: { serialNumber: string }) => {
          if (options?.once) this.listeners.delete(wrapped);
          listener(event);
        };
        this.listeners.add(wrapped);
        options?.signal?.addEventListener("abort", () => this.listeners.delete(wrapped), { once: true });
      }
      fireReading(serialNumber: string) {
        for (const fn of [...this.listeners]) fn({ serialNumber });
      }
    }

    (window as unknown as { NDEFReader?: unknown }).NDEFReader = FakeNDEFReader;
  });

  afterEach(() => {
    delete (window as unknown as { NDEFReader?: unknown }).NDEFReader;
    vi.doUnmock("../src/data/pair");
    vi.doUnmock("../src/data/pass");
    vi.doUnmock("../src/data/auth");
    vi.doUnmock("../src/data/live");
  });

  async function mountPair() {
    vi.doMock("../src/data/pair", () => ({
      bindBand: vi.fn(),
      bindTappedBand: bindTappedBandMock,
      boundBand: () => null,
      devCodeHint: null,
    }));
    vi.doMock("../src/data/pass", () => ({
      usePass: () => {
        loadPassMock();
        return {
          status: "ready",
          data: {
            holder: "Amara",
            tier: "ORDINARY",
            eventId: "e1",
            event: { slug: "s", title: "Summit", startsAt: null, timezone: "UTC", venue: "" },
            state: "NOT YET BOUND",
            band: null,
            bandLost: false,
            nearestDesk: "Main Desk",
          },
          retry: () => undefined,
        };
      },
    }));
    vi.doMock("../src/data/auth", () => ({
      useSession: () => ({ email: "a@example.com", name: "Amara" }),
    }));
    vi.doMock("../src/data/live", () => ({
      useDataVersion: () => 0,
    }));
    vi.doMock("../src/components/page", () => ({
      PANEL: "",
      PageShell: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
      PageHeader: ({ children }: { children?: ReactNode }) => createElement("header", null, children),
      Panel: ({ children }: { children?: ReactNode }) => createElement("section", null, children),
    }));

    const { default: PassPair } = await import("../src/screens/pass-pair");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(createElement(MemoryRouter, null, createElement(PassPair))));
    return {
      container,
      unmount() {
        act(() => root.unmount());
        container.remove();
      },
    };
  }

  /** The button whose text includes `label`. */
  function button(container: HTMLElement, label: string) {
    return [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label));
  }

  async function startTapping(container: HTMLElement) {
    const start = button(container, "Start tapping");
    expect(start).toBeDefined();
    await act(async () => {
      start!.click();
      await Promise.resolve();
    });
  }

  it("aborts the NFC scan and detaches the reading listener on Stop, on using the desk code, and on unmount", async () => {
    const view = await mountPair();
    try {
      expect(loadPassMock).toHaveBeenCalled();

      await startTapping(view.container);
      expect(instances).toHaveLength(1);
      const first = instances[0]!;
      expect(first.signal).toBeDefined();
      expect(first.signal!.aborted).toBe(false);

      // Stop reading aborts the active NFC scan and ignores later tag reads.
      act(() => button(view.container, "Stop reading")!.click());
      expect(first.signal!.aborted).toBe(true);
      first.fireReading("04:aa:bb:cc");
      expect(bindTappedBandMock).not.toHaveBeenCalled();

      // Moving to the desk code (both ways are on screen) aborts a scan in progress too.
      await startTapping(view.container);
      expect(instances).toHaveLength(2);
      const second = instances[1]!;
      expect(second.signal!.aborted).toBe(false);
      const deskCode = view.container.querySelector<HTMLInputElement>("#code");
      expect(deskCode).not.toBeNull();
      act(() => deskCode!.focus());
      expect(second.signal!.aborted).toBe(true);
      second.fireReading("04:aa:bb:cc");
      expect(bindTappedBandMock).not.toHaveBeenCalled();

      // Start reading again, then unmount: must abort cleanly too.
      await startTapping(view.container);
      expect(instances).toHaveLength(3);
      const third = instances[2]!;
      expect(third.signal!.aborted).toBe(false);

      view.unmount();
      expect(third.signal!.aborted).toBe(true);
      third.fireReading("04:dd:ee:ff");
      expect(bindTappedBandMock).not.toHaveBeenCalled();
    } finally {
      view.unmount();
    }
  });

  it("handles only a single NFC tag read and aborts immediately", async () => {
    const view = await mountPair();
    try {
      await startTapping(view.container);

      const reader = instances[0]!;
      await act(async () => {
        reader.fireReading("04:11:22:33");
        reader.fireReading("04:44:55:66");
        await Promise.resolve();
      });

      expect(reader.signal!.aborted).toBe(true);
      expect(bindTappedBandMock).toHaveBeenCalledTimes(1);
      expect(bindTappedBandMock).toHaveBeenCalledWith("04112233");
    } finally {
      view.unmount();
    }
  });
});
