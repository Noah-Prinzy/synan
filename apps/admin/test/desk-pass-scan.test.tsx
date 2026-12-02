// @vitest-environment happy-dom
/**
 * The desk's "Scan pass" and "Tap band" (desk/pass-code.ts, desk/use-band-tap.ts, band-field.tsx).
 *
 * A camera cannot run here, so the camera itself is not exercised: these tests start from the
 * text a camera (or a QR reader that types) hands over, and check it becomes a desk search for
 * that pass. The phone's NFC is faked with a stand-in for the browser's NDEFReader.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { base64urlEncode, buildSignedQr } from "@synan/contracts/qr";
import type { DeskRegistrationPage } from "@synan/mock/command";
import { cleanup, renderHook } from "./render-hook";

const registrations = vi.hoisted(() => vi.fn<(eventId: string, query: { q?: string; limit?: number }) => Promise<DeskRegistrationPage>>());
vi.mock("../src/desk/desk-api", () => ({
  desk: { registrations },
  isOffline: () => false,
}));

const { looksLikePassCode, passQueryFromScan } = await import("../src/desk/pass-code");
const { useDeskSearch } = await import("../src/desk/use-desk-search");
const { BandField } = await import("../src/desk/band-field");

const EVENT = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const bytes = (n: number, fill: number) => new Uint8Array(n).fill(fill);
/** A pass reference as the server stores it: 16 bytes, 22 base64url characters. */
const REF = base64urlEncode(Uint8Array.from({ length: 16 }, (_, i) => i * 13 + 7));
const CID = base64urlEncode(bytes(16, 9));

/** The rotating code on the attendee's phone (signature bytes need not be real: the desk does not check them). */
const portalCode = (ref = REF) => buildSignedQr({ kind: "portal", kid: "5e7a11c0", exp: 1_800_000_000, ttl: 60, ref }).finish(bytes(64, 1));
/** The single-use code in the pass email. */
const emailCode = (ref = REF) => buildSignedQr({ kind: "email", kid: "5e7a11c0", exp: 1_800_000_000, ref, cid: CID }).finish(bytes(64, 2));

describe("a pass read at the desk", () => {
  it("becomes its 22-character pass reference, the text the desk search already matches", () => {
    expect(REF).toHaveLength(22);
    expect(passQueryFromScan(portalCode())).toEqual({ ok: true, query: REF, kind: "portal" });
    expect(passQueryFromScan(emailCode())).toEqual({ ok: true, query: REF, kind: "email" });
  });

  it("tolerates the line break a keyboard-style QR reader adds", () => {
    expect(passQueryFromScan(`${portalCode()}\n`)).toMatchObject({ ok: true, query: REF });
  });

  it("refuses, in words a clerk can act on, a code that is not an event pass", () => {
    for (const text of ["https://example.com/menu", "WIFI:S:venue;T:WPA;P:secret;;", portalCode().slice(0, -1), ""]) {
      const scan = passQueryFromScan(text);
      expect(scan.ok, text).toBe(false);
      if (!scan.ok) expect(scan.problem).toMatch(/^(This code is not an event pass|Nothing was read)/);
    }
    expect(looksLikePassCode("Ada Lovelace")).toBe(false);
    expect(looksLikePassCode(portalCode())).toBe(true);
  });

  it("finds the attendee: the desk searches this event for that pass reference", async () => {
    vi.useFakeTimers();
    try {
      registrations.mockReset();
      registrations.mockResolvedValue({ items: [], next_cursor: null });
      const scan = passQueryFromScan(portalCode());
      if (!scan.ok) throw new Error("the code should read");
      renderHook(({ q }: { q: string }) => useDeskSearch(EVENT, q), { q: scan.query });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
      expect(registrations).toHaveBeenCalledTimes(1);
      expect(registrations).toHaveBeenCalledWith(EVENT, { q: REF, limit: 20 });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("tapping a band on the phone", () => {
  type Listener = (event: { serialNumber: string }) => void;
  let reader: { reading?: Listener; error?: () => void; signal?: AbortSignal } = {};
  let root: Root | null = null;
  let container: HTMLDivElement;

  class FakeReader {
    addEventListener(type: string, fn: Listener & (() => void)) {
      if (type === "reading") reader.reading = fn;
      else reader.error = fn;
    }
    async scan(options?: { signal?: AbortSignal }) {
      reader.signal = options?.signal;
    }
  }

  beforeEach(() => {
    reader = {};
    (window as unknown as { NDEFReader?: unknown }).NDEFReader = FakeReader;
    container = document.createElement("div");
    document.body.appendChild(container);
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    container.remove();
    delete (window as unknown as { NDEFReader?: unknown }).NDEFReader;
    cleanup();
  });

  function mount(onSubmit: (value: string) => void, onChange: (value: string) => void = () => {}) {
    root = createRoot(container);
    act(() => root!.render(createElement(BandField, { label: "Band number", value: "", onChange, onSubmit })));
  }
  const button = (name: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(name));

  it("offers Tap band where the phone can read NFC, and binds the band it reads as a USB reader would", async () => {
    const onSubmit = vi.fn();
    const onChange = vi.fn();
    mount(onSubmit, onChange);
    const tap = button("Tap band");
    expect(tap).toBeDefined();
    await act(async () => {
      tap!.click();
    });
    expect(container.textContent).toContain("Hold the band flat against the back of this phone.");
    expect(button("Stop reading")).toBeDefined();
    await act(async () => {
      reader.reading?.({ serialNumber: "04:a1:b2:c3:d4:e5:f6" });
    });
    expect(onChange).toHaveBeenCalledWith("04A1B2C3D4E5F6");
    expect(onSubmit).toHaveBeenCalledWith("04A1B2C3D4E5F6");
    // One band per tap: the phone stopped listening.
    expect(reader.signal?.aborted).toBe(true);
    expect(button("Tap band")).toBeDefined();
  });

  it("does not offer Tap band where the browser has no NFC; typing still works", () => {
    delete (window as unknown as { NDEFReader?: unknown }).NDEFReader;
    mount(vi.fn());
    expect(button("Tap band")).toBeUndefined();
    expect(container.querySelector("input")).not.toBeNull();
  });
});
