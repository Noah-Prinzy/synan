import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, Text, useWindowDimensions, View } from "react-native";
import * as Brightness from "expo-brightness";
import * as Haptics from "expo-haptics";
import { useKeepAwake } from "expo-keep-awake";
import type { MyCredential, MyRegistrationItem } from "@synan/contracts/rest";
import { ActionButton, EmptyBlock, LoadingBlock, NoticeBanner, StatusPill, TonalPanel } from "../components/Primitives";
import { QrPassCode } from "../components/QrPassCode";
import { AttendeeApiError, type AttendeeApiClient } from "../data/api-client";
import {
  bandHintFromCredential,
  checkedInLabel,
  deskCodeSnapshot,
  hasLostBand,
  passDisplayState,
  selectActiveCode,
  shouldUpgradeForEventDay,
} from "../data/pass-clock";
import type { CachedCodeBatch, SqliteAttendeeCache, StoredAttendeeSession } from "../data/storage";
import { MONO_FONT, passStateStyle, TIER_LABEL, type AttendeePalette } from "../theme/tokens";

interface PassScreenProps {
  palette: AttendeePalette;
  api: AttendeeApiClient;
  cache: SqliteAttendeeCache;
  session: StoredAttendeeSession | null;
  online: boolean;
  onRequireSignIn: () => void;
  onBrowseEvents: () => void;
  onOpenPairBand: (credential: MyCredential) => void;
  onActiveEventChange: (eventId: string | null) => void;
  credentialOverride?: MyCredential | null;
}

export function PassScreen({
  palette,
  api,
  cache,
  session,
  online,
  onRequireSignIn,
  onBrowseEvents,
  onOpenPairBand,
  onActiveEventChange,
  credentialOverride,
}: PassScreenProps) {
  useKeepAwake();
  const { width } = useWindowDimensions();
  const qrSize = Math.min(260, Math.max(196, Math.floor(width - 84)));

  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [credential, setCredential] = useState<MyCredential | null>(null);
  const [registrations, setRegistrations] = useState<MyRegistrationItem[]>([]);
  const [codeEntry, setCodeEntry] = useState<CachedCodeBatch | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "info" | "success" | "warning" | "error"; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState<"resend" | "lost" | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [brightnessBoosted, setBrightnessBoosted] = useState(false);
  const upgradeTriedForRef = useRef<string | null>(null);

  // Sync updated credential immediately after pairing a wristband.
  useEffect(() => {
    if (credentialOverride) {
      setCredential(credentialOverride);
      onActiveEventChange(credentialOverride.event_id);
      void cache.savePass(credentialOverride);
    }
  }, [credentialOverride, cache, onActiveEventChange]);

  // 1-second rotation clock for the 30s gate QR codes.
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadPass = useCallback(
    async (opts?: { eventId?: string | null; pullRefresh?: boolean }) => {
      if (!session) {
        setCredential(null);
        setCodeEntry(null);
        setLoading(false);
        onActiveEventChange(null);
        return;
      }
      const wantedId = opts?.eventId !== undefined ? opts.eventId : selectedEventId;
      if (opts?.pullRefresh) setRefreshing(true);
      else setLoading((prev) => (credential === null ? true : prev));
      setError(null);

      // 1. Hydrate from SQLite immediately so offline opening shows the cached pass & codes at once.
      const [cachedPass, cachedRegs] = await Promise.all([
        cache.getPass(wantedId),
        cache.getRegistrations(),
      ]);
      if (cachedPass) {
        setCredential(cachedPass);
        onActiveEventChange(cachedPass.event_id);
        const cachedBatch = await cache.getCodeBatch(cachedPass.event_id);
        if (cachedBatch) setCodeEntry(cachedBatch);
      }
      if (cachedRegs) setRegistrations(cachedRegs);

      // 2. Refresh from API when online.
      if (!online) {
        setLoading(false);
        setRefreshing(false);
        if (!cachedPass) setError("You are offline and no pass is saved on this device yet.");
        return;
      }

      try {
        const [freshPass, freshRegs] = await Promise.all([
          api.getCredential(wantedId ?? undefined).catch((err) => {
            if (err instanceof AttendeeApiError && (err.code === "NO_CREDENTIAL" || err.status === 404)) return null;
            throw err;
          }),
          api.getRegistrations().catch(() => cachedRegs ?? []),
        ]);

        setRegistrations(freshRegs);
        await cache.saveRegistrations(freshRegs);

        if (!freshPass) {
          setCredential(null);
          setCodeEntry(null);
          onActiveEventChange(null);
          setLoading(false);
          setRefreshing(false);
          return;
        }

        setCredential(freshPass);
        onActiveEventChange(freshPass.event_id);
        await cache.savePass(freshPass);

        if (freshPass.state === "active" || freshPass.state === "issued") {
          const existingBatch = await cache.getCodeBatch(freshPass.event_id);
          const fetchNow = Date.now();
          const snap = selectActiveCode(existingBatch?.batch ?? null, fetchNow, existingBatch?.serverOffsetMs ?? 0);
          const needsUpgrade = shouldUpgradeForEventDay(
            existingBatch?.batch ?? null,
            fetchNow,
            existingBatch?.serverOffsetMs ?? 0,
            freshPass.event,
          );
          if (!existingBatch || snap.shouldPrefetch || needsUpgrade || opts?.pullRefresh) {
            if (needsUpgrade && existingBatch) {
              upgradeTriedForRef.current = `${freshPass.event_id}:${existingBatch.batch.server_time}`;
            }
            try {
              const batch = await api.getCodeBatch(freshPass.event_id);
              const entry: CachedCodeBatch = {
                eventId: freshPass.event_id,
                batch,
                serverOffsetMs: Date.parse(batch.server_time) - Date.now(),
                cachedAt: Date.now(),
              };
              setCodeEntry(entry);
              await cache.saveCodeBatch(entry);
            } catch {
              if (existingBatch) setCodeEntry(existingBatch);
            }
          } else {
            setCodeEntry(existingBatch);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not refresh your pass.";
        setError(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, cache, credential, online, onActiveEventChange, selectedEventId, session],
  );

  useEffect(() => {
    void loadPass();
    // Refresh when session, selected event, or connectivity changes.
  }, [session?.sub, selectedEventId, online]);

  const activeSnap = selectActiveCode(codeEntry?.batch ?? null, nowMs, codeEntry?.serverOffsetMs ?? 0);
  const deskSnap = deskCodeSnapshot(codeEntry?.batch ?? null, nowMs, codeEntry?.serverOffsetMs ?? 0);
  const needsEventDayUpgrade = shouldUpgradeForEventDay(
    codeEntry?.batch ?? null,
    nowMs,
    codeEntry?.serverOffsetMs ?? 0,
    credential?.event,
  );

  // Background prefetch when less than 5 minutes of pre-signed rotating codes remain, or once
  // when entering the event-day window (starts_at - 3h) with a pre-event batch.
  useEffect(() => {
    if (!online) {
      upgradeTriedForRef.current = null;
      return;
    }
    if (loading || !credential || (credential.state !== "active" && credential.state !== "issued")) return;
    const upgradeKey = codeEntry ? `${credential.event_id}:${codeEntry.batch.server_time}` : null;
    const shouldUpgrade = needsEventDayUpgrade && upgradeKey !== null && upgradeTriedForRef.current !== upgradeKey;
    if (!activeSnap.shouldPrefetch && !shouldUpgrade) return;
    if (shouldUpgrade) upgradeTriedForRef.current = upgradeKey;
    let cancelled = false;
    void api
      .getCodeBatch(credential.event_id)
      .then(async (batch) => {
        if (cancelled) return;
        const entry: CachedCodeBatch = {
          eventId: credential.event_id,
          batch,
          serverOffsetMs: Date.parse(batch.server_time) - Date.now(),
          cachedAt: Date.now(),
        };
        setCodeEntry(entry);
        await cache.saveCodeBatch(entry);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeSnap.shouldPrefetch, api, cache, codeEntry, credential, loading, needsEventDayUpgrade, online]);

  // Automatic screen brightness boost while showing an active QR code, restored on unmount.
  const isUsableCredential = credential?.state === "active" || credential?.state === "issued";
  const showingQr = isUsableCredential && activeSnap.code !== null;
  useEffect(() => {
    if (!showingQr) return;
    let previous: number | null = null;
    let mounted = true;
    void (async () => {
      try {
        previous = await Brightness.getBrightnessAsync();
        if (mounted) {
          await Brightness.setBrightnessAsync(1);
          setBrightnessBoosted(true);
        }
      } catch {
        // Brightness control unavailable on simulator or restricted devices.
      }
    })();
    return () => {
      mounted = false;
      setBrightnessBoosted(false);
      if (previous !== null) {
        void Brightness.setBrightnessAsync(previous).catch(() => undefined);
      }
    };
  }, [showingQr]);

  const handleResendEmail = async () => {
    if (!credential || busyAction) return;
    setBusyAction("resend");
    setNotice(null);
    try {
      await api.resendPassEmail(credential.event_id);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setNotice({ tone: "success", text: "A single-use backup QR pass has been queued for your email address." });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not send a backup pass email." });
    } finally {
      setBusyAction(null);
    }
  };

  const confirmReportLost = () => {
    if (!credential || busyAction) return;
    Alert.alert(
      "Report wristband lost?",
      "Your current wristband will stop opening doors immediately. Collect a replacement at the nearest registration desk.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Report lost",
          style: "destructive",
          onPress: () => {
            void (async () => {
              setBusyAction("lost");
              setNotice(null);
              try {
                const res = await api.reportLostBand(credential.event_id);
                setCredential(res.credential);
                await cache.savePass(res.credential);
                await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
                setNotice({
                  tone: "warning",
                  text: res.marked_lost
                    ? "Wristband marked lost. It will no longer open gates; visit the registration desk for a replacement."
                    : "No active wristband was bound to this pass.",
                });
              } catch (err) {
                setNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not report lost band." });
              } finally {
                setBusyAction(null);
              }
            })();
          },
        },
      ],
    );
  };

  if (!session) {
    return (
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: 20, gap: 16 }}
      >
        <EmptyBlock
          palette={palette}
          title="Your event pass lives here."
          body="Sign in with your registration email to hold rotating offline QR codes, pair your NFC wristband, and check live room availability."
          actionLabel="Sign in with email"
          onAction={onRequireSignIn}
        />
      </ScrollView>
    );
  }

  if (loading && !credential) {
    return <LoadingBlock palette={palette} label="Loading your pass…" />;
  }

  if (!credential) {
    return (
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadPass({ pullRefresh: true })} tintColor={palette.brand} />}
        contentContainerStyle={{ padding: 20, gap: 16 }}
      >
        {error ? <NoticeBanner palette={palette} tone="error" text={error} actionLabel="Try again" onAction={() => void loadPass({ pullRefresh: true })} /> : null}
        <EmptyBlock
          palette={palette}
          title="No active pass yet."
          body="Register for an upcoming event to receive your rotating gate pass and wristband pairing code."
          actionLabel="Browse events"
          onAction={onBrowseEvents}
        />
      </ScrollView>
    );
  }

  const displayState = passDisplayState(credential);
  const badge = passStateStyle(palette, displayState);
  const bandHint = bandHintFromCredential(credential);
  const lost = hasLostBand(credential);
  const passChoices = registrations.filter((r) => r.state !== "cancelled" && r.credential_state !== null);
  const holderName = session.name || session.email.split("@")[0] || session.email;
  const remainingSec = Math.ceil(activeSnap.remainingMs / 1000);
  const thisRegistration = registrations.find((r) => r.event.id === credential.event_id);
  const checkedIn = thisRegistration ? checkedInLabel(thisRegistration.checked_in_at, thisRegistration.event.timezone, nowMs) : null;

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadPass({ pullRefresh: true })} tintColor={palette.brand} />}
      contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 36 }}
    >
      {!online ? (
        <NoticeBanner
          palette={palette}
          tone="warning"
          text={`Offline mode — showing saved pass${activeSnap.codesRemaining > 0 ? ` (${activeSnap.codesRemaining} rotating codes buffered)` : ""}.`}
        />
      ) : null}

      {error && online ? (
        <NoticeBanner palette={palette} tone="warning" text={`Could not refresh (${error}). Showing saved pass.`} actionLabel="Retry" onAction={() => void loadPass({ pullRefresh: true })} />
      ) : null}

      {notice ? <NoticeBanner palette={palette} tone={notice.tone} text={notice.text} /> : null}

      {passChoices.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {passChoices.map((choice) => {
            const active = choice.event.id === credential.event_id;
            return (
              <Pressable
                key={choice.event.id}
                onPress={() => setSelectedEventId(choice.event.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  backgroundColor: active ? palette.action : palette.surface,
                }}
              >
                <Text style={{ color: active ? palette.actionForeground : palette.foreground, fontSize: 13, fontWeight: "600" }}>
                  {choice.event.title}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      <TonalPanel palette={palette} padding={20}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <StatusPill glyph={badge.glyph} label={displayState} color={badge.color} tint={badge.tint} />
          <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
            {TIER_LABEL[credential.tier].toUpperCase()}
          </Text>
        </View>

        <View style={{ gap: 4 }}>
          <Text selectable style={{ color: palette.foreground, fontSize: 24, fontWeight: "700", letterSpacing: -0.4 }}>
            {credential.event?.title ?? "Your Event Pass"}
          </Text>
          <Text style={{ color: palette.mutedForeground, fontSize: 15 }}>
            {holderName}
            {credential.event?.venue_name ? ` · ${credential.event.venue_name}` : ""}
          </Text>
          {checkedIn ? (
            <Text accessibilityRole="text" style={{ color: palette.foreground, fontSize: 15 }}>
              {checkedIn}
            </Text>
          ) : null}
        </View>

        {isUsableCredential ? (
          activeSnap.code ? (
            <View style={{ alignItems: "center", gap: 12, paddingTop: 8 }}>
              <QrPassCode value={activeSnap.code.code} size={qrSize} />
              <View style={{ width: qrSize, gap: 6 }}>
                <View style={{ height: 3, backgroundColor: palette.muted, overflow: "hidden" }}>
                  <View
                    style={{
                      height: 3,
                      width: `${Math.round(activeSnap.progress * 100)}%`,
                      backgroundColor: palette.brand,
                    }}
                  />
                </View>
                <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                  <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, fontVariant: ["tabular-nums"] }}>
                    ROTATES IN {remainingSec}s
                  </Text>
                  <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT }}>
                    {brightnessBoosted ? "MAX BRIGHTNESS" : "OFFLINE READY"}
                  </Text>
                </View>
              </View>
            </View>
          ) : (
            <NoticeBanner
              palette={palette}
              tone="warning"
              text="Your offline code buffer has expired. Connect briefly to download fresh signed gate codes."
              actionLabel="Refresh codes"
              onAction={() => void loadPass({ pullRefresh: true })}
            />
          )
        ) : (
          <NoticeBanner
            palette={palette}
            tone={displayState === "UNDER REVIEW" ? "warning" : "error"}
            text={
              displayState === "UNDER REVIEW"
                ? "This pass is currently under review by event staff. Visit the nearest registration desk for help."
                : "This pass is no longer active at gates. Visit the nearest registration desk if this is unexpected."
            }
          />
        )}
      </TonalPanel>

      {isUsableCredential ? (
        // D-42: the desk code, read out at the wristband desk. Derived on the phone, so it shows offline.
        <TonalPanel palette={palette} padding={18}>
          <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>DESK CODE</Text>
          {deskSnap ? (
            <View style={{ gap: 8 }}>
              <Text
                accessibilityLabel={`Desk code ${deskSnap.code.split("").join(" ")}`}
                style={{ color: palette.foreground, fontSize: 48, fontFamily: MONO_FONT, letterSpacing: 8, fontVariant: ["tabular-nums"] }}
              >
                {deskSnap.code}
              </Text>
              <View style={{ height: 3, backgroundColor: palette.muted, overflow: "hidden" }}>
                <View style={{ height: 3, width: `${Math.round(deskSnap.progress * 100)}%`, backgroundColor: palette.foreground }} />
              </View>
              <Text style={{ color: palette.mutedForeground, fontSize: 13 }}>
                Changes every 30 seconds ({deskSnap.secondsLeft}s). If the wristband desk asks, read this code to the clerk.
              </Text>
            </View>
          ) : (
            <Text style={{ color: palette.mutedForeground, fontSize: 15, lineHeight: 22 }}>
              Your desk code appears once this phone has opened the pass with a connection. Without it, the desk checks your photo ID.
            </Text>
          )}
          {!bandHint ? (
            <Text style={{ color: palette.foreground, fontSize: 14, lineHeight: 20 }}>
              <Text style={{ color: palette.warning, fontWeight: "700" }}>Bring photo ID: </Text>
              the wristband desk may ask for an ID with your name and photo.
            </Text>
          ) : null}
        </TonalPanel>
      ) : null}

      <TonalPanel palette={palette} padding={18}>
        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
          NFC WRISTBAND
        </Text>
        {bandHint ? (
          <View style={{ gap: 12 }}>
            <Text style={{ color: palette.foreground, fontSize: 16 }}>
              Wristband paired: <Text style={{ fontFamily: MONO_FONT, fontWeight: "700" }}>{bandHint}</Text>
            </Text>
            <ActionButton
              palette={palette}
              label="Report wristband lost"
              variant="destructive"
              loading={busyAction === "lost"}
              disabled={!online}
              onPress={confirmReportLost}
            />
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            <Text style={{ color: palette.foreground, fontSize: 15, lineHeight: 22 }}>
              {lost
                ? "Your previous wristband was marked lost. Collect a replacement at the registration desk, then tap it here to pair."
                : "No wristband paired yet. Tap your NFC wristband against your phone or enter the 6-character bind code."}
            </Text>
            {isUsableCredential ? (
              <ActionButton
                palette={palette}
                label="Pair NFC wristband"
                disabled={!online}
                onPress={() => onOpenPairBand(credential)}
              />
            ) : null}
          </View>
        )}
      </TonalPanel>

      {isUsableCredential ? (
        <ActionButton
          palette={palette}
          label="Email me a backup QR copy"
          variant="secondary"
          loading={busyAction === "resend"}
          disabled={!online}
          onPress={() => void handleResendEmail()}
        />
      ) : null}
    </ScrollView>
  );
}
