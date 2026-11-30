/**
 * Root shell for Synan Gate Scanner Mobile (Expo CNG).
 *
 * Implements Synan's ruled dark/light instrument chrome:
 *   - 1 px brand thread at the top edge
 *   - Top bar: gate name + Online/Offline dot + queued count pill
 *   - Bottom ruled tab bar: Scan (S2), Recent (S3), Queue (S4), More (S5/Settings)
 */
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, useColorScheme, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { EndShiftModal } from "./components/EndShiftModal";
import { PairScreen } from "./screens/PairScreen";
import { QueueScreen } from "./screens/QueueScreen";
import { RecentScreen } from "./screens/RecentScreen";
import { ScanScreen } from "./screens/ScanScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { SignInScreen } from "./screens/SignInScreen";
import { bootMobileScanner, isLinkUp, mobileRuntime, useScannerApi, useScannerState } from "./store/scanner-store";
import { MONO_FONT, resolvePalette, type ScannerPalette } from "./theme/tokens";

type Tab = "scan" | "recent" | "queue" | "settings";

export default function App() {
  return (
    <SafeAreaProvider>
      <ScannerShell />
    </SafeAreaProvider>
  );
}

function ScannerShell() {
  const systemScheme = useColorScheme();
  const state = useScannerState();
  const api = useScannerApi();
  const palette = resolvePalette(state.themeMode, systemScheme);

  const [tab, setTab] = useState<Tab>("scan");
  const [pickingGate, setPickingGate] = useState(false);
  const [endShiftOpen, setEndShiftOpen] = useState(false);
  const [shiftEndedNotice, setShiftEndedNotice] = useState(false);

  useEffect(() => {
    void bootMobileScanner();
  }, []);

  const gate = mobileRuntime.gateById(state.gateId);
  const online = isLinkUp(state);
  const waitingCount = state.scans.filter((s) => !s.synced).length;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.background }]} edges={["top", "bottom"]}>
      <StatusBar style={palette.mode === "dark" ? "light" : "dark"} />
      {/* 1 px brand thread at the top edge (docs/05 scanner-lines.css) */}
      <View style={[styles.brandThread, { backgroundColor: palette.brandThread }]} />

      {!state.booted || !api.ready ? (
        <View style={styles.center}>
          <ActivityIndicator color={palette.brand} />
          <Text style={[styles.bootText, { color: palette.mutedForeground }]}>Starting Synan Gate…</Text>
        </View>
      ) : !api.session ? (
        <SignInScreen ended={shiftEndedNotice} palette={palette} />
      ) : !gate || pickingGate ? (
        <PairScreen
          ended={shiftEndedNotice}
          palette={palette}
          onPaired={() => {
            setPickingGate(false);
            setShiftEndedNotice(false);
            setTab("scan");
          }}
        />
      ) : (
        <>
          {/* Compact ruled top bar */}
          <View style={[styles.topBar, { borderBottomColor: palette.border }]}>
            <Pressable onPress={() => setPickingGate(true)} style={styles.gateBtn}>
              <Text style={[styles.gateName, { color: palette.foreground }]} numberOfLines={1}>
                {gate.label}
              </Text>
              <Text style={[styles.gateType, { color: palette.mutedForeground }]}>
                {gate.perimeter ? "PERIMETER" : "INTERIOR · NFC"}
              </Text>
            </Pressable>

            <Pressable onPress={() => setTab("queue")} style={[styles.linkPill, { borderColor: palette.border }]}>
              <View style={[styles.linkDot, { backgroundColor: online ? palette.success : palette.destructive }]} />
              <Text style={[styles.linkLabel, { color: online ? palette.foreground : palette.destructive }]}>
                {online ? "ONLINE" : "OFFLINE"}
                {waitingCount > 0 ? ` · ${waitingCount}` : ""}
              </Text>
            </Pressable>
          </View>

          {/* Active screen */}
          <View style={styles.body}>
            {tab === "scan" ? (
              <ScanScreen gate={gate} palette={palette} />
            ) : tab === "recent" ? (
              <RecentScreen palette={palette} />
            ) : tab === "queue" ? (
              <QueueScreen palette={palette} />
            ) : (
              <SettingsScreen
                palette={palette}
                onChangeGate={() => setPickingGate(true)}
                onEndShift={() => setEndShiftOpen(true)}
              />
            )}
          </View>

          {/* Bottom ruled tab bar */}
          <BottomTabs tab={tab} waiting={waitingCount} palette={palette} onSelect={setTab} />

          <EndShiftModal
            visible={endShiftOpen}
            palette={palette}
            onClose={() => setEndShiftOpen(false)}
            onEnded={() => {
              setEndShiftOpen(false);
              setShiftEndedNotice(true);
              setPickingGate(true);
            }}
          />
        </>
      )}
    </SafeAreaView>
  );
}

function BottomTabs({
  tab,
  waiting,
  palette,
  onSelect,
}: {
  tab: Tab;
  waiting: number;
  palette: ScannerPalette;
  onSelect: (t: Tab) => void;
}) {
  const items: { id: Tab; label: string }[] = [
    { id: "scan", label: "Scan" },
    { id: "recent", label: "Recent" },
    { id: "queue", label: waiting > 0 ? `Queue (${waiting})` : "Queue" },
    { id: "settings", label: "More" },
  ];
  return (
    <View style={[styles.tabBar, { borderTopColor: palette.border, backgroundColor: palette.background }]}>
      {items.map((item, i) => {
        const active = tab === item.id;
        return (
          <Pressable
            key={item.id}
            onPress={() => onSelect(item.id)}
            style={[styles.tabItem, i > 0 ? { borderLeftWidth: 1, borderLeftColor: palette.border } : null]}
          >
            {active ? <View style={[styles.tabRule, { backgroundColor: palette.brand }]} /> : null}
            <Text style={[styles.tabText, { color: active ? palette.foreground : palette.mutedForeground, fontWeight: active ? "600" : "400" }]}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  brandThread: {
    height: 1,
    width: "100%",
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  bootText: {
    fontFamily: MONO_FONT,
    fontSize: 13,
  },
  topBar: {
    minHeight: 54,
    borderBottomWidth: 1,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  gateBtn: {
    flex: 1,
    paddingVertical: 6,
  },
  gateName: {
    fontSize: 16,
    fontWeight: "600",
  },
  gateType: {
    fontFamily: MONO_FONT,
    fontSize: 10,
    letterSpacing: 1.2,
  },
  linkPill: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  linkDot: {
    width: 7,
    height: 7,
  },
  linkLabel: {
    fontFamily: MONO_FONT,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.8,
  },
  body: {
    flex: 1,
  },
  tabBar: {
    flexDirection: "row",
    borderTopWidth: 1,
  },
  tabItem: {
    flex: 1,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  tabRule: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 2,
  },
  tabText: {
    fontSize: 13,
  },
});
