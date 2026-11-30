/**
 * Registration and entitlement — docs/02-architecture.md §4.2 (P-04, D-02).
 */
import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { accessEffect, accessSubjectKind, attendeeTier, invitationState, registrationState } from "./enums";
import { attendees } from "./vault";
import { event_rooms, events } from "./venue";

const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** Private Invitation links: single-use, bound to a hash of the recipient email (03 §2). */
export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    event_id: uuid("event_id")
      .notNull()
      .references(() => events.id),
    /** Email blind index: HMAC-SHA-256 of the normalised address under the blind-index key, 64 hex. */
    email_hash: text("email_hash").notNull(),
    /** base64url SHA-256 (43 chars) of the high-entropy invite token. The token itself is never stored. */
    token_hash: text("token_hash").notNull(),
    state: invitationState("state").notNull().default("sent"),
    expires_at: tstz("expires_at").notNull(),
    redeemed_at: tstz("redeemed_at"),
    created_at: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("invitations_token_hash_uq").on(t.token_hash),
    // Listing per event and the expiry job.
    index("invitations_event_state_idx").on(t.event_id, t.state),
    index("invitations_expiry_idx").on(t.expires_at).where(sql`${t.state} = 'sent'`),
    // At most one outstanding invitation per recipient per event.
    uniqueIndex("invitations_open_per_recipient_uq")
      .on(t.event_id, t.email_hash)
      .where(sql`${t.state} = 'sent'`),
    check(
      "invitations_redeemed_consistent",
      sql`(${t.state} = 'redeemed') = (${t.redeemed_at} IS NOT NULL)`,
    ),
  ],
);

export const registrations = pgTable(
  "registrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    event_id: uuid("event_id")
      .notNull()
      .references(() => events.id),
    /** pii_vault.attendees. ON DELETE RESTRICT: erasure scrubs the attendee row instead. */
    attendee_id: uuid("attendee_id")
      .notNull()
      .references(() => attendees.id),
    tier: attendeeTier("tier").notNull(),
    /** No default: the path decides (VIP → pending_approval; Ordinary/Public/RSVP → confirmed). */
    state: registrationState("state").notNull(),
    /** Separate, unticked-by-default consent (03 §5). Null = not given. */
    zone_presence_consent_at: tstz("zone_presence_consent_at"),
    /** The Private Invitation this registration redeemed, if any. */
    invitation_id: uuid("invitation_id").references(() => invitations.id),
    /** First admission at this event. Survives the purge, so attendance is reportable afterwards. */
    checked_in_at: tstz("checked_in_at"),
    /**
     * Per-registration answers to this event's custom questions (roadmap fault 1), AES-256-GCM
     * encrypted envelope bound to (registrations, answers_enc, id). Null when none were submitted
     * or after attendee erasure.
     */
    answers_enc: text("answers_enc"),
    created_at: tstz("created_at").notNull().defaultNow(),
    updated_at: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("registrations_event_attendee_uq").on(t.event_id, t.attendee_id),
    index("registrations_event_tier_idx").on(t.event_id, t.tier),
    index("registrations_attendee_idx").on(t.attendee_id),
    // report_arrivals and check-in counts.
    index("registrations_checked_in_idx").on(t.event_id, t.checked_in_at).where(sql`${t.checked_in_at} IS NOT NULL`),
    uniqueIndex("registrations_invitation_uq")
      .on(t.invitation_id)
      .where(sql`${t.invitation_id} IS NOT NULL`),
    check(
      "registrations_answers_encrypted",
      sql`${t.answers_enc} IS NULL OR ${t.answers_enc} ~ '^ev1\\.[A-Za-z0-9_-]{1,32}\\.[A-Za-z0-9_-]{16}\\.[A-Za-z0-9_-]{22,}$'`,
    ),
  ],
);

/**
 * One snapshot of an event's whole access-rule set per published version, so any two versions can
 * be diffed. Written by access_rules_replace(); version 0 is the set before the first replace.
 */
export const access_rule_versions = pgTable(
  "access_rule_versions",
  {
    event_id: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    /** [{subject_kind, subject, room_id, window_start, window_end, effect}], sorted. */
    rules_jsonb: jsonb("rules_jsonb").notNull(),
    published_by: uuid("published_by"),
    published_at: tstz("published_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: "access_rule_versions_pk", columns: [t.event_id, t.version] })],
);

/**
 * The tier × room matrix — source of truth for entitlement (02 §4.2). `subject` is a tier value when
 * subject_kind = 'tier' and a role value when subject_kind = 'role' (CHECK enforced).
 */
export const access_rules = pgTable(
  "access_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    event_id: uuid("event_id").notNull(),
    subject_kind: accessSubjectKind("subject_kind").notNull(),
    subject: text("subject").notNull(),
    room_id: uuid("room_id").notNull(),
    window_start: tstz("window_start"),
    window_end: tstz("window_end"),
    effect: accessEffect("effect").notNull(),
  },
  (t) => [
    // The room must be one of the event's rooms.
    foreignKey({
      name: "access_rules_event_room_fk",
      columns: [t.event_id, t.room_id],
      foreignColumns: [event_rooms.event_id, event_rooms.room_id],
    }).onDelete("cascade"),
    index("access_rules_lookup_idx").on(t.event_id, t.room_id, t.subject_kind, t.subject),
    check(
      "access_rules_subject_valid",
      sql`(${t.subject_kind} = 'tier' AND ${t.subject} IN ('VIP','ORDINARY','PRIVATE_INVITE','PUBLIC'))
       OR (${t.subject_kind} = 'role' AND ${t.subject} IN ('admin','organiser','security_staff','speaker','crew','supervisor','desk_clerk'))`,
    ),
    check(
      "access_rules_window_order",
      sql`${t.window_start} IS NULL OR ${t.window_end} IS NULL OR ${t.window_end} > ${t.window_start}`,
    ),
  ],
);
