/**
 * S3 · Recent scans (docs/06 §3.2): last 50 verdicts at this gate, newest first, with live
 * 60-second Undo strip for mistaken admissions.
 */
import React, { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { SCAN_RESULT_COPY } from "@synan/contracts/copy";
import type { Scan } from "@synan/scanner-core/types";
import { ResultChip } from "../components/ResultChip";
import { undoScan, useScannerState } from "../store/scanner-store";
import { MONO_FONT, TIER_LABEL, type ScannerPalette } from "../theme/tokens";

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

export function RecentScreen({ palette }: { palette: ScannerPalette }) {
  const { scans, gateId } = useScannerState();
  const list = scans.filter((s) => s.gateId === gateId && SCAN_RESULT_COPY[s.result].shownAtGate).slice(0, 50);

  const [now, setNow] = useState(() => Date.now());
  const [undoBusy, setUndoBusy] = useState<string | null>(null);
  const [undoError, setUndoError] = useState<Record<string, string>>({});

  const anyUndoable = list.some((s) => (s.undoUntil ?? 0) > now);
  useEffect(() => {
    if (!anyUndoable) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [anyUndoable]);

  const handleUndo = async (id: string) => {
    setUndoBusy(id);
    setUndoError((prev) => ({ ...prev, [id]: "" }));
    try {
      await undoScan(id);
    } catch (e) {
      setUndoError((prev) => ({ ...prev, [id]: e instanceof Error ? e.message : "Undo failed." }));
    } finally {
      setUndoBusy(null);
    }
  };

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: palette.background }}
      data={list}
      keyExtractor={(item) => item.id}
      ListHeaderComponent={
        <View style={[styles.header, { borderBottomColor: palette.border }]}>
          <Text style={[styles.title, { color: palette.foreground }]}>Recent scans</Text>
          <Text style={[styles.subtitle, { color: palette.mutedForeground }]}>The last 50 at this gate. Newest first.</Text>
        </View>
      }
      ListEmptyComponent={
        <View style={styles.empty}>
          <Text style={[styles.emptyText, { color: palette.mutedForeground }]}>No scans at this gate yet.</Text>
        </View>
      }
      renderItem={({ item: scan }: { item: Scan }) => {
        const deadline = scan.undoUntil ?? null;
        const undoable = deadline !== null && now < deadline;
        const tier = scan.tier ? TIER_LABEL[scan.tier] : null;
        const statusColor = scan.refused
          ? palette.destructive
          : scan.heldBack || scan.synced
            ? palette.mutedForeground
            : palette.warning;
        const statusLabel = scan.refused
          ? "Not sent"
          : scan.heldBack
            ? "Not sent"
            : scan.synced
              ? scan.lateSynced
                ? "Sent late"
                : "Sent"
              : "Waiting";

        return (
          <View style={[styles.row, { borderBottomColor: palette.border }]}>
            <View style={styles.rowTop}>
              <View style={{ flex: 1 }}>
                <View style={styles.chipRow}>
                  <ResultChip result={scan.result} palette={palette} />
                  {scan.undone ? <Text style={[styles.undoneTag, { color: palette.mutedForeground }]}>Undone</Text> : null}
                </View>
                <Text style={[styles.holderLine, { color: palette.foreground }]} numberOfLines={1}>
                  {tier ? `${tier} · ` : ""}
                  <Text style={[styles.monoId, { color: palette.mutedForeground }]}>{scan.identifier}</Text>
                </Text>
              </View>
              <View style={styles.rightCol}>
                <Text style={[styles.timeText, { color: palette.foreground }]}>{formatClock(scan.at)}</Text>
                <View style={styles.statusRow}>
                  <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
                  <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
                </View>
              </View>
            </View>

            {scan.undoNote ? <Text style={[styles.note, { color: palette.mutedForeground }]}>{scan.undoNote}</Text> : null}
            {undoError[scan.id] ? <Text style={[styles.note, { color: palette.destructive }]}>{undoError[scan.id]}</Text> : null}

            {undoable ? (
              <View style={styles.undoRow}>
                <Text style={[styles.undoPrompt, { color: palette.mutedForeground }]}>
                  Let in by mistake?{" "}
                  <Text style={{ fontFamily: MONO_FONT }}>{Math.ceil(((deadline ?? now) - now) / 1000)} s</Text>
                </Text>
                <Pressable
                  disabled={undoBusy === scan.id}
                  onPress={() => void handleUndo(scan.id)}
                  style={[styles.undoBtn, { borderColor: palette.border, opacity: undoBusy === scan.id ? 0.6 : 1 }]}
                >
                  <Text style={[styles.undoBtnText, { color: palette.foreground }]}>
                    {undoBusy === scan.id ? "Undoing…" : "Undo"}
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 26,
    fontWeight: "600",
  },
  subtitle: {
    marginTop: 4,
    fontSize: 14,
  },
  empty: {
    paddingHorizontal: 18,
    paddingVertical: 28,
  },
  emptyText: {
    fontSize: 16,
  },
  row: {
    borderBottomWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 13,
  },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  chipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  undoneTag: {
    fontSize: 12,
  },
  holderLine: {
    marginTop: 6,
    fontSize: 15,
  },
  monoId: {
    fontFamily: MONO_FONT,
    fontSize: 13,
  },
  rightCol: {
    alignItems: "flex-end",
  },
  timeText: {
    fontFamily: MONO_FONT,
    fontSize: 13,
  },
  statusRow: {
    marginTop: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  statusDot: {
    width: 6,
    height: 6,
  },
  statusText: {
    fontSize: 12,
  },
  note: {
    marginTop: 6,
    fontSize: 13,
  },
  undoRow: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  undoPrompt: {
    fontSize: 13,
  },
  undoBtn: {
    minHeight: 42,
    borderWidth: 1,
    paddingHorizontal: 18,
    justifyContent: "center",
  },
  undoBtnText: {
    fontSize: 14,
    fontWeight: "500",
  },
});
