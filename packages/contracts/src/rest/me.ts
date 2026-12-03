/** Attendee self-service (02 §5 "Attendee self-service"). */
import { z } from "zod";
import { Id, IsoDateTime, pageOf, PageQuery } from "../common.js";
import { AttendeeTier, CarrierKind, CarrierState, CredentialState, NotificationKind, RegistrationState } from "../enums/index.js";
import { DESK_SECRET_PATTERN } from "../desk-code/index.js";
import { QR_PREFIX_PORTAL, QR_TEXT_LENGTH } from "../qr/index.js";
import { ATTENDEE, endpoint, type Access } from "./endpoint.js";
import { EventRef, EventSession } from "./events.js";
import { StaffAssignment } from "./staff.js";

/**
 * Without `event_id`: the attendee's current pass — the live event's, else the next one to start,
 * else the most recent (no longer an error when the attendee holds several passes).
 */
export const MeCredentialQuery = z.object({ event_id: Id.optional() });

/** POST /me/credential/resend: which event's pass to email. */
export const ResendMyCredential = z.object({ event_id: Id });
export type ResendMyCredential = z.infer<typeof ResendMyCredential>;
/** The same answer whether or not an email was sent. */
export const ResendMyCredentialAccepted = z.object({ accepted: z.literal(true) });

export const MyCredential = z.object({
  event_id: Id,
  registration_id: Id,
  tier: AttendeeTier,
  state: CredentialState,
  carriers: z.array(z.object({ kind: CarrierKind, state: CarrierState, identifier_hint: z.string() })),
  /** Room ids this pass is permitted to enter now (resolved server-side). */
  permitted_room_ids: z.array(Id),
  /** Additive; always present in server responses: the event this pass is for. */
  event: EventRef.optional(),
});
export type MyCredential = z.infer<typeof MyCredential>;

/** GET /me: the signed-in attendee. */
export const Me = z.object({
  /** The attendee's own id (the same value as `Principal.sub`); only ever theirs. */
  id: Id,
  full_name: z.string().nullable(),
  /** e.g. `o•••@example.com`; null for an anonymous (Public-tier) attendee. */
  email_masked: z.string().nullable(),
  /** e.g. `••••• 4567`; null when no phone is on file. */
  phone_masked: z.string().nullable(),
});
export type Me = z.infer<typeof Me>;

/** PATCH /me/profile: the caller's own identity (the old `PATCH /users/:id/profile` keeps working). */
export const UpdateMyProfile = z.object({
  full_name: z.string().trim().min(1).max(200).optional(),
  profile: z.record(z.string(), z.union([z.string().max(2000), z.boolean(), z.array(z.string().max(200))])).optional(),
  /** E.164-ish: digits, spaces, `+ - ( )`; null removes it. Held encrypted in the identity vault. */
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{6,24}$/).nullable().optional(),
});

/** One of the attendee's own registrations, with its event and pass state (unlisted events included). */
export const MyRegistrationItem = z.object({
  registration_id: Id,
  event: EventRef,
  tier: AttendeeTier,
  state: RegistrationState,
  created_at: IsoDateTime,
  checked_in_at: IsoDateTime.nullable(),
  zone_presence_consent: z.boolean(),
  /** State of the current pass, or null if none is issued. */
  credential_state: CredentialState.nullable(),
  /** The pass has a live wristband (bound or active). */
  band_bound: z.boolean(),
});
export type MyRegistrationItem = z.infer<typeof MyRegistrationItem>;

/**
 * POST /me/credential/report-lost: the attendee's own wristband is lost. The band is marked `lost`
 * at once, so it opens no door (online at once, offline gates at their next allowlist), and the desk
 * is told; a replacement is collected at the desk (no automatic re-issue). Idempotent.
 */
export const ReportLostBand = z.object({ event_id: Id });
export const ReportLostBandResult = z.object({
  /** False when the pass had no live band (nothing to mark). */
  marked_lost: z.boolean(),
  credential: MyCredential,
});

/**
 * One signed portal QR (D-12). `code` is the QR text: a compact Ed25519-signed code
 * (see `@synan/contracts/qr`), 125 characters.
 */
export const PortalCode = z.object({
  code: z.string().length(QR_TEXT_LENGTH.portal).startsWith(QR_PREFIX_PORTAL),
  not_before: IsoDateTime,
  expires_at: IsoDateTime,
});
export type PortalCode = z.infer<typeof PortalCode>;

export const PortalCodeBatch = z.object({
  /** `qr_kid` of the signing key (matches `SigningKey.qr_kid`). */
  kid: z.string().regex(/^[0-9a-f]{8}$/),
  /** Show codes[i] while not_before ≤ now < expires_at. */
  codes: z.array(PortalCode).min(1),
  /** Seconds each code is shown before the next takes over. */
  rotate_every_s: z.number().int().positive(),
  server_time: IsoDateTime,
  /**
   * Additive (D-42): this pass's desk secret, 32 random bytes base64url. The phone keeps it with
   * the codes and derives the four-digit desk code from it (`@synan/contracts/desk-code`), offline
   * included. Only ever sent to the pass's own holder; a replaced pass has a new one.
   */
  desk_secret: z.string().regex(DESK_SECRET_PATTERN).optional(),
});
export type PortalCodeBatch = z.infer<typeof PortalCodeBatch>;

/** The signed-in attendee's own registration for one event: the event page's "Your status" panel. */
export const MyRegistrationQuery = z.object({ event_id: Id });
export const MyRegistration = z.object({
  registration_id: Id,
  event_id: Id,
  tier: AttendeeTier,
  state: RegistrationState,
  /** First admission at this event; null until then. */
  checked_in_at: IsoDateTime.nullable(),
  checked_in: z.boolean(),
  zone_presence_consent: z.boolean(),
  /** State of the pass, or null if none is issued yet. */
  credential_state: CredentialState.nullable(),
});
export type MyRegistration = z.infer<typeof MyRegistration>;
/** `registration` is null when the attendee is not registered for this event (not an error). */
export const MyRegistrationResponse = z.object({ registration: MyRegistration.nullable() });
export type MyRegistrationResponse = z.infer<typeof MyRegistrationResponse>;

export const SelfBindRequest = z.object({
  event_id: Id,
  binding: z.discriminatedUnion("via", [
    z.object({ via: z.literal("nfc"), uid: z.string().regex(/^[0-9A-Fa-f]{8,32}$/) }),
    /** Six-character code read out by the desk clerk (01 §5.3). */
    z.object({ via: z.literal("desk_code"), code: z.string().regex(/^[A-HJ-NP-Z2-9]{6}$/) }),
  ]),
});

export const Notification = z.object({
  id: Id,
  kind: NotificationKind,
  at: IsoDateTime,
  title: z.string(),
  body: z.string(),
  read: z.boolean(),
});
export type Notification = z.infer<typeof Notification>;

/** Mark notifications read. Ids that are not the caller's (or not visible any more) answer `read: false`, like unknown ones. */
export const MarkNotificationsRead = z.object({ ids: z.array(Id).min(1).max(200) });
export const MarkNotificationsReadResult = z.object({ items: z.array(z.object({ id: Id, read: z.boolean() })) });

/**
 * An operator announcement to an event's confirmed attendees, optionally one tier. Shown in
 * /me/notifications until 7 days after the event ends. Keep it generic: no locations of people,
 * no names.
 */
export const BroadcastNotification = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(1000),
  tier: AttendeeTier.optional(),
  kind: z.enum(["event", "session", "security"]).default("event"),
});
export const BroadcastNotificationResult = z.object({ id: Id, event_id: Id, tier: AttendeeTier.nullable(), created_at: IsoDateTime });

export const DataRequestAccepted = z.object({ request_id: Id, state: z.enum(["queued"]) });

const STAFF_SELF: readonly Access[] = ["security_staff", "speaker", "crew", "desk_clerk"];

export const meEndpoints = {
  myCredential: endpoint({ method: "GET", path: "/me/credential", access: ATTENDEE, query: MeCredentialQuery, response: MyCredential }),
  bindMyCredential: endpoint({ method: "POST", path: "/me/credential/bind", access: ATTENDEE, rateLimit: "auth", body: SelfBindRequest, response: MyCredential }),
  myCodes: endpoint({ method: "GET", path: "/me/credential/codes", access: ATTENDEE, rateLimit: "auth", query: MeCredentialQuery, response: PortalCodeBatch }),
  /**
   * Addition: "Email me a copy" on the pass screen — a fresh single-use emailed QR of the attendee's
   * own credential for that event, to the address on file (the previous emailed copy stops working).
   * Always 202 `{ accepted: true }`, whether or not anything was sent (no registration, unusable
   * credential, no address, per-attendee hourly limit). Sent through the email outbox; audited without the address.
   */
  resendMyCredential: endpoint({ method: "POST", path: "/me/credential/resend", access: ATTENDEE, body: ResendMyCredential, response: ResendMyCredentialAccepted, status: 202 }),
  /** Not in 02 §5: the attendee's own registration for one event. Proposed addition. */
  myRegistration: endpoint({ method: "GET", path: "/me/registration", access: ATTENDEE, query: MyRegistrationQuery, response: MyRegistrationResponse }),
  mySessions: endpoint({ method: "GET", path: "/me/sessions", access: ATTENDEE, response: z.object({ items: z.array(EventSession) }) }),
  myNotifications: endpoint({ method: "GET", path: "/me/notifications", access: ATTENDEE, response: z.object({ items: z.array(Notification) }) }),
  /** Addition: per-item results (a foreign id answers like an unknown one). */
  markNotificationsRead: endpoint({ method: "POST", path: "/me/notifications/read", access: ATTENDEE, body: MarkNotificationsRead, response: MarkNotificationsReadResult }),
  /** Addition: operator broadcast to an event (or one tier of it); audited. */
  broadcastNotification: endpoint({
    method: "POST", path: "/events/:id/notifications", access: ["admin", "organiser"], audited: true,
    params: z.object({ id: Id }), body: BroadcastNotification, response: BroadcastNotificationResult, status: 201,
  }),
  myAssignments: endpoint({ method: "GET", path: "/me/assignments", access: STAFF_SELF, response: z.object({ items: z.array(StaffAssignment) }) }),
  dataExport: endpoint({ method: "POST", path: "/me/data-export", access: ATTENDEE, rateLimit: "resend", response: DataRequestAccepted, status: 202 }),
  dataErasure: endpoint({ method: "POST", path: "/me/data-erasure", access: ATTENDEE, rateLimit: "resend", body: z.object({ confirm: z.literal(true) }), response: DataRequestAccepted, status: 202 }),
  /* ---- additions for the attendee portal ---- */
  me: endpoint({ method: "GET", path: "/me", access: ATTENDEE, response: Me }),
  updateMyProfile: endpoint({ method: "PATCH", path: "/me/profile", access: ATTENDEE, rateLimit: "auth", body: UpdateMyProfile, response: Me }),
  /** Every own registration, newest event first, with its event and pass state. */
  myRegistrations: endpoint({ method: "GET", path: "/me/registrations", access: ATTENDEE, response: z.object({ items: z.array(MyRegistrationItem) }) }),
  reportLostBand: endpoint({ method: "POST", path: "/me/credential/report-lost", access: ATTENDEE, audited: true, rateLimit: "resend", body: ReportLostBand, response: ReportLostBandResult }),
} as const;

/* ---- data-subject requests (03 §5): additions, not in 02 §5 (proposed) ---- */

export const DataRequestKind = z.enum(["export", "erasure"]);
export const DataRequestState = z.enum(["requested", "in_progress", "completed", "rejected"]);
export const DataRequestRow = z.object({
  id: Id,
  /** Operators see the attendee id only; never the identity in the queue. */
  attendee_id: Id,
  kind: DataRequestKind,
  state: DataRequestState,
  requested_at: IsoDateTime,
  completed_at: IsoDateTime.nullable(),
  note: z.string().nullable(),
});
export type DataRequestRow = z.infer<typeof DataRequestRow>;
/** The attendee's own export: identity, registrations, credential states. Movement data is never held under their identity. */
export const DataExport = z.object({ request_id: Id, generated_at: IsoDateTime, data: z.record(z.string(), z.unknown()) });

export const dataRequestEndpoints = {
  myDataRequests: endpoint({ method: "GET", path: "/me/data-requests", access: ATTENDEE, response: z.object({ items: z.array(DataRequestRow) }) }),
  myDataExport: endpoint({ method: "GET", path: "/me/data-export/:id", access: ATTENDEE, params: z.object({ id: Id }), response: DataExport }),
  listDataRequests: endpoint({
    method: "GET", path: "/data-requests", access: ["admin", "organiser"],
    query: PageQuery.extend({ state: DataRequestState.optional(), kind: DataRequestKind.optional() }), response: pageOf(DataRequestRow),
  }),
  /** Erasure: scrubs the identity (registrations and aggregates stay) and ends the attendee's sessions. Export: builds it now. */
  processDataRequest: endpoint({ method: "POST", path: "/data-requests/:id/process", access: ["admin"], mfa: true, audited: true, params: z.object({ id: Id }), response: DataRequestRow }),
  rejectDataRequest: endpoint({
    method: "POST", path: "/data-requests/:id/reject", access: ["admin"], mfa: true, audited: true,
    params: z.object({ id: Id }), body: z.object({ note: z.string().min(3).max(500) }), response: DataRequestRow,
  }),
} as const;
