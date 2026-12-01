import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import type { PublicOccupancy } from "@synan/contracts/rest";
import { EmptyBlock, LoadingBlock, NoticeBanner, StatusPill, TonalPanel } from "../components/Primitives";
import type { AttendeeApiClient } from "../data/api-client";
import type { SqliteAttendeeCache } from "../data/storage";
import { MONO_FONT, type AttendeePalette } from "../theme/tokens";

interface RoomsScreenProps {
  palette: AttendeePalette;
  api: AttendeeApiClient;
  cache: SqliteAttendeeCache;
  eventId: string | null;
  eventSlug?: string | null;
  online: boolean;
  onBrowseEvents: () => void;
}

export function RoomsScreen({ palette, api, cache, eventId, eventSlug, online, onBrowseEvents }: RoomsScreenProps) {
  const [occupancy, setOccupancy] = useState<PublicOccupancy | null>(null);
  const [roomNames, setRoomNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (pull = false) => {
      if (!eventId) {
        setOccupancy(null);
        setLoading(false);
        return;
      }
      if (pull) setRefreshing(true);
      else setLoading((prev) => (occupancy === null ? true : prev));
      setError(null);

      const cached = await cache.getOccupancy(eventId);
      if (cached) setOccupancy(cached);

      if (!online) {
        setLoading(false);
        setRefreshing(false);
        if (!cached) setError("Offline — connect to check live room capacity.");
        return;
      }

      try {
        const [fresh, detail] = await Promise.all([
          api.getOccupancy(eventId),
          eventSlug ? api.getEventDetail(eventSlug).catch(() => null) : Promise.resolve(null),
        ]);
        setOccupancy(fresh);
        await cache.saveOccupancy(eventId, fresh);
        if (detail) {
          setRoomNames(Object.fromEntries(detail.rooms.map((r) => [r.room_id, r.name])));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load room occupancy.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, cache, eventId, eventSlug, occupancy, online],
  );

  useEffect(() => {
    void load();
  }, [eventId, eventSlug, online]);

  // Poll every 20s while live and online.
  useEffect(() => {
    if (!eventId || !online) return;
    const id = setInterval(() => void load(false), 20_000);
    return () => clearInterval(id);
  }, [eventId, online, load]);

  if (!eventId) {
    return (
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 20 }}>
        <EmptyBlock
          palette={palette}
          title="No active event selected."
          body="Open a pass or pick a published event to see real-time room occupancy and crowd levels."
          actionLabel="Browse events"
          onAction={onBrowseEvents}
        />
      </ScrollView>
    );
  }

  if (loading && !occupancy) {
    return <LoadingBlock palette={palette} label="Loading room availability…" />;
  }

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={palette.brand} />}
      contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 36 }}
    >
      <View style={{ gap: 4 }}>
        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
          {occupancy?.live ? "LIVE ROOM AVAILABILITY" : "EVENT NOT LIVE YET"}
        </Text>
        <Text style={{ color: palette.foreground, fontSize: 24, fontWeight: "700", letterSpacing: -0.4 }}>
          Rooms right now.
        </Text>
      </View>

      {!online ? <NoticeBanner palette={palette} tone="warning" text="Offline — showing the last saved room counts." /> : null}
      {error && online ? (
        <NoticeBanner palette={palette} tone="error" text={error} actionLabel="Retry" onAction={() => void load(true)} />
      ) : null}

      {occupancy ? (
        <>
          <TonalPanel palette={palette} padding={16}>
            <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
              ON SITE NOW
            </Text>
            <Text style={{ color: palette.foreground, fontSize: 32, fontWeight: "700", fontFamily: MONO_FONT, fontVariant: ["tabular-nums"] }}>
              {occupancy.totals.on_site !== null ? String(occupancy.totals.on_site) : "—"}
            </Text>
            <Text style={{ color: palette.mutedForeground, fontSize: 13 }}>
              {occupancy.live ? "Counts update automatically while the event is live." : "Live counts appear once doors open."}
            </Text>
          </TonalPanel>

          {occupancy.rooms.length === 0 ? (
            <EmptyBlock palette={palette} title="No rooms listed." body="Room capacities will appear here once configured by the organiser." />
          ) : (
            <View style={{ gap: 12 }}>
              {occupancy.rooms.map((room, idx) => {
                const count = room.occupancy;
                const ratio = count !== null && room.capacity > 0 ? Math.min(1, count / room.capacity) : 0;
                const isFull = room.level === "block" || ratio >= 0.95;
                const isWarn = !isFull && (room.level === "warn" || ratio >= 0.75);
                const barColor = isFull ? palette.destructive : isWarn ? palette.warning : palette.success;
                const badgeTint = isFull ? palette.destructiveTint : isWarn ? palette.warningTint : palette.successTint;
                const badgeLabel = isFull ? "FULL" : isWarn ? "FILLING" : "OPEN";
                const badgeGlyph = isFull ? "✕" : isWarn ? "!" : "✓";
                const label = roomNames[room.room_id] ?? `Room ${idx + 1}`;

                return (
                  <TonalPanel key={room.room_id} palette={palette} padding={16}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <Text style={{ color: palette.foreground, fontSize: 17, fontWeight: "600", flex: 1 }}>
                        {label}
                      </Text>
                      <StatusPill glyph={badgeGlyph} label={badgeLabel} color={barColor} tint={badgeTint} />
                    </View>
                    <View style={{ height: 4, backgroundColor: palette.muted, overflow: "hidden" }}>
                      <View style={{ height: 4, width: `${Math.round(ratio * 100)}%`, backgroundColor: barColor }} />
                    </View>
                    <Text style={{ color: palette.mutedForeground, fontSize: 13, fontFamily: MONO_FONT, fontVariant: ["tabular-nums"] }}>
                      {count !== null ? `${count} / ${room.capacity}` : `Quiet · capacity ${room.capacity}`}
                    </Text>
                  </TonalPanel>
                );
              })}
            </View>
          )}
        </>
      ) : null}
    </ScrollView>
  );
}
