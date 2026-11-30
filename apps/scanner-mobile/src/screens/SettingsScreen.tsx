/**
 * Device settings & shift controls: sound/haptics toggles, Dark/Light/System theme,
 * offline simulation toggle, change gate, and End shift handover trigger.
 */
import React from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import {
  mobileRuntime,
  setForceOffline,
  setPreference,
  setThemeMode,
  useScannerApi,
  useScannerState,
} from "../store/scanner-store";
import { MONO_FONT, type ScannerPalette, type ThemeMode } from "../theme/tokens";

const THEMES: { id: ThemeMode; label: string }[] = [
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
  { id: "system", label: "System" },
];

export function SettingsScreen({
  palette,
  onChangeGate,
  onEndShift,
}: {
  palette: ScannerPalette;
  onChangeGate: () => void;
  onEndShift: () => void;
}) {
  const state = useScannerState();
  const api = useScannerApi();

  return (
    <ScrollView style={{ flex: 1, backgroundColor: palette.background }} contentContainerStyle={styles.container}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: palette.foreground }]}>Device & shift</Text>
        {api.session?.email ? <Text style={[styles.subtitle, { color: palette.mutedForeground }]}>{api.session.email}</Text> : null}
      </View>

      <View style={[styles.group, { borderTopColor: palette.border }]}>
        <ToggleRow
          label="Verdict sound cues"
          description="Play distinct tones for Admit, Warning, and Deny."
          value={state.sound}
          onChange={(v) => setPreference("sound", v)}
          palette={palette}
        />
        <ToggleRow
          label="Haptic feedback"
          description="Vibrate distinctly on each gate decision."
          value={state.vibrate}
          onChange={(v) => setPreference("vibrate", v)}
          palette={palette}
        />
        <ToggleRow
          label="Offline test mode"
          description="Verify against the signed allowlist without contacting the server."
          value={state.forceOffline}
          onChange={setForceOffline}
          palette={palette}
        />
      </View>

      <View style={[styles.themeSection, { borderBottomColor: palette.border }]}>
        <Text style={[styles.rowLabel, { color: palette.foreground }]}>Appearance</Text>
        <View style={[styles.segmented, { borderColor: palette.border }]}>
          {THEMES.map((t, idx) => {
            const active = state.themeMode === t.id;
            return (
              <Pressable
                key={t.id}
                onPress={() => setThemeMode(t.id)}
                style={[
                  styles.segBtn,
                  idx > 0 ? { borderLeftWidth: 1, borderLeftColor: palette.border } : null,
                  active ? { backgroundColor: palette.action } : null,
                ]}
              >
                <Text style={[styles.segText, { color: active ? palette.actionForeground : palette.foreground }]}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={[styles.infoRow, { borderBottomColor: palette.border }]}>
        <Text style={[styles.rowDesc, { color: palette.mutedForeground }]}>Server</Text>
        <Text style={[styles.mono, { color: palette.foreground }]} numberOfLines={1}>
          {state.apiOrigin || "Not configured"}
        </Text>
      </View>
      <View style={[styles.infoRow, { borderBottomColor: palette.border }]}>
        <Text style={[styles.rowDesc, { color: palette.mutedForeground }]}>Offline Ed25519 crypto</Text>
        <Text style={[styles.mono, { color: api.ed25519 ? palette.success : palette.warning }]}>
          {api.ed25519 === null ? "Checking…" : api.ed25519 ? "Verified (Noble RFC 8032)" : "Unavailable"}
        </Text>
      </View>

      <View style={styles.actions}>
        <Pressable onPress={onChangeGate} style={[styles.actionBtn, { borderColor: palette.border }]}>
          <Text style={[styles.actionText, { color: palette.foreground }]}>Change gate</Text>
        </Pressable>
        <Pressable onPress={onEndShift} style={[styles.actionBtn, { borderColor: palette.warning }]}>
          <Text style={[styles.actionText, { color: palette.warning, fontWeight: "600" }]}>End shift & hand over</Text>
        </Pressable>
        <Pressable onPress={() => void mobileRuntime.signOut()} style={[styles.actionBtn, { borderColor: palette.destructive }]}>
          <Text style={[styles.actionText, { color: palette.destructive }]}>Sign out</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function ToggleRow({
  label,
  description,
  value,
  onChange,
  palette,
}: {
  label: string;
  description: string;
  value: boolean;
  onChange: (v: boolean) => void;
  palette: ScannerPalette;
}) {
  return (
    <View style={[styles.toggleRow, { borderBottomColor: palette.border }]}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowLabel, { color: palette.foreground }]}>{label}</Text>
        <Text style={[styles.rowDesc, { color: palette.mutedForeground }]}>{description}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: palette.muted, true: palette.brand }}
        thumbColor={palette.foreground}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingBottom: 28,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 14,
  },
  title: {
    fontSize: 26,
    fontWeight: "600",
  },
  subtitle: {
    marginTop: 4,
    fontSize: 14,
  },
  group: {
    borderTopWidth: 1,
  },
  toggleRow: {
    minHeight: 68,
    borderBottomWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  rowLabel: {
    fontSize: 16,
    fontWeight: "500",
  },
  rowDesc: {
    marginTop: 2,
    fontSize: 13,
  },
  themeSection: {
    borderBottomWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  segmented: {
    marginTop: 10,
    borderWidth: 1,
    flexDirection: "row",
  },
  segBtn: {
    flex: 1,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
  },
  segText: {
    fontSize: 14,
    fontWeight: "500",
  },
  infoRow: {
    minHeight: 52,
    borderBottomWidth: 1,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  mono: {
    fontFamily: MONO_FONT,
    fontSize: 13,
    flexShrink: 1,
  },
  actions: {
    paddingHorizontal: 18,
    paddingTop: 18,
    gap: 12,
  },
  actionBtn: {
    minHeight: 54,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: {
    fontSize: 16,
  },
});
