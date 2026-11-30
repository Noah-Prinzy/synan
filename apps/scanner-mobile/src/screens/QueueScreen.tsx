/**
 * S4 · Offline queue & sync conflicts (docs/06 §3.2, docs/01 §8):
 * shows waiting scans, oldest age, allowlist trust/staleness alerts, clock offset warning,
 * stranded scans from earlier shifts, Retry now, and post-sync conflicts.
 */
import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { STALE_MS } from "@synan/scanner-core/config";
import type { ScanResult } from "@synan/contracts/enums";
import { ResultChip } from "../components/ResultChip";
import { isLinkUp, syncQueueNow, useScannerApi, useScannerState } from "../store/scanner-store";
import { MONO_FONT, type ScannerPalette } from "../theme/tokens";

function formatAge(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function QueueScreen({ palette }: { palette: ScannerPalette }) {
  const state = useScannerState();
  const api = useScannerApi();
  const online = isLinkUp(state);

  const [now, setNow] = useState(() => Date.now());
  const [syncState, setSyncState] = useState<"idle" | "busy" | "done" | "failed">("idle");

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const waiting = state.scans.filter((s) => !s.synced);
  const oldest = waiting.reduce<number | null>((min, s) => (min === null || s.at < min ? s.at : min), null);
  const byResult = new Map<ScanResult, number>();
  for (const s of waiting) byResult.set(s.result, (byResult.get(s.result) ?? 0) + 1);

  const pastWindow = api.allowlistTrust === "grace";
  const untrusted = api.allowlistTrust === "untrusted";
  const stale = state.allowlistAt !== null && (now - state.allowlistAt > STALE_MS || pastWindow);
  const clockFault = Math.abs(state.clockOffsetMs) > 120_000;

  const triggerSync = async () => {
    setSyncState("busy");
    try {
      await syncQueueNow();
      setSyncState("done");
      setTimeout(() => setSyncState("idle"), 2000);
    } catch {
      setSyncState("failed");
      setTimeout(() => setSyncState("idle"), 2500);
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: palette.background }} contentContainerStyle={styles.container}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: palette.foreground }]}>Waiting to send</Text>
        <Text style={[styles.subtitle, { color: palette.mutedForeground }]}>
          {online ? "Online. Scans are sent as they happen." : "Offline. Verdicts are still instant; scans send when the link returns."}
        </Text>
      </View>

      {stale && !online ? (
        <View style={[styles.alertBox, { borderColor: palette.destructive }]}>
          <Text style={[styles.alertText, { color: palette.foreground }]}>
            <Text style={{ color: palette.destructive, fontFamily: MONO_FONT }}>✕ </Text>
            {pastWindow
              ? "The pass list on this device is past the end of its shift window. "
              : `The pass list on this device is ${formatAge(now - (state.allowlistAt ?? now))} old. `}
            Known passes are still let in, and each one raises an alert. Call your supervisor.
          </Text>
        </View>
      ) : null}

      {untrusted && !online ? (
        <View style={[styles.alertBox, { borderColor: palette.destructive }]}>
          <Text style={[styles.alertText, { color: palette.foreground }]}>
            <Text style={{ color: palette.destructive, fontFamily: MONO_FONT }}>✕ </Text>
            This device has no pass list it can trust: the one it holds has expired. Passes cannot be checked offline and are refused. Reconnect and call your supervisor.
          </Text>
        </View>
      ) : null}

      <View style={[styles.table, { borderTopColor: palette.border }]}>
        <MetricRow label="Waiting" palette={palette}>
          <Text style={[styles.bigMono, { color: palette.foreground }]}>{waiting.length}</Text>
        </MetricRow>
        <MetricRow label="Oldest" palette={palette}>
          <Text style={[styles.monoVal, { color: palette.foreground }]}>{oldest === null ? "—" : formatAge(now - oldest)}</Text>
        </MetricRow>
        <MetricRow label="Last sent" palette={palette}>
          <Text style={[styles.monoVal, { color: palette.foreground }]}>
            {state.lastSyncAt === null ? "Not yet" : `${formatAge(now - state.lastSyncAt)} ago`}
          </Text>
        </MetricRow>
        <MetricRow label="Pass list" palette={palette}>
          <Text style={[styles.monoVal, { color: untrusted || stale ? palette.destructive : palette.foreground }]}>
            {state.allowlistAt === null ? (untrusted ? "Expired" : "—") : `${formatAge(now - state.allowlistAt)} old`}
          </Text>
        </MetricRow>
        <MetricRow label="Clock offset" palette={palette}>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={[styles.monoVal, { color: clockFault ? palette.warning : palette.foreground }]}>
              {state.clockOffsetMs >= 0 ? "+" : "−"}
              {Math.abs(Math.round(state.clockOffsetMs / 1000))} s
            </Text>
            {clockFault ? <Text style={[styles.smallWarn, { color: palette.warning }]}>More than 2 min out. Tell supervisor.</Text> : null}
          </View>
        </MetricRow>
      </View>

      {byResult.size > 0 ? (
        <View style={[styles.section, { borderBottomColor: palette.border }]}>
          {[...byResult].map(([result, count]) => (
            <View key={result} style={styles.breakdownRow}>
              <ResultChip result={result} palette={palette} />
              <Text style={[styles.monoVal, { color: palette.foreground }]}>{count}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {api.earlier.waiting > 0 || api.earlier.held > 0 || api.earlier.sentLate > 0 ? (
        <View style={[styles.section, { borderBottomColor: palette.border }]}>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>From an earlier shift</Text>
          <Text style={[styles.sectionCopy, { color: palette.mutedForeground }]}>
            {api.earlier.waiting + api.earlier.held > 0
              ? api.earlier.canSend
                ? "Scans another staff member made on this device. They count for their shift and send now that you are on shift at their gate."
                : "Scans another staff member made on this device. They stay here until staff on shift at their gate sign in."
              : "Scans another staff member made on this device. The server has them."}
          </Text>
          {api.earlier.waiting > 0 ? <Text style={[styles.earlierLine, { color: palette.foreground }]}>Waiting: {api.earlier.waiting}</Text> : null}
          {api.earlier.held > 0 ? <Text style={[styles.earlierLine, { color: palette.foreground }]}>Held: {api.earlier.held}</Text> : null}
          {api.earlier.sentLate > 0 ? <Text style={[styles.earlierLine, { color: palette.foreground }]}>Sent late: {api.earlier.sentLate}</Text> : null}
        </View>
      ) : null}

      <View style={styles.actionWrap}>
        <Pressable
          disabled={waiting.length === 0 || syncState === "busy"}
          onPress={() => void triggerSync()}
          style={[
            styles.retryBtn,
            {
              backgroundColor: palette.action,
              opacity: waiting.length === 0 || syncState === "busy" ? 0.45 : 1,
            },
          ]}
        >
          <Text style={[styles.retryText, { color: palette.actionForeground }]}>
            {syncState === "busy"
              ? "Sending…"
              : syncState === "done"
                ? "Sent"
                : syncState === "failed"
                  ? "Still offline — will retry automatically"
                  : "Retry now"}
          </Text>
        </Pressable>
      </View>

      <View style={[styles.conflictsSection, { borderTopColor: palette.border }]}>
        <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Conflicts found at the last sync</Text>
        {api.conflicts.length > 0 ? (
          api.conflicts.map((c) => (
            <View key={c.id} style={[styles.conflictItem, { borderBottomColor: palette.border }]}>
              <View style={styles.conflictChips}>
                <ResultChip result={c.shown} palette={palette} />
                {c.recorded && c.recorded !== c.shown ? (
                  <>
                    <Text style={{ color: palette.mutedForeground }}>→</Text>
                    <ResultChip result={c.recorded} palette={palette} />
                  </>
                ) : null}
                <Text style={[styles.conflictId, { color: palette.mutedForeground }]}>{c.identifier}</Text>
              </View>
              <Text style={[styles.conflictReason, { color: palette.mutedForeground }]}>
                {c.refused ?? (c.alerts > 0 ? `Raised ${c.alerts === 1 ? "an alert" : `${c.alerts} alerts`} for the supervisor.` : "Recorded differently by the server.")}
              </Text>
            </View>
          ))
        ) : (
          <Text style={[styles.sectionCopy, { color: palette.mutedForeground }]}>
            {state.lastSyncAt === null
              ? "None yet. If another gate admitted the same pass while both were offline, it appears here after sync."
              : "None. Every scan from this device matched what the server knew."}
          </Text>
        )}
      </View>
    </ScrollView>
  );
}

function MetricRow({ label, palette, children }: { label: string; palette: ScannerPalette; children: React.ReactNode }) {
  return (
    <View style={[styles.metricRow, { borderBottomColor: palette.border }]}>
      <Text style={[styles.metricLabel, { color: palette.mutedForeground }]}>{label}</Text>
      {children}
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
    lineHeight: 20,
  },
  alertBox: {
    marginHorizontal: 18,
    marginBottom: 14,
    borderWidth: 1,
    padding: 12,
  },
  alertText: {
    fontSize: 14,
    lineHeight: 20,
  },
  table: {
    borderTopWidth: 1,
  },
  metricRow: {
    minHeight: 54,
    borderBottomWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  metricLabel: {
    fontSize: 15,
  },
  bigMono: {
    fontFamily: MONO_FONT,
    fontSize: 26,
    fontWeight: "600",
  },
  monoVal: {
    fontFamily: MONO_FONT,
    fontSize: 15,
  },
  smallWarn: {
    marginTop: 2,
    fontSize: 12,
  },
  section: {
    borderBottomWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  breakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 5,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "600",
  },
  sectionCopy: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 20,
  },
  earlierLine: {
    marginTop: 6,
    fontFamily: MONO_FONT,
    fontSize: 14,
  },
  actionWrap: {
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  retryBtn: {
    minHeight: 54,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  retryText: {
    fontSize: 16,
    fontWeight: "600",
  },
  conflictsSection: {
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  conflictItem: {
    borderBottomWidth: 1,
    paddingVertical: 12,
  },
  conflictChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  conflictId: {
    fontFamily: MONO_FONT,
    fontSize: 12,
  },
  conflictReason: {
    marginTop: 6,
    fontSize: 14,
  },
});
