/**
 * S2 · Live Scan Screen (docs/06 §3.2):
 *   - Perimeter gate: `expo-camera` QR viewfinder + torch + square reticle + background NFC.
 *   - Interior gate (D-11): no camera; full-area NFC wristband tap target.
 *   - Bottom half: high-contrast `VerdictPanel` (minimum 2 s dwell) + thumb-reach `123` manual
 *     entry and `Wristbands` NFC control.
 *   - Keeps screen awake (`useKeepAwake`) throughout active gate scanning.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { useKeepAwake } from "expo-keep-awake";
import { SCAN_RESULT_COPY } from "@synan/contracts/copy";
import { QR_PREFIX_EMAIL, QR_PREFIX_PORTAL } from "@synan/contracts/qr";
import { normaliseUid, type Gate, type Presented, type Scan } from "@synan/scanner-core/types";
import { announceVerdict, quietTap } from "../adapters/feedback";
import { useNativeNfc, type NativeNfcStatus } from "../adapters/nfc";
import { ManualEntryModal } from "../components/ManualEntryModal";
import { VerdictPanel } from "../components/VerdictPanel";
import { decideScan, useScannerState } from "../store/scanner-store";
import { MONO_FONT, type ScannerPalette } from "../theme/tokens";

const DWELL_MS = 2000;
const QR_SAME_COOLDOWN_MS = 1800;

const NFC_LABEL: Record<NativeNfcStatus, string> = {
  checking: "Checking…",
  unsupported: "Not on this phone",
  disabled: "NFC off in settings",
  idle: "Tap to scan",
  listening: "Ready (background)",
  scanning: "Hold wristband near phone…",
  error: "Tap to retry",
};

function useDwell(onShow: (scan: Scan) => void) {
  const [shown, setShown] = useState<Scan | null>(null);
  const shownAt = useRef(0);
  const pending = useRef<Scan | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onShowRef = useRef(onShow);
  onShowRef.current = onShow;

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const push = useCallback((scan: Scan) => {
    const show = (next: Scan) => {
      setShown(next);
      shownAt.current = Date.now();
      onShowRef.current(next);
    };
    const waited = Date.now() - shownAt.current;
    if (waited >= DWELL_MS) {
      show(scan);
      return;
    }
    pending.current = scan;
    timer.current ??= setTimeout(() => {
      timer.current = null;
      if (pending.current) show(pending.current);
      pending.current = null;
    }, DWELL_MS - waited);
  }, []);

  return { shown, push };
}

export function ScanScreen({ gate, palette }: { gate: Gate; palette: ScannerPalette }) {
  useKeepAwake();

  const { sound, vibrate } = useScannerState();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [repeat, setRepeat] = useState<string | null>(null);
  const lastQrRef = useRef<{ data: string; at: number } | null>(null);
  const inFlightRef = useRef(false);

  const { shown, push } = useDwell((scan) => {
    setRepeat(null);
    announceVerdict(SCAN_RESULT_COPY[scan.result].tone, { sound, vibrate });
  });

  const handlePresented = useCallback(
    (presented: Presented) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      void decideScan(presented, gate)
        .then((scan) => {
          if (!SCAN_RESULT_COPY[scan.result].shownAtGate) {
            setRepeat(SCAN_RESULT_COPY[scan.result].instruction);
            quietTap(vibrate);
            return;
          }
          push(scan);
        })
        .catch((e: unknown) => {
          console.error("[scanner-mobile] scan failed", e);
        })
        .finally(() => {
          inFlightRef.current = false;
        });
    },
    [gate, push, vibrate],
  );

  const handleBarcode = useCallback(
    (result: BarcodeScanningResult) => {
      const data = result.data?.trim();
      if (!data) return;
      const now = Date.now();
      const prev = lastQrRef.current;
      if (prev && prev.data === data && now - prev.at < QR_SAME_COOLDOWN_MS) return;
      lastQrRef.current = { data, at: now };
      handlePresented({ medium: "qr", data });
    },
    [handlePresented],
  );

  const handleUid = useCallback(
    (uid: string) => {
      handlePresented({ medium: "nfc", uid });
    },
    [handlePresented],
  );

  const nfc = useNativeNfc(!manualOpen, handleUid);

  const submitManual = (raw: string): boolean => {
    const text = raw.trim();
    if (text.startsWith(QR_PREFIX_PORTAL) || text.startsWith(QR_PREFIX_EMAIL)) {
      handlePresented({ medium: "qr", data: text });
      return true;
    }
    const uid = normaliseUid(text);
    if (!uid) return false;
    handlePresented({ medium: "nfc", uid });
    return true;
  };

  const canNfc = nfc.status !== "unsupported";
  const idleHint = gate.perimeter
    ? canNfc
      ? nfc.continuous
        ? "Hold the pass QR inside the square, or tap a wristband on the back of this phone."
        : "Hold the pass QR inside the square, or tap Wristbands to read an NFC band."
      : "Hold the pass QR inside the square. For wristbands, type the number with 123."
    : canNfc
      ? nfc.continuous
        ? "Waiting for a wristband on the back of this phone."
        : "Tap Wristbands below to scan an attendee band."
      : "No NFC antenna on this device. Type a wristband number with 123.";

  return (
    <View style={[styles.root, { backgroundColor: palette.background }]}>
      {/* Top ~50%: Camera viewfinder (perimeter) or NFC Tap Target (interior, D-11). */}
      <View style={[styles.inputRegion, { borderBottomColor: palette.border }]}>
        {gate.perimeter ? (
          <PerimeterCamera
            permissionGranted={Boolean(permission?.granted)}
            paused={manualOpen}
            torch={torch}
            palette={palette}
            onToggleTorch={() => setTorch((t) => !t)}
            onRequestPermission={() => void requestPermission()}
            onBarcode={handleBarcode}
          />
        ) : (
          <InteriorTapTarget
            status={nfc.status}
            continuous={nfc.continuous}
            palette={palette}
            onTrigger={() => void nfc.start()}
          />
        )}
      </View>

      {/* Verdict panel */}
      <View style={styles.verdictRegion}>
        <VerdictPanel scan={shown} repeatNote={repeat} idleHint={idleHint} palette={palette} />
      </View>

      {/* Bottom thumb controls */}
      <View style={[styles.controlsRow, { borderTopColor: palette.border }]}>
        <Pressable
          onPress={() => setManualOpen(true)}
          style={({ pressed }) => [
            styles.controlBtn,
            { backgroundColor: pressed ? palette.muted : palette.background },
          ]}
        >
          <Text style={[styles.controlMono, { color: palette.foreground }]}>123</Text>
          <Text style={[styles.controlSub, { color: palette.mutedForeground }]}>Type number</Text>
        </Pressable>

        <Pressable
          disabled={nfc.status === "unsupported" || nfc.status === "checking"}
          onPress={() => {
            if (nfc.continuous && nfc.status === "listening") void nfc.stop();
            else void nfc.start();
          }}
          style={({ pressed }) => [
            styles.controlBtn,
            {
              borderLeftWidth: 1,
              borderLeftColor: palette.border,
              backgroundColor: pressed ? palette.muted : palette.background,
            },
          ]}
        >
          <View style={styles.nfcHeader}>
            <View
              style={[
                styles.nfcDot,
                {
                  backgroundColor:
                    nfc.status === "listening" || nfc.status === "scanning"
                      ? palette.success
                      : nfc.status === "disabled" || nfc.status === "error"
                        ? palette.warning
                        : palette.mutedForeground,
                },
              ]}
            />
            <Text style={[styles.controlTitle, { color: palette.foreground }]}>Wristbands</Text>
          </View>
          <Text style={[styles.controlSub, { color: palette.mutedForeground }]}>{NFC_LABEL[nfc.status]}</Text>
        </Pressable>
      </View>

      <ManualEntryModal
        visible={manualOpen}
        perimeter={gate.perimeter}
        palette={palette}
        onClose={() => setManualOpen(false)}
        onSubmit={submitManual}
      />
    </View>
  );
}

function PerimeterCamera({
  permissionGranted,
  paused,
  torch,
  palette,
  onToggleTorch,
  onRequestPermission,
  onBarcode,
}: {
  permissionGranted: boolean;
  paused: boolean;
  torch: boolean;
  palette: ScannerPalette;
  onToggleTorch: () => void;
  onRequestPermission: () => void;
  onBarcode: (r: BarcodeScanningResult) => void;
}) {
  if (!permissionGranted) {
    return (
      <View style={[styles.permissionBox, { backgroundColor: palette.background }]}>
        <Text style={[styles.permissionText, { color: palette.mutedForeground }]}>
          Camera access is needed to scan attendee QR passes at perimeter gates.
        </Text>
        <Pressable onPress={onRequestPermission} style={[styles.permissionBtn, { backgroundColor: palette.action }]}>
          <Text style={[styles.permissionBtnText, { color: palette.actionForeground }]}>Allow camera</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.cameraWrap}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={torch}
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={paused ? undefined : onBarcode}
      />
      <View pointerEvents="none" style={styles.reticleOverlay}>
        <View style={[styles.reticleBox, { borderColor: "rgba(250, 250, 250, 0.78)" }]} />
      </View>
      <Pressable
        onPress={onToggleTorch}
        style={[
          styles.torchBtn,
          {
            backgroundColor: "rgba(10, 10, 10, 0.72)",
            borderColor: torch ? palette.brand : "rgba(255, 255, 255, 0.25)",
          },
        ]}
      >
        <Text style={[styles.torchText, { color: torch ? palette.brand : "#FAFAFA" }]}>
          {torch ? "Torch on" : "Torch"}
        </Text>
      </Pressable>
    </View>
  );
}

function InteriorTapTarget({
  status,
  continuous,
  palette,
  onTrigger,
}: {
  status: NativeNfcStatus;
  continuous: boolean;
  palette: ScannerPalette;
  onTrigger: () => void;
}) {
  const active = status === "listening" || status === "scanning";
  return (
    <View style={[styles.tapTargetWrap, { backgroundColor: palette.background }]}>
      <Pressable
        disabled={status === "unsupported"}
        onPress={onTrigger}
        style={[
          styles.nfcSquare,
          {
            borderColor: active ? palette.brand : palette.border,
          },
        ]}
      >
        <Text style={[styles.nfcSquareText, { color: active ? palette.brand : palette.mutedForeground }]}>NFC</Text>
      </Pressable>
      <Text style={[styles.tapHint, { color: palette.mutedForeground }]}>
        {status === "unsupported"
          ? "This phone cannot read NFC wristbands. Use 123 to type a band UID."
          : status === "disabled"
            ? "NFC is turned off in Android settings. Enable NFC and tap again."
            : continuous
              ? active
                ? "Hold the wristband against the back of this phone."
                : "Tap the square above to resume wristband scanning."
              : status === "scanning"
                ? "Hold the wristband near the top edge of this phone…"
                : "Tap the square above to scan a wristband."}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  inputRegion: {
    flex: 5,
    borderBottomWidth: 1,
    overflow: "hidden",
  },
  verdictRegion: {
    flex: 4,
  },
  cameraWrap: {
    flex: 1,
    backgroundColor: "#000000",
  },
  reticleOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  reticleBox: {
    width: "62%",
    aspectRatio: 1,
    maxHeight: "76%",
    borderWidth: 1.5,
  },
  torchBtn: {
    position: "absolute",
    top: 10,
    right: 10,
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  torchText: {
    fontFamily: MONO_FONT,
    fontSize: 13,
    fontWeight: "600",
  },
  permissionBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 16,
  },
  permissionText: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
  },
  permissionBtn: {
    minHeight: 50,
    paddingHorizontal: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  permissionBtnText: {
    fontSize: 16,
    fontWeight: "600",
  },
  tapTargetWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 16,
  },
  nfcSquare: {
    width: 148,
    height: 148,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  nfcSquareText: {
    fontFamily: MONO_FONT,
    fontSize: 15,
    letterSpacing: 2,
    fontWeight: "600",
  },
  tapHint: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
    maxWidth: 300,
  },
  controlsRow: {
    flexDirection: "row",
    borderTopWidth: 1,
  },
  controlBtn: {
    flex: 1,
    minHeight: 62,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  controlMono: {
    fontFamily: MONO_FONT,
    fontSize: 18,
    fontWeight: "600",
  },
  controlTitle: {
    fontSize: 15,
    fontWeight: "500",
  },
  controlSub: {
    marginTop: 2,
    fontSize: 12,
  },
  nfcHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  nfcDot: {
    width: 7,
    height: 7,
  },
});
