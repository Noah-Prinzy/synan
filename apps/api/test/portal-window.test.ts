/**
 * How many portal codes a phone is given (D-41, O-07): the base batch outside an event, up to
 * `eventDayHours` ahead from 3 hours before the start until the end, never past the end.
 */
import { describe, expect, it } from "vitest";
import { EVENT_DAY_LEAD_MS, MAX_PORTAL_BATCH, portalBatchCount } from "../src/domain/qr.js";

const H = 3600 * 1000;
const start = Date.parse("2026-11-22T09:00:00Z");
const event = { starts_at: new Date(start), ends_at: new Date(start + 8 * H) };
const opts = { codeTtlS: 60, baseCount: 15, eventDayHours: 4 };

describe("portal batch size", () => {
  it("gives the base batch the day before and after the event", () => {
    expect(portalBatchCount(start - 24 * H, opts, event)).toBe(15);
    expect(portalBatchCount(start - EVENT_DAY_LEAD_MS - 60_000, opts, event)).toBe(15);
    expect(portalBatchCount(start + 8 * H, opts, event)).toBe(15);
  });

  it("covers four hours from three hours before the start", () => {
    expect(portalBatchCount(start - EVENT_DAY_LEAD_MS, opts, event)).toBe(240);
    expect(portalBatchCount(start, opts, event)).toBe(240);
  });

  it("counts from the start of the current one-minute window", () => {
    expect(portalBatchCount(start + 30_000, opts, event)).toBe(241);
  });

  it("never reaches past the end of the event, and never drops below the base batch", () => {
    expect(portalBatchCount(start + 6 * H, opts, event)).toBe(120);
    expect(portalBatchCount(start + 8 * H - 5 * 60_000, opts, event)).toBe(15);
  });

  it("never signs more than MAX_PORTAL_BATCH codes, whatever the settings", () => {
    const long = { starts_at: new Date(start), ends_at: new Date(start + 48 * H) };
    expect(portalBatchCount(start, { codeTtlS: 10, baseCount: 15, eventDayHours: 12 }, long)).toBe(MAX_PORTAL_BATCH);
  });

  it("is off with eventDayHours 0 and for an event without dates", () => {
    expect(portalBatchCount(start, { ...opts, eventDayHours: 0 }, event)).toBe(15);
    expect(portalBatchCount(start, opts, { starts_at: null, ends_at: null })).toBe(15);
    expect(portalBatchCount(start, opts, null)).toBe(15);
  });
});
