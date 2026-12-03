// @vitest-environment happy-dom
/**
 * A4 · Pass rotating QR lifecycle (screens/pass.tsx):
 * - A pre-event 15-minute batch with >=5 codes left upgrades once on entering the 3-hour event-day
 *   window (D-41) and does not loop even if the server returns a short batch.
 * - A transient getCodes() failure while online offers a working "Try again" recovery button.
 * - Offline with no cached codes shows the connection warning without a retry button.
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Pass, PortalCodeBatch } from "../src/data/pass";
import { codeBatch } from "./fixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makePass(overrides?: Partial<Pass["event"]>): Pass {
  return {
    holder: "Amara Nansubuga",
    tier: "ORDINARY",
    eventId: "e1",
    event: {
      slug: "nexus-summit-2026",
      title: "Nexus Summit 2026",
      startsAt: "2026-12-01T10:00:00.000Z",
      endsAt: "2026-12-01T18:00:00.000Z",
      timezone: "UTC",
      venue: "Nexus Hall",
      ...overrides,
    },
    state: "NOT YET BOUND",
    band: null,
    bandLost: false,
    nearestDesk: "Main desk",
  };
}

describe("PassTicket rotating code upgrade and retry", () => {
  let nowMs: number;
  let cachedBatch: PortalCodeBatch | null;
  let getCodesMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    nowMs = Date.parse("2026-12-01T07:05:00.000Z");
    cachedBatch = null;
    getCodesMock = vi.fn();
  });

  afterEach(() => {
    vi.doUnmock("../src/data/pass");
    vi.doUnmock("../src/data/live");
    vi.doUnmock("../src/screens/desk-code");
  });

  async function mountTicket(opts: { pass?: Pass; online?: boolean } = {}) {
    const actualPass = await vi.importActual<typeof import("../src/data/pass")>("../src/data/pass");
    vi.doMock("../src/data/pass", () => ({
      ...actualPass,
      initialCodes: () => cachedBatch,
      getCodes: () => getCodesMock(),
      emailPassCopy: vi.fn(async () => undefined),
      watchPass: () => () => undefined,
      passChoices: () => [],
      selectPass: vi.fn(),
    }));
    vi.doMock("../src/data/live", () => ({
      useNow: () => nowMs,
      useDataVersion: () => 0,
    }));
    vi.doMock("../src/screens/desk-code", () => ({
      DeskCodeBlock: () => null,
      DeskCodeSheet: () => null,
    }));

    const { PassTicket } = await import("../src/screens/pass");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const render = async (online = opts.online ?? true) => {
      await act(async () => {
        root.render(
          createElement(
            MemoryRouter,
            null,
            createElement(PassTicket, { pass: opts.pass ?? makePass(), online }),
          ),
        );
      });
    };

    await render(opts.online ?? true);
    return {
      container,
      render,
      unmount: () => {
        act(() => root.unmount());
        container.remove();
      },
    };
  }

  it("upgrades a pre-event 15-minute batch with >=5 codes left once inside the 3-hour window, without looping", async () => {
    // Cached at 06:55 (before 07:00 window); at 07:05 there are still 5+ codes left (until 07:10).
    cachedBatch = codeBatch(Date.parse("2026-12-01T06:55:00.000Z"), 15);
    // Server answers with a 4-hour batch (240 one-minute codes, 07:05 -> 11:05).
    const upgraded = codeBatch(Date.parse("2026-12-01T07:05:00.000Z"), 240);
    getCodesMock.mockResolvedValue(upgraded);

    const mounted = await mountTicket({ online: true });
    try {
      expect(getCodesMock).toHaveBeenCalledTimes(1);
      expect(mounted.container.textContent).toContain("11:05");

      // Re-rendering in-window does not refetch again.
      await mounted.render(true);
      expect(getCodesMock).toHaveBeenCalledTimes(1);
    } finally {
      mounted.unmount();
    }
  });

  it("does not loop upgrade requests if the server returns a short batch (e.g. QR_EVENT_DAY_HOURS=0)", async () => {
    cachedBatch = codeBatch(Date.parse("2026-12-01T06:55:00.000Z"), 15);
    getCodesMock.mockResolvedValue(codeBatch(Date.parse("2026-12-01T07:05:00.000Z"), 15));

    const mounted = await mountTicket({ online: true });
    try {
      expect(getCodesMock).toHaveBeenCalledTimes(1);
      await mounted.render(true);
      expect(getCodesMock).toHaveBeenCalledTimes(1);
    } finally {
      mounted.unmount();
    }
  });

  it("recovers from a transient online getCodes() failure via the Try again button", async () => {
    const fresh = codeBatch(Date.parse("2026-12-01T07:05:00.000Z"), 15);
    getCodesMock.mockRejectedValueOnce(new Error("network blip")).mockResolvedValueOnce(fresh);

    const mounted = await mountTicket({ online: true });
    try {
      expect(getCodesMock).toHaveBeenCalledTimes(1);
      expect(mounted.container.textContent).toContain("Couldn't load a fresh code");
      const retryBtn = Array.from(mounted.container.querySelectorAll("button")).find((btn) => btn.textContent?.trim() === "Try again");
      expect(retryBtn).toBeDefined();

      await act(async () => {
        retryBtn!.click();
      });

      expect(getCodesMock).toHaveBeenCalledTimes(2);
      expect(mounted.container.querySelector('svg[role="img"]')).not.toBeNull();
      expect(mounted.container.textContent).toContain("07:20");
    } finally {
      mounted.unmount();
    }
  });

  it("shows the offline notice without a retry button when offline with no cached codes", async () => {
    const mounted = await mountTicket({ online: false });
    try {
      expect(getCodesMock).not.toHaveBeenCalled();
      expect(mounted.container.textContent).toContain("Your pass needs a connection");
      const retryBtn = Array.from(mounted.container.querySelectorAll("button")).find((btn) => btn.textContent?.trim() === "Try again");
      expect(retryBtn).toBeUndefined();
    } finally {
      mounted.unmount();
    }
  });
});
