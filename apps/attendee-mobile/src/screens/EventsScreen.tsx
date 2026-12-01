import React, { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, Switch, Text, TextInput, View } from "react-native";
import * as Haptics from "expo-haptics";
import type { EventDetail, EventSummary } from "@synan/contracts/rest";
import { ActionButton, EmptyBlock, LoadingBlock, NoticeBanner, StatusPill, TonalPanel } from "../components/Primitives";
import type { AttendeeApiClient } from "../data/api-client";
import type { SqliteAttendeeCache, StoredAttendeeSession } from "../data/storage";
import { MONO_FONT, type AttendeePalette } from "../theme/tokens";

interface EventsScreenProps {
  palette: AttendeePalette;
  api: AttendeeApiClient;
  cache: SqliteAttendeeCache;
  session: StoredAttendeeSession | null;
  online: boolean;
  onRegistered: (eventId: string) => void;
  onSelectOccupancyEvent: (eventId: string) => void;
}

function formatEventDate(iso: string, timeZone: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone,
    });
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

export function EventsScreen({
  palette,
  api,
  cache,
  session,
  online,
  onRegistered,
  onSelectOccupancyEvent,
}: EventsScreenProps) {
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [fullName, setFullName] = useState(session?.name ?? "");
  const [email, setEmail] = useState(session?.email ?? "");
  const [requestVip, setRequestVip] = useState(false);
  const [zoneConsent, setZoneConsent] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  const load = useCallback(
    async (pull = false) => {
      if (pull) setRefreshing(true);
      else setLoading((prev) => (events === null ? true : prev));
      setError(null);

      const cached = await cache.getEvents();
      if (cached) setEvents(cached);

      if (!online) {
        setLoading(false);
        setRefreshing(false);
        if (!cached) setError("Offline — connect to browse published events.");
        return;
      }

      try {
        const list = await api.listEvents();
        const sorted = [...list].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
        setEvents(sorted);
        await cache.saveEvents(sorted);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load events.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, cache, events, online],
  );

  useEffect(() => {
    void load();
  }, [online]);

  const openEvent = async (summary: EventSummary) => {
    setOpenSlug(summary.slug);
    setNotice(null);
    setDetail(null);
    onSelectOccupancyEvent(summary.id);
    if (!online) return;
    setDetailLoading(true);
    try {
      const full = await api.getEventDetail(summary.slug);
      setDetail(full);
    } catch {
      // Keep summary card usable even if detail fails.
    } finally {
      setDetailLoading(false);
    }
  };

  const handleRegister = async (summary: EventSummary) => {
    if (submitting) return;
    setNotice(null);

    if (session) {
      setSubmitting(true);
      try {
        await api.registerSignedIn({
          eventId: summary.id,
          zonePresenceConsent: zoneConsent,
          requestVip,
        });
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        if (requestVip) {
          setNotice({ tone: "info", text: "VIP request submitted. Your pass will appear as soon as the organiser approves it." });
        } else {
          onRegistered(summary.id);
        }
      } catch (err) {
        setNotice({ tone: "error", text: err instanceof Error ? err.message : "Registration failed." });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!fullName.trim() || !email.trim().includes("@")) {
      setNotice({ tone: "error", text: "Enter your full name and a valid email address." });
      return;
    }

    setSubmitting(true);
    try {
      await api.registerAnonymous({
        email: email.trim(),
        fullName: fullName.trim(),
        eventSlug: summary.slug,
        zonePresenceConsent: zoneConsent,
        requestVip,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setNotice({
        tone: "success",
        text: "Check your email for your one-time sign-in link. Opening it confirms your registration and unlocks your pass.",
      });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Registration failed." });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && events === null) {
    return <LoadingBlock palette={palette} label="Loading events…" />;
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={palette.brand} />}
      contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 36 }}
    >
      <View style={{ gap: 4 }}>
        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
          EVENTS
        </Text>
        <Text style={{ color: palette.foreground, fontSize: 24, fontWeight: "700", letterSpacing: -0.4 }}>
          Upcoming &amp; live.
        </Text>
      </View>

      {!online ? <NoticeBanner palette={palette} tone="warning" text="Offline — showing saved event list." /> : null}
      {error && online ? (
        <NoticeBanner palette={palette} tone="error" text={error} actionLabel="Retry" onAction={() => void load(true)} />
      ) : null}

      {events && events.length === 0 ? (
        <EmptyBlock
          palette={palette}
          title="No published events yet."
          body="Events appear here as soon as the organiser publishes one."
          actionLabel="Refresh"
          onAction={() => void load(true)}
        />
      ) : (
        <View style={{ gap: 14 }}>
          {(events ?? []).map((ev) => {
            const expanded = openSlug === ev.slug;
            const isLive = ev.state === "live";
            return (
              <TonalPanel key={ev.id} palette={palette} padding={18}>
                <Pressable onPress={() => (expanded ? setOpenSlug(null) : void openEvent(ev))} style={{ gap: 8 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <StatusPill
                      glyph={isLive ? "●" : "·"}
                      label={isLive ? "LIVE NOW" : "PUBLISHED"}
                      color={isLive ? palette.success : palette.brand}
                      tint={isLive ? palette.successTint : palette.muted}
                    />
                    <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT }}>
                      {expanded ? "HIDE" : "DETAILS"}
                    </Text>
                  </View>
                  <Text style={{ color: palette.foreground, fontSize: 20, fontWeight: "700", letterSpacing: -0.3 }}>
                    {ev.title}
                  </Text>
                  <Text style={{ color: palette.mutedForeground, fontSize: 14, fontFamily: MONO_FONT }}>
                    {formatEventDate(ev.starts_at, ev.timezone)}
                  </Text>
                  <Text style={{ color: palette.mutedForeground, fontSize: 14 }}>
                    {ev.venue.name}
                    {ev.venue.city ? ` · ${ev.venue.city}` : ""}
                  </Text>
                </Pressable>

                {expanded ? (
                  <View style={{ gap: 14, paddingTop: 8 }}>
                    {detailLoading ? <LoadingBlock palette={palette} label="Loading schedule…" /> : null}
                    {detail?.description ? (
                      <Text style={{ color: palette.foreground, fontSize: 15, lineHeight: 22 }}>{detail.description}</Text>
                    ) : null}
                    {detail && detail.sessions.length > 0 ? (
                      <View style={{ gap: 8 }}>
                        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
                          PROGRAMME ({detail.sessions.length})
                        </Text>
                        {detail.sessions.slice(0, 6).map((s) => (
                          <View key={s.id} style={{ backgroundColor: palette.background, padding: 12, gap: 4 }}>
                            <Text style={{ color: palette.foreground, fontSize: 15, fontWeight: "600" }}>{s.title}</Text>
                            <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT }}>
                              {formatEventDate(s.starts_at, ev.timezone)}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}

                    {notice ? <NoticeBanner palette={palette} tone={notice.tone} text={notice.text} /> : null}

                    {!session ? (
                      <View style={{ gap: 10 }}>
                        <TextInput
                          value={fullName}
                          onChangeText={setFullName}
                          placeholder="Full name"
                          placeholderTextColor={palette.mutedForeground}
                          autoComplete="name"
                          style={{
                            minHeight: 44,
                            paddingHorizontal: 12,
                            backgroundColor: palette.background,
                            color: palette.foreground,
                            borderBottomWidth: 2,
                            borderBottomColor: palette.fieldRule,
                            fontSize: 16,
                          }}
                        />
                        <TextInput
                          value={email}
                          onChangeText={setEmail}
                          placeholder="Email address"
                          placeholderTextColor={palette.mutedForeground}
                          keyboardType="email-address"
                          autoCapitalize="none"
                          autoCorrect={false}
                          autoComplete="email"
                          style={{
                            minHeight: 44,
                            paddingHorizontal: 12,
                            backgroundColor: palette.background,
                            color: palette.foreground,
                            borderBottomWidth: 2,
                            borderBottomColor: palette.fieldRule,
                            fontSize: 16,
                          }}
                        />
                      </View>
                    ) : null}

                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                      <Text style={{ color: palette.foreground, fontSize: 14, flex: 1 }}>Request VIP tier (requires organiser approval)</Text>
                      <Switch value={requestVip} onValueChange={setRequestVip} />
                    </View>

                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                      <Text style={{ color: palette.mutedForeground, fontSize: 13, flex: 1 }}>
                        Count my anonymised check-ins in room occupancy totals
                      </Text>
                      <Switch value={zoneConsent} onValueChange={setZoneConsent} />
                    </View>

                    <ActionButton
                      palette={palette}
                      label={requestVip ? "Request VIP registration" : "Register for this event"}
                      loading={submitting}
                      disabled={!online}
                      onPress={() => void handleRegister(ev)}
                    />
                  </View>
                ) : null}
              </TonalPanel>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}
