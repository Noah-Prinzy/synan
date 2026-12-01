import React, { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import * as Haptics from "expo-haptics";
import type { Me, MyRegistrationItem } from "@synan/contracts/rest";
import { ActionButton, EmptyBlock, NoticeBanner, TonalPanel } from "../components/Primitives";
import type { AttendeeApiClient } from "../data/api-client";
import type { SqliteAttendeeCache, StoredAttendeeSession } from "../data/storage";
import { MONO_FONT, TIER_LABEL, type AttendeePalette, type ThemeMode } from "../theme/tokens";

interface AccountScreenProps {
  palette: AttendeePalette;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  api: AttendeeApiClient;
  cache: SqliteAttendeeCache;
  apiOrigin: string;
  session: StoredAttendeeSession | null;
  online: boolean;
  onRequireSignIn: () => void;
  onSignedOut: () => void;
}

export function AccountScreen({
  palette,
  themeMode,
  onChangeThemeMode,
  api,
  cache,
  apiOrigin,
  session,
  online,
  onRequireSignIn,
  onSignedOut,
}: AccountScreenProps) {
  const [profile, setProfile] = useState<Me | null>(null);
  const [registrations, setRegistrations] = useState<MyRegistrationItem[]>([]);
  const [nameDraft, setNameDraft] = useState(session?.name ?? "");
  const [phoneDraft, setPhoneDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    const [cachedMe, cachedRegs] = await Promise.all([cache.getProfile(), cache.getRegistrations()]);
    if (cachedMe) {
      setProfile(cachedMe);
      setNameDraft(cachedMe.full_name ?? session.name ?? "");
    }
    if (cachedRegs) setRegistrations(cachedRegs);
    if (!online) return;
    try {
      const [me, regs] = await Promise.all([api.getMe(), api.getRegistrations()]);
      setProfile(me);
      setNameDraft(me.full_name ?? "");
      setRegistrations(regs);
      await Promise.all([cache.saveProfile(me), cache.saveRegistrations(regs)]);
    } catch {
      // Retain cached profile silently.
    }
  }, [api, cache, online, session]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveProfile = async () => {
    if (saving || !online) return;
    const trimmedName = nameDraft.trim();
    const trimmedPhone = phoneDraft.trim();
    if (!trimmedName && !trimmedPhone) return;
    setSaving(true);
    setNotice(null);
    try {
      const updated = await api.updateProfile({
        ...(trimmedName ? { full_name: trimmedName } : {}),
        ...(trimmedPhone ? { phone: trimmedPhone } : {}),
      });
      setProfile(updated);
      setPhoneDraft("");
      await cache.saveProfile(updated);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setNotice({ tone: "success", text: "Profile updated." });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not update profile." });
    } finally {
      setSaving(false);
    }
  };

  const handleRequestExport = async () => {
    if (exporting || !online) return;
    setExporting(true);
    setNotice(null);
    try {
      await api.requestDataExport();
      setNotice({ tone: "info", text: "Data export requested. You will be notified when it is ready." });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Could not request data export." });
    } finally {
      setExporting(false);
    }
  };

  const handleSignOut = async () => {
    await api.logout();
    await cache.clearPersonCache();
    onSignedOut();
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 36 }}
    >
      <View style={{ gap: 4 }}>
        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
          ACCOUNT &amp; PREFERENCES
        </Text>
        <Text style={{ color: palette.foreground, fontSize: 24, fontWeight: "700", letterSpacing: -0.4 }}>
          {session ? profile?.full_name || session.name || session.email : "Not signed in"}
        </Text>
      </View>

      {notice ? <NoticeBanner palette={palette} tone={notice.tone} text={notice.text} /> : null}

      {session ? (
        <>
          <TonalPanel palette={palette} padding={18}>
            <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
              IDENTITY
            </Text>
            <Text selectable style={{ color: palette.mutedForeground, fontSize: 14, fontFamily: MONO_FONT }}>
              {profile?.email_masked ?? session.email}
              {profile?.phone_masked ? ` · ${profile.phone_masked}` : ""}
            </Text>
            <TextInput
              value={nameDraft}
              onChangeText={setNameDraft}
              placeholder="Display name on pass"
              placeholderTextColor={palette.mutedForeground}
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
              value={phoneDraft}
              onChangeText={setPhoneDraft}
              placeholder="Update phone (optional, e.g. +256...)"
              placeholderTextColor={palette.mutedForeground}
              keyboardType="phone-pad"
              style={{
                minHeight: 44,
                paddingHorizontal: 12,
                backgroundColor: palette.background,
                color: palette.foreground,
                borderBottomWidth: 2,
                borderBottomColor: palette.fieldRule,
                fontSize: 15,
              }}
            />
            <ActionButton
              palette={palette}
              label="Save profile"
              variant="secondary"
              loading={saving}
              disabled={!online}
              onPress={() => void handleSaveProfile()}
            />
          </TonalPanel>

          <TonalPanel palette={palette} padding={18}>
            <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
              YOUR REGISTRATIONS ({registrations.length})
            </Text>
            {registrations.length === 0 ? (
              <Text style={{ color: palette.mutedForeground, fontSize: 14 }}>No registrations on file yet.</Text>
            ) : (
              registrations.map((reg) => (
                <View key={reg.registration_id} style={{ backgroundColor: palette.background, padding: 12, gap: 4 }}>
                  <Text style={{ color: palette.foreground, fontSize: 15, fontWeight: "600" }}>{reg.event.title}</Text>
                  <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT }}>
                    {TIER_LABEL[reg.tier].toUpperCase()} · {reg.state.replace(/_/g, " ").toUpperCase()}
                    {reg.band_bound ? " · BAND BOUND" : ""}
                  </Text>
                </View>
              ))
            )}
          </TonalPanel>
        </>
      ) : (
        <EmptyBlock
          palette={palette}
          title="Sign in to view your passes."
          body="Use the email address you registered with to sync your event passes and wristband status."
          actionLabel="Sign in with email"
          onAction={onRequireSignIn}
        />
      )}

      <TonalPanel palette={palette} padding={18}>
        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
          APPEARANCE
        </Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["system", "dark", "light"] as const).map((mode) => {
            const active = themeMode === mode;
            return (
              <Pressable
                key={mode}
                onPress={() => onChangeThemeMode(mode)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={{
                  flex: 1,
                  minHeight: 42,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: active ? palette.action : palette.background,
                }}
              >
                <Text
                  style={{
                    color: active ? palette.actionForeground : palette.foreground,
                    fontSize: 13,
                    fontWeight: "600",
                    textTransform: "capitalize",
                  }}
                >
                  {mode}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Text selectable style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT }}>
          API: {apiOrigin || "Not configured"}
        </Text>
      </TonalPanel>

      {session ? (
        <View style={{ gap: 10 }}>
          <ActionButton
            palette={palette}
            label="Request my data export"
            variant="secondary"
            loading={exporting}
            disabled={!online}
            onPress={() => void handleRequestExport()}
          />
          <ActionButton palette={palette} label="Sign out" variant="destructive" onPress={() => void handleSignOut()} />
        </View>
      ) : null}
    </ScrollView>
  );
}
