/**
 * VerdictPanel (docs/05 §7, docs/06 S2): full-bleed ruled panel showing the scan outcome in giant
 * high-contrast typography, the tier (never attendee PII on real API), instruction, permitted room
 * chips, mono UID, and `LOCAL` tag when decided offline.
 */
import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SCAN_RESULT_COPY } from "@synan/contracts/copy";
import type { Scan } from "@synan/scanner-core/types";
import { MONO_FONT, TIER_LABEL, TONE_GLYPH, toneColor, type ScannerPalette } from "../theme/tokens";
import { roomNamesFor } from "../store/scanner-store";

function ago(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes < 1 ? "under a minute ago" : minutes === 1 ? "1 min ago" : `${minutes} min ago`;
}

export function VerdictPanel({
  scan,
  repeatNote,
  idleHint,
  palette,
}: {
  scan: Scan | null;
  repeatNote: string | null;
  idleHint: string;
  palette: ScannerPalette;
}) {
  const copy = scan ? SCAN_RESULT_COPY[scan.result] : null;
  const color = copy ? toneColor(palette, copy.tone) : palette.mutedForeground;
  const rooms = scan && scan.result === "admitted" ? roomNamesFor(scan.rooms) : [];

  return (
    <View style={[styles.container, { backgroundColor: palette.background }]}>
      {copy && scan ? <View style={[styles.topRule, { backgroundColor: color }]} /> : null}
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {copy && scan ? (
          <View>
            <View style={styles.metaRow}>
              <Text style={[styles.metaText, { color }]}>
                {TONE_GLYPH[copy.tone]} {scan.medium === "nfc" ? "WRISTBAND" : scan.identifier.toUpperCase()}
              </Text>
              {scan.offline ? (
                <View style={[styles.localBadge, { borderColor: color }]}>
                  <Text style={[styles.localBadgeText, { color }]}>LOCAL</Text>
                </View>
              ) : null}
            </View>

            <Text
              style={[styles.verdictLabel, { color }]}
              adjustsFontSizeToFit
              minimumFontScale={0.45}
              numberOfLines={2}
              accessibilityLiveRegion="assertive"
            >
              {copy.label}
            </Text>

            {scan.tier ? (
              <Text style={[styles.tierText, { color: palette.foreground }]}>{TIER_LABEL[scan.tier]}</Text>
            ) : null}

            <Text style={[styles.instruction, { color: palette.mutedForeground }]}>
              {copy.instruction}
              {scan.result === "already_inside" && scan.lastInAt ? ` Last in ${ago(scan.at - scan.lastInAt)}.` : ""}
            </Text>

            {rooms.length > 0 ? (
              <View style={styles.roomsRow}>
                {rooms.map((room) => (
                  <View key={room} style={[styles.roomChip, { borderColor: palette.border }]}>
                    <Text style={[styles.roomChipText, { color: palette.mutedForeground }]}>{room}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {scan.medium === "nfc" ? (
              <Text style={[styles.uidLine, { color: palette.mutedForeground }]}>uid {scan.identifier}</Text>
            ) : null}

            {repeatNote ? (
              <Text style={[styles.repeatNote, { color: palette.mutedForeground }]}>{repeatNote}</Text>
            ) : null}
          </View>
        ) : (
          <View>
            <Text style={[styles.readyKicker, { color: palette.mutedForeground }]}>READY</Text>
            <Text style={[styles.idleHint, { color: palette.foreground }]}>{idleHint}</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: "relative",
  },
  topRule: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    zIndex: 2,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  metaText: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 1.4,
  },
  localBadge: {
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  localBadgeText: {
    fontFamily: MONO_FONT,
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1,
  },
  verdictLabel: {
    marginTop: 6,
    fontSize: 52,
    fontWeight: "700",
    lineHeight: 54,
    letterSpacing: -1.2,
  },
  tierText: {
    marginTop: 8,
    fontSize: 18,
    fontWeight: "500",
  },
  instruction: {
    marginTop: 4,
    fontSize: 16,
    lineHeight: 22,
  },
  roomsRow: {
    marginTop: 10,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  roomChip: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  roomChipText: {
    fontSize: 12,
  },
  uidLine: {
    marginTop: 10,
    fontFamily: MONO_FONT,
    fontSize: 12,
  },
  repeatNote: {
    marginTop: 8,
    fontSize: 14,
  },
  readyKicker: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    letterSpacing: 1.5,
  },
  idleHint: {
    marginTop: 8,
    fontSize: 19,
    lineHeight: 26,
  },
});
