/**
 * S5 · Shift end handover modal (docs/06 §3.1): sums up Admitted, Refused, Queued, and Undone,
 * syncs pending scans, submits POST /staff-assignments/:id/handover, then releases the gate.
 */
import React, { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SCAN_RESULT_COPY } from "@synan/contracts/copy";
import { handOverShift, releaseGate, useScannerState } from "../store/scanner-store";
import { MONO_FONT, type ScannerPalette } from "../theme/tokens";

export function EndShiftModal({
  visible,
  palette,
  onClose,
  onEnded,
}: {
  visible: boolean;
  palette: ScannerPalette;
  onClose: () => void;
  onEnded: () => void;
}) {
  const { scans, shiftStartedAt, gateId } = useScannerState();
  const [busy, setBusy] = useState(false);
  const [serverUndone, setServerUndone] = useState<number | null>(null);
  const [done, setDone] = useState(false);

  const shift = scans.filter((s) => s.gateId === gateId && s.at >= (shiftStartedAt ?? 0));
  const admitted = shift.filter((s) => SCAN_RESULT_COPY[s.result].admits && s.result !== "duplicate_read" && !s.undone).length;
  const refused = shift.filter((s) => !SCAN_RESULT_COPY[s.result].admits).length;
  const waiting = scans.filter((s) => !s.synced).length;
  const undone = serverUndone ?? shift.filter((s) => s.undone && s.result === "admitted").length;

  const cells: [string, number][] = [
    ["Admitted", admitted],
    ["Refused", refused],
    ["Queued", waiting],
    ["Undone", undone],
  ];

  const confirm = async () => {
    setBusy(true);
    try {
      const summary = await handOverShift();
      if (typeof summary?.undone === "number") setServerUndone(summary.undone);
      setDone(true);
      setTimeout(() => {
        releaseGate();
        setBusy(false);
        setDone(false);
        setServerUndone(null);
        onEnded();
      }, 450);
    } catch {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.scrim }]}>
        <View style={[styles.dialog, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <Text style={[styles.title, { color: palette.foreground }]}>End your shift?</Text>

          <View style={[styles.grid, { borderColor: palette.border }]}>
            {cells.map(([label, value], i) => (
              <View key={label} style={[styles.cell, i > 0 ? { borderLeftWidth: 1, borderLeftColor: palette.border } : null]}>
                <Text style={[styles.cellLabel, { color: palette.mutedForeground }]}>{label}</Text>
                <Text style={[styles.cellValue, { color: palette.foreground }]}>{value}</Text>
              </View>
            ))}
          </View>

          <Text style={[styles.copy, { color: palette.mutedForeground }]}>
            {waiting > 0
              ? "Scans still waiting are kept on this device and sent when it is back online. Hand it to your supervisor."
              : "Everything is sent. Hand the device to your supervisor."}
          </Text>

          <View style={styles.actions}>
            <Pressable disabled={busy} onPress={onClose} style={[styles.btn, { borderColor: palette.border }]}>
              <Text style={[styles.btnText, { color: palette.foreground }]}>Keep scanning</Text>
            </Pressable>
            <Pressable
              disabled={busy}
              onPress={() => void confirm()}
              style={[styles.btn, { backgroundColor: palette.action, borderColor: palette.action, opacity: busy ? 0.7 : 1 }]}
            >
              <Text style={[styles.btnText, { color: palette.actionForeground, fontWeight: "600" }]}>
                {done ? "Shift ended" : busy ? "Handing over…" : "End shift"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "center",
    padding: 18,
  },
  dialog: {
    borderWidth: 1,
    padding: 18,
  },
  title: {
    fontSize: 21,
    fontWeight: "600",
  },
  grid: {
    marginTop: 16,
    borderWidth: 1,
    flexDirection: "row",
  },
  cell: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  cellLabel: {
    fontSize: 12,
  },
  cellValue: {
    marginTop: 4,
    fontFamily: MONO_FONT,
    fontSize: 22,
    fontWeight: "600",
  },
  copy: {
    marginTop: 14,
    fontSize: 14,
    lineHeight: 20,
  },
  actions: {
    marginTop: 18,
    flexDirection: "row",
    gap: 10,
  },
  btn: {
    flex: 1,
    minHeight: 54,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: {
    fontSize: 16,
  },
});
