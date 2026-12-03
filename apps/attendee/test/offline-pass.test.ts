// @vitest-environment happy-dom
/**
 * The pass with no connection (docs/06 A4, A3 success):
 * - which code the screen can show offline (offline/codes.ts): only a portal code whose window
 *   holds the moment, never an expired one, and how long the kept codes last;
 * - the per-device memory that stops the "Save your pass" prompt (offline/saved.ts);
 * - the picture of the pass (offline/pass-image.ts) holds the details for the desk and no code;
 * - iPhone and iPad detection for the "Add to home screen" steps (offline/install.ts).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { codeState, goodUntil, minutesLeft, shouldUpgradeForEventDay } from "../src/offline/codes";
import { SAVED_KEY, isSaved, markImageSaved, markInstalled, readSaved } from "../src/offline/saved";
import { imageFileName, passImageLines } from "../src/offline/pass-image";
import { isAppleTouch } from "../src/offline/install";
import type { Pass } from "../src/data/pass";
import { codeBatch, codeText } from "./fixtures";

vi.mock("../src/data/backend", () => ({ backend: {} }));

describe("the code the pass shows with no connection", () => {
  const start = Date.parse("2026-12-01T10:00:00.000Z");
  const batch = codeBatch(start, 15);

  it("is the kept code whose window holds the moment, good until the last kept code ends", () => {
    const state = codeState(batch, start + 5 * 60_000 + 1);
    expect(state.kind).toBe("live");
    if (state.kind !== "live") return;
    expect(state.code.code).toBe(codeText(5));
    expect(state.goodUntilMs).toBe(start + 15 * 60_000);
    expect(goodUntil(batch)).toBe(start + 15 * 60_000);
    expect(minutesLeft(state, start + 5 * 60_000 + 1)).toBe(9);
  });

  it("runs out when the kept codes are used up: no expired code is ever offered to the gate", () => {
    expect(codeState(batch, start + 15 * 60_000)).toEqual({ kind: "ran-out" });
    expect(codeState(batch, start - 1)).toEqual({ kind: "ran-out" });
    expect(minutesLeft({ kind: "ran-out" }, start)).toBe(0);
  });

  it("has nothing before the first batch reaches the device", () => {
    expect(codeState(null, start)).toEqual({ kind: "none" });
    expect(codeState({ ...batch, codes: [] }, start)).toEqual({ kind: "none" });
  });

  it("upgrades a pre-event batch once the event-day window opens (3 hours before start), and stops afterwards", () => {
    const event = { startsAt: "2026-12-01T10:00:00.000Z", endsAt: "2026-12-01T18:00:00.000Z" };
    // Fetched at 06:55 (before the 07:00 window opens).
    const preEvent = codeBatch(Date.parse("2026-12-01T06:55:00.000Z"), 15);
    expect(shouldUpgradeForEventDay(preEvent, Date.parse("2026-12-01T06:59:59.000Z"), event)).toBe(false);
    expect(shouldUpgradeForEventDay(preEvent, Date.parse("2026-12-01T07:00:00.000Z"), event)).toBe(true);
    expect(shouldUpgradeForEventDay(preEvent, Date.parse("2026-12-01T18:00:00.000Z"), event)).toBe(false);

    // Once fetched inside the window, no second upgrade fires (even if the batch is short).
    const inWindow = codeBatch(Date.parse("2026-12-01T07:01:00.000Z"), 15);
    expect(shouldUpgradeForEventDay(inWindow, Date.parse("2026-12-01T07:05:00.000Z"), event)).toBe(false);

    // Works when endsAt is absent (older cached pass) and stays false when startsAt is missing.
    expect(shouldUpgradeForEventDay(preEvent, Date.parse("2026-12-01T07:02:00.000Z"), { startsAt: event.startsAt })).toBe(true);
    expect(shouldUpgradeForEventDay(preEvent, Date.parse("2026-12-01T07:02:00.000Z"), { startsAt: null })).toBe(false);
    expect(shouldUpgradeForEventDay(null, Date.parse("2026-12-01T07:02:00.000Z"), event)).toBe(false);
  });
});

describe("remembering that the pass is saved on this device", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it("starts unsaved, so the prompt shows", () => {
    expect(readSaved()).toEqual({});
    expect(isSaved(readSaved(), "e1", false)).toBe(false);
  });

  it("counts a saved picture for that event only", () => {
    markImageSaved("e1", new Date("2026-12-02T09:00:00Z"));
    const record = readSaved();
    expect(record.images).toEqual({ e1: "2026-12-02T09:00:00.000Z" });
    expect(isSaved(record, "e1", false)).toBe(true);
    expect(isSaved(record, "e2", false)).toBe(false);
    expect(isSaved(record, null, false)).toBe(false);
  });

  it("counts the app on the home screen for every pass, and keeps the first time it was added", () => {
    markInstalled(new Date("2026-12-02T09:00:00Z"));
    markInstalled(new Date("2026-12-03T09:00:00Z"));
    const record = readSaved();
    expect(record.installedAt).toBe("2026-12-02T09:00:00.000Z");
    expect(isSaved(record, "e2", false)).toBe(true);
    expect(isSaved(record, null, false)).toBe(true);
  });

  it("never prompts inside the installed app", () => {
    expect(isSaved({}, "e1", true)).toBe(true);
  });

  it("keeps both ways side by side", () => {
    markImageSaved("e1");
    markInstalled();
    const record = readSaved();
    expect(record.images?.e1).toBeTypeOf("string");
    expect(record.installedAt).toBeTypeOf("string");
  });

  it("reads a damaged or foreign value as unsaved, never as an error", () => {
    for (const raw of ["not json", "[]", "null", '{"images":[1],"installedAt":3}']) {
      localStorage.setItem(SAVED_KEY, raw);
      expect(isSaved(readSaved(), "e1", false)).toBe(false);
    }
  });
});

describe("the picture of the pass", () => {
  const pass: Pass = {
    holder: "Amara Nansubuga",
    tier: "ORDINARY",
    eventId: "e1",
    event: { slug: "nexus-summit-2026", title: "Nexus Summit 2026", startsAt: "2026-11-22T06:00:00.000Z", timezone: "Africa/Kampala", venue: "Nexus Hall" },
    state: "NOT YET BOUND",
    band: null,
    bandLost: false,
    nearestDesk: "Main desk",
  };

  it("holds the details the desk looks a guest up by", () => {
    const lines = passImageLines(pass);
    expect(lines.holder).toBe("Amara Nansubuga");
    expect(lines.tierAndEvent).toBe("Ordinary · Nexus Summit 2026");
    expect(lines.when).toMatch(/doors 09:00/);
    expect(lines.venue).toBe("Nexus Hall");
  });

  it("holds no entrance code, so a shared copy admits no one, and says so", () => {
    const text = JSON.stringify(passImageLines(pass));
    expect(text).not.toMatch(/SYP1\.|SYE1\./);
    expect(text).toMatch(/not an entrance code/);
    expect(text).toMatch(/photo ID/);
  });

  it("leaves out what the event does not have yet", () => {
    const lines = passImageLines({ ...pass, event: { ...pass.event, startsAt: null, venue: "" } });
    expect(lines.when).toBeNull();
    expect(lines.venue).toBeNull();
  });

  it("is named after the event", () => {
    expect(imageFileName(pass)).toBe("synan-pass-nexus-summit-2026.png");
  });
});

describe("iPhone and iPad, where adding to the home screen is two taps the person makes", () => {
  it("knows an iPhone, and an iPad that says it is a Mac", () => {
    expect(isAppleTouch({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", maxTouchPoints: 5 })).toBe(true);
    expect(isAppleTouch({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 })).toBe(true);
  });

  it("does not mistake a Mac or an Android phone for one", () => {
    expect(isAppleTouch({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 })).toBe(false);
    expect(isAppleTouch({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)", maxTouchPoints: 5 })).toBe(false);
  });
});
