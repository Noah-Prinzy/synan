/**
 * S1 · Choose gate (docs/06 §3.2): lists the staff member's assigned checkpoints from
 * GET /me/assignments, highlights the active gate, disables shifts outside their window (P-15).
 */
import React from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { ERROR_COPY } from "@synan/contracts/copy";
import type { Gate } from "@synan/scanner-core/types";
import { mobileRuntime, pairGate, useScannerApi, useScannerState } from "../store/scanner-store";
import { MONO_FONT, type ScannerPalette } from "../theme/tokens";

export function PairScreen({
  ended,
  palette,
  onPaired,
}: {
  ended: boolean;
  palette: ScannerPalette;
  onPaired: () => void;
}) {
  const { gateId } = useScannerState();
  const api = useScannerApi();

  const choose = (gate: Gate) => {
    pairGate(gate);
    onPaired();
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.background }}
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl
          refreshing={api.gatesLoading}
          onRefresh={() => void mobileRuntime.loadGates()}
          tintColor={palette.brand}
        />
      }
    >
      <View style={styles.header}>
        {ended ? (
          <View style={[styles.banner, { borderColor: palette.border }]}>
            <Text style={[styles.bannerText, { color: palette.foreground }]}>
              Shift ended. Hand this device to your supervisor.
            </Text>
          </View>
        ) : null}
        {api.event?.title ? <Text style={[styles.eventTitle, { color: palette.mutedForeground }]}>{api.event.title}</Text> : null}
        <Text style={[styles.title, { color: palette.foreground }]}>Choose your gate</Text>
        <Text style={[styles.subtitle, { color: palette.mutedForeground }]}>Your gates for this shift.</Text>
      </View>

      {api.gates.length === 0 ? (
        <View style={[styles.emptyBox, { borderTopColor: palette.border }]}>
          <Text style={[styles.emptyText, { color: palette.mutedForeground }]}>
            {api.gatesLoading ? "Loading your gates…" : (api.gatesError ?? "No gates are assigned to you right now.")}
          </Text>
          {!api.gatesLoading ? (
            <Pressable onPress={() => void mobileRuntime.loadGates()} style={[styles.retryBtn, { borderColor: palette.border }]}>
              <Text style={[styles.retryText, { color: palette.foreground }]}>Try again</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <View style={[styles.list, { borderTopColor: palette.border }]}>
          {api.gates.map((gate) => {
            const current = gate.id === gateId;
            const disabled = !gate.shift.now;
            return (
              <Pressable
                key={gate.id}
                disabled={disabled}
                onPress={() => choose(gate)}
                style={({ pressed }) => [
                  styles.row,
                  {
                    borderBottomColor: palette.border,
                    backgroundColor: pressed ? palette.muted : palette.background,
                    opacity: disabled ? 0.72 : 1,
                  },
                ]}
              >
                {current ? <View style={[styles.currentBar, { backgroundColor: palette.brand }]} /> : null}
                <View style={styles.rowMain}>
                  <Text style={[styles.gateLabel, { color: palette.foreground }]}>{gate.label}</Text>
                  <Text style={[styles.gateMeta, { color: palette.mutedForeground }]}>
                    {gate.perimeter
                      ? "Entrance · passes and wristbands"
                      : `Inside · wristbands only${gate.roomName ? ` · ${gate.roomName}` : ""}`}
                  </Text>
                  {disabled ? (
                    <Text style={[styles.shiftWarn, { color: palette.warning }]}>
                      {ERROR_COPY.OUTSIDE_SHIFT.message} Starts at {gate.shift.starts}.
                    </Text>
                  ) : null}
                </View>
                <View style={styles.rowRight}>
                  <Text style={[styles.shiftTime, { color: palette.mutedForeground }]}>
                    {gate.shift.starts}–{gate.shift.ends}
                  </Text>
                  {current ? <Text style={[styles.currentLabel, { color: palette.foreground }]}>Current</Text> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      {api.session ? (
        <View style={styles.footer}>
          <Text style={[styles.email, { color: palette.mutedForeground }]} numberOfLines={1}>
            {api.session.email}
          </Text>
          <Pressable onPress={() => void mobileRuntime.signOut()} style={[styles.signOutBtn, { borderColor: palette.border }]}>
            <Text style={[styles.signOutText, { color: palette.foreground }]}>Sign out</Text>
          </Pressable>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    paddingBottom: 24,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 22,
    paddingBottom: 16,
  },
  banner: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 16,
  },
  bannerText: {
    fontSize: 15,
  },
  eventTitle: {
    fontSize: 13,
    fontWeight: "500",
  },
  title: {
    marginTop: 4,
    fontSize: 28,
    fontWeight: "600",
  },
  subtitle: {
    marginTop: 4,
    fontSize: 15,
  },
  emptyBox: {
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 24,
  },
  emptyText: {
    fontSize: 16,
    lineHeight: 22,
  },
  retryBtn: {
    marginTop: 16,
    alignSelf: "flex-start",
    minHeight: 52,
    borderWidth: 1,
    paddingHorizontal: 20,
    justifyContent: "center",
  },
  retryText: {
    fontSize: 16,
  },
  list: {
    borderTopWidth: 1,
  },
  row: {
    position: "relative",
    minHeight: 74,
    borderBottomWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  currentBar: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  rowMain: {
    flex: 1,
  },
  gateLabel: {
    fontSize: 17,
    fontWeight: "600",
  },
  gateMeta: {
    marginTop: 2,
    fontSize: 14,
  },
  shiftWarn: {
    marginTop: 4,
    fontSize: 13,
  },
  rowRight: {
    alignItems: "flex-end",
  },
  shiftTime: {
    fontFamily: MONO_FONT,
    fontSize: 13,
  },
  currentLabel: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: "600",
  },
  footer: {
    paddingHorizontal: 18,
    paddingVertical: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  email: {
    flex: 1,
    fontSize: 14,
  },
  signOutBtn: {
    minHeight: 46,
    borderWidth: 1,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  signOutText: {
    fontSize: 14,
  },
});
