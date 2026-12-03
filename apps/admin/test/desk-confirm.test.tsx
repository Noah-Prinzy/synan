// @vitest-environment happy-dom
/**
 * D-42 · the desk's confirm step (desk/confirm-identity.tsx in desk/attendee-card.tsx), and the desk
 * mock's rules, which mirror the API's: the bind step shows only after the holder is confirmed, by
 * their desk code or a photo ID the clerk checked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { deskCodeAt } from "@synan/contracts/desk-code";
import { MockClock, mockDeskSecret } from "@synan/mock";
import type { DeskConfirmation, DeskRegistration } from "@synan/mock/command";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const api = vi.hoisted(() => ({
  registration: vi.fn(),
  deskRequest: vi.fn(),
  confirmIdentity: vi.fn(),
  bind: vi.fn(),
  mock: { isOffline: () => false },
}));
vi.mock("../src/desk/desk-api", () => ({
  desk: api,
  deskIsMock: false,
  deskNow: () => Date.now(),
  isOffline: () => false,
  deskErrorCode: (e: { code?: string }) => e?.code ?? "INTERNAL",
  fieldMessage: (e: { fields?: Record<string, string> }, field: string) => e?.fields?.[field] ?? null,
  deskFailure: (_e: unknown, subject: string) => `${subject}.`,
}));
vi.mock("../src/live/backend", () => ({ DEV_TOOLS: false }));

const { AttendeeCard } = await import("../src/desk/attendee-card");
const { StepUpProvider } = await import("../src/desk/step-up");
const { createDeskMock } = await import("@synan/mock/command");

const EVENT = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const row: DeskRegistration = {
  id: "11111111-1111-4111-8111-111111111111",
  event_id: EVENT,
  tier: "ORDINARY",
  state: "confirmed",
  zone_presence_consent_at: null,
  created_at: "2026-11-01T10:00:00.000Z",
  attendee: { id: "22222222-2222-4222-8222-222222222222", full_name: "Ada Okello", email: "ada@example.test" },
  credential_id: "33333333-3333-4333-8333-333333333333",
  credential_state: "issued",
  band_hint: null,
  checked_in_at: null,
  band_lost: false,
  carrier_id: null,
  pass_sent_at: null,
} as DeskRegistration;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  api.registration.mockResolvedValue(row);
  api.deskRequest.mockResolvedValue({ requested: true, expires_at: new Date(Date.now() + 120_000).toISOString() });
  // happy-dom has no <dialog> modal API: enough for the dialog to open and close.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  // matchMedia, used by the flow frame.
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const buttonNamed = (name: string | RegExp) =>
  [...container.ownerDocument.querySelectorAll("button")].find((b) => (typeof name === "string" ? b.textContent?.trim() === name : name.test(b.textContent ?? "")));
function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function open() {
  act(() =>
    root.render(
      createElement(AttendeeCard, {
        initial: row,
        eventId: EVENT,
        timeZone: "Africa/Kampala",
        readOnly: false,
        offline: false,
        focusBand: false,
        onClose: () => undefined,
        onChanged: () => undefined,
        onCompleted: () => undefined,
      }),
    ),
  );
  await flush();
}

const confirmation = (method: "code" | "id_checked"): DeskConfirmation => ({
  registration_id: row.id,
  method,
  confirmed_at: new Date().toISOString(),
  valid_until: new Date(Date.now() + 600_000).toISOString(),
});

describe("D8 · confirm who they are, then bind", () => {
  it("opening someone with no band asks their phone for the code, and shows no bind step until they are confirmed", async () => {
    await open();
    expect(api.deskRequest).toHaveBeenCalledTimes(1);
    expect(api.deskRequest).toHaveBeenCalledWith(row.id);
    expect(container.textContent).toContain("Confirm who they are");
    expect(container.textContent).toContain("Ask for the code on their phone");
    expect(buttonNamed("Bind band")).toBeUndefined();
    expect(container.querySelector("#desk-bind")).toBeNull();
  });

  it("a wrong code says so and keeps the bind step closed; the right code opens it", async () => {
    await open();
    const input = container.querySelector<HTMLInputElement>("[data-testid=desk-confirm-code]")!;
    api.confirmIdentity.mockRejectedValueOnce({ code: "VALIDATION_FAILED", fields: { code: "That code is not right. Ask them to read the code on their pass again (4 tries left)." } });
    type(input, "1234");
    await act(async () => buttonNamed("Confirm")!.click());
    await flush();
    expect(api.confirmIdentity).toHaveBeenCalledWith(row.id, { method: "code", code: "1234" });
    expect(container.textContent).toContain("4 tries left");
    expect(buttonNamed("Bind band")).toBeUndefined();

    api.confirmIdentity.mockResolvedValueOnce(confirmation("code"));
    type(input, "5678");
    await act(async () => buttonNamed("Confirm")!.click());
    await flush();
    expect(container.textContent).toContain("Confirmed by desk code");
    expect(buttonNamed("Bind band")).toBeDefined();
  });

  it("only digits go in, and fewer than four are caught before asking the server", async () => {
    await open();
    const input = container.querySelector<HTMLInputElement>("[data-testid=desk-confirm-code]")!;
    type(input, "12a");
    expect(input.value).toBe("12");
    await act(async () => buttonNamed("Confirm")!.click());
    await flush();
    expect(api.confirmIdentity).not.toHaveBeenCalled();
    expect(container.textContent).toContain("four digits");
  });

  it("locked after too many wrong codes: says so, and the photo-ID way (with its confirm dialog) still opens the bind step", async () => {
    await open();
    const input = container.querySelector<HTMLInputElement>("[data-testid=desk-confirm-code]")!;
    api.confirmIdentity.mockRejectedValueOnce({ code: "RATE_LIMITED", fields: {} });
    type(input, "0000");
    await act(async () => buttonNamed("Confirm")!.click());
    await flush();
    expect(container.textContent).toContain("code entry is locked");
    expect(container.querySelector("[data-testid=desk-confirm-code]")).toBeNull();

    await act(async () => buttonNamed(/No code\? I checked their photo ID/)!.click());
    expect(document.body.textContent).toContain("You checked their photo ID?");
    expect(api.confirmIdentity).toHaveBeenCalledTimes(1); // the dialog asks first
    api.confirmIdentity.mockResolvedValueOnce(confirmation("id_checked"));
    await act(async () => buttonNamed("Yes, I checked it")!.click());
    await flush();
    expect(api.confirmIdentity).toHaveBeenLastCalledWith(row.id, { method: "id_checked" });
    expect(container.textContent).toContain("Photo ID checked");
    expect(buttonNamed("Bind band")).toBeDefined();
  });

  it("a lost band: the replacement step opens only after the holder is confirmed; a damaged band needs no confirmation", async () => {
    const banded = { ...row, band_hint: "••••81BF", carrier_id: "44444444-4444-4444-8444-444444444444" };
    api.registration.mockResolvedValue(banded);
    act(() =>
      root.render(
        createElement(StepUpProvider, null, createElement(AttendeeCard, {
          initial: banded, eventId: EVENT, timeZone: "UTC", readOnly: false, offline: false, focusBand: false,
          onClose: () => undefined, onChanged: () => undefined, onCompleted: () => undefined,
        })),
      ),
    );
    await flush();
    await act(async () => buttonNamed(/^Lost band/)!.click());
    await flush();
    expect(api.deskRequest).toHaveBeenCalledWith(row.id);
    expect(container.textContent).toContain("Confirm who they are");
    expect(container.textContent).not.toContain("Replace the band");
    api.confirmIdentity.mockResolvedValueOnce(confirmation("id_checked"));
    await act(async () => buttonNamed(/No code\? I checked their photo ID/)!.click());
    await act(async () => buttonNamed("Yes, I checked it")!.click());
    await flush();
    expect(container.textContent).toContain("Photo ID checked");
    expect(container.querySelector("#desk-confirm")).toBeNull();

    // Back out and take the damaged-band way: no confirm step at all.
    act(() => root.unmount());
    root = createRoot(container);
    act(() =>
      root.render(
        createElement(StepUpProvider, null, createElement(AttendeeCard, {
          initial: banded, eventId: EVENT, timeZone: "UTC", readOnly: false, offline: false, focusBand: false,
          onClose: () => undefined, onChanged: () => undefined, onCompleted: () => undefined,
        })),
      ),
    );
    await flush();
    await act(async () => buttonNamed(/^Rebind/)!.click());
    await flush();
    expect(container.querySelector("#desk-confirm")).toBeNull();
  });

  it("someone who already has a band is not asked for a code", async () => {
    api.registration.mockResolvedValue({ ...row, band_hint: "••••81BF" });
    act(() =>
      root.render(
        createElement(AttendeeCard, {
          initial: { ...row, band_hint: "••••81BF" },
          eventId: EVENT,
          timeZone: "UTC",
          readOnly: false,
          offline: false,
          focusBand: false,
          onClose: () => undefined,
          onChanged: () => undefined,
          onCompleted: () => undefined,
        }),
      ),
    );
    await flush();
    expect(api.deskRequest).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("Confirm who they are");
  });
});

describe("the desk mock follows the API's rules (D-42)", () => {
  /** A desk mock over a stand-in configure that knows one registration. */
  function mockDesk() {
    const clock = new MockClock(Date.UTC(2026, 11, 3, 9, 0, 0));
    const attendee = {
      registration_id: row.id, attendee_id: row.attendee.id, full_name: "Ada Okello", email: "ada@example.test", tier: "ORDINARY", state: "confirmed",
      credential_id: row.credential_id, credential_state: "issued", band_hint: null, carrier_id: null, pass_sent_at: null, checked_in: false, last_scan_at: null,
    };
    const configure = {
      deskAttendee: async () => attendee,
      bindBand: async () => ({ ...attendee, band_hint: "••••ABCD", carrier_id: "c1" }),
      replaceBand: async () => ({ ...attendee, band_hint: "••••EF01", carrier_id: "c2" }),
    };
    const desk = createDeskMock({ configure: configure as never, clock, latencyMs: 0, demo: false });
    return { desk, clock };
  }

  it("binds only after a confirmation, for 10 minutes", async () => {
    const { desk, clock } = mockDesk();
    await desk.registration(EVENT, row.id);
    await expect(desk.bind({ registration_id: row.id, identifier: "04A1B2C3D4E5" })).rejects.toMatchObject({ code: "IDENTITY_NOT_CONFIRMED" });
    await desk.confirmIdentity(row.id, { method: "id_checked" });
    clock.advance(10 * 60_000 + 1);
    await expect(desk.bind({ registration_id: row.id, identifier: "04A1B2C3D4E5" })).rejects.toMatchObject({ code: "IDENTITY_NOT_CONFIRMED" });
    const code = deskCodeAt(mockDeskSecret(row.id), clock.now());
    await desk.confirmIdentity(row.id, { method: "code", code });
    await expect(desk.bind({ registration_id: row.id, identifier: "04A1B2C3D4E5" })).resolves.toMatchObject({ kind: "nfc" });
  });

  it("replaces a lost band only after a confirmation; a damaged one without", async () => {
    const { desk, clock } = mockDesk();
    await desk.registration(EVENT, row.id);
    desk.mock.expireMfa();
    await desk.verifyMfa({ code: "123456" });
    // The desk learns the band's carrier from a row that has one.
    await expect(desk.rebind("c1", { identifier: "04A1B2C3D4E6", reason: "lost it", disposition: "lost" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await desk.confirmIdentity(row.id, { method: "id_checked" });
    await desk.bind({ registration_id: row.id, identifier: "04A1B2C3D4E5" }); // now carrier c1 is known
    clock.advance(10 * 60_000 + 1);
    await desk.verifyMfa({ code: "123456" });
    await expect(desk.rebind("c1", { identifier: "04A1B2C3D4E6", reason: "lost it", disposition: "lost" })).rejects.toMatchObject({ code: "IDENTITY_NOT_CONFIRMED" });
    await expect(desk.rebind("c1", { identifier: "04A1B2C3D4E7", reason: "strap broke", disposition: "damaged" })).resolves.toMatchObject({ kind: "nfc" });
    await desk.confirmIdentity(row.id, { method: "id_checked" });
    await expect(desk.rebind("c2", { identifier: "04A1B2C3D4E8", reason: "lost it", disposition: "lost" })).resolves.toMatchObject({ kind: "nfc" });
  });

  it("ten wrong codes in 24 hours lock code entry until a confirmation", async () => {
    const { desk, clock } = mockDesk();
    await desk.registration(EVENT, row.id);
    const secret = mockDeskSecret(row.id);
    const wrong = () => ["0000", "1111", "2222", "3333", "4444", "5555"].find((c) => ![-1, 0, 1].map((d) => deskCodeAt(secret, clock.now() + d * 30_000)).includes(c))!;
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 5; i++) await desk.confirmIdentity(row.id, { method: "code", code: wrong() }).catch(() => undefined);
      clock.advance(16 * 60_000);
    }
    await expect(desk.confirmIdentity(row.id, { method: "code", code: deskCodeAt(secret, clock.now()) })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await desk.confirmIdentity(row.id, { method: "id_checked" });
    await expect(desk.confirmIdentity(row.id, { method: "code", code: deskCodeAt(secret, clock.now()) })).resolves.toMatchObject({ method: "code" });
  });

  it("checks the code the attendee mock's pass shows; five wrong lock code entry for 15 minutes", async () => {
    const { desk, clock } = mockDesk();
    await desk.registration(EVENT, row.id);
    const secret = mockDeskSecret(row.id);
    const near = () => [-1, 0, 1].map((d) => deskCodeAt(secret, clock.now() + d * 30_000));
    const wrong = () => ["0000", "1111", "2222", "3333", "4444", "5555"].find((c) => !near().includes(c))!;
    for (let i = 0; i < 4; i++) await expect(desk.confirmIdentity(row.id, { method: "code", code: wrong() })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(desk.confirmIdentity(row.id, { method: "code", code: wrong() })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(desk.confirmIdentity(row.id, { method: "code", code: deskCodeAt(secret, clock.now()) })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(desk.confirmIdentity(row.id, { method: "id_checked" })).resolves.toMatchObject({ method: "id_checked" });
    clock.advance(15 * 60_000);
    await expect(desk.confirmIdentity(row.id, { method: "code", code: deskCodeAt(secret, clock.now() - 30_000) })).resolves.toMatchObject({ method: "code" });
  });
});
