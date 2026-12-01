import React, { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import * as Haptics from "expo-haptics";
import type { MyCredential } from "@synan/contracts/rest";
import { ActionButton, NoticeBanner, TonalPanel } from "../components/Primitives";
import { AttendeeApiError, type AttendeeApiClient } from "../data/api-client";
import { readWristbandUidOnce } from "../data/nfc";
import { MONO_FONT, type AttendeePalette } from "../theme/tokens";

const DESK_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;

interface PairBandScreenProps {
  palette: AttendeePalette;
  api: AttendeeApiClient;
  credential: MyCredential;
  onPaired: (updated: MyCredential) => void;
  onClose: () => void;
}

export function PairBandScreen({ palette, api, credential, onPaired, onClose }: PairBandScreenProps) {
  const [deskCode, setDeskCode] = useState("");
  const [busy, setBusy] = useState<"nfc" | "code" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const mapBindError = (err: unknown): string => {
    if (err instanceof AttendeeApiError) {
      if (err.code === "CONFLICT") return "That wristband is already paired to another attendee. Ask the desk for a fresh band.";
      if (err.code === "VALIDATION_FAILED" || err.code === "NOT_FOUND") {
        return "Wristband or code not recognised for this event. Check the code and try again.";
      }
      return err.message;
    }
    return "Could not pair the wristband right now. Check your connection and try again.";
  };

  const handleNfcPair = async () => {
    if (busy) return;
    setBusy("nfc");
    setError(null);
    setInfo("Hold your wristband flat against the back of your phone…");
    try {
      const read = await readWristbandUidOnce();
      if (!read.ok) {
        setInfo(null);
        if (read.reason !== "cancelled") setError(read.message);
        return;
      }
      setInfo("Wristband detected. Binding to your pass…");
      const updated = await api.bindCredential(credential.event_id, { via: "nfc", uid: read.uid });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      onPaired(updated);
    } catch (err) {
      setInfo(null);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
      setError(mapBindError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleDeskCodePair = async () => {
    if (busy) return;
    const cleaned = deskCode.trim().toUpperCase().replace(/\s+/g, "");
    if (!DESK_CODE_RE.test(cleaned)) {
      setError("Enter the 6-character code from the registration desk (letters & digits, excluding I, O, 0, 1).");
      return;
    }
    setBusy("code");
    setError(null);
    setInfo(null);
    try {
      const updated = await api.bindCredential(credential.event_id, { via: "desk_code", code: cleaned });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      onPaired(updated);
    } catch (err) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
      setError(mapBindError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ padding: 20, gap: 18, paddingBottom: 36 }}
    >
      <View style={{ gap: 6 }}>
        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
          PAIR WRISTBAND · {credential.event?.title?.toUpperCase() ?? "EVENT"}
        </Text>
        <Text style={{ color: palette.foreground, fontSize: 26, fontWeight: "700", letterSpacing: -0.4 }}>
          Bind your NFC band.
        </Text>
        <Text style={{ color: palette.mutedForeground, fontSize: 16, lineHeight: 23 }}>
          Tap the wristband on the back of your phone (Android &amp; iOS NFC), or enter the 6-character code read out at the desk.
        </Text>
      </View>

      {error ? <NoticeBanner palette={palette} tone="error" text={error} /> : null}
      {info ? <NoticeBanner palette={palette} tone="info" text={info} /> : null}

      <TonalPanel palette={palette} padding={20}>
        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
          OPTION 1 · TAP WRISTBAND
        </Text>
        <Text style={{ color: palette.foreground, fontSize: 15, lineHeight: 22 }}>
          Press below, then hold your NFC wristband near the top/back edge of your phone until it vibrates.
        </Text>
        <ActionButton
          palette={palette}
          label={busy === "nfc" ? "Waiting for wristband…" : "Tap NFC wristband"}
          loading={busy === "nfc"}
          disabled={busy !== null && busy !== "nfc"}
          onPress={() => void handleNfcPair()}
        />
      </TonalPanel>

      <TonalPanel palette={palette} padding={20}>
        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
          OPTION 2 · DESK CODE
        </Text>
        <TextInput
          value={deskCode}
          onChangeText={(t) => {
            setDeskCode(t.toUpperCase());
            if (error) setError(null);
          }}
          placeholder="e.g. K7M4P9"
          placeholderTextColor={palette.mutedForeground}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={6}
          style={{
            minHeight: 48,
            paddingHorizontal: 12,
            backgroundColor: palette.background,
            color: palette.foreground,
            borderBottomWidth: 2,
            borderBottomColor: palette.fieldRule,
            fontFamily: MONO_FONT,
            fontSize: 20,
            letterSpacing: 4,
          }}
        />
        <ActionButton
          palette={palette}
          label="Bind with desk code"
          variant="secondary"
          loading={busy === "code"}
          disabled={busy !== null && busy !== "code"}
          onPress={() => void handleDeskCodePair()}
        />
      </TonalPanel>

      <ActionButton palette={palette} label="Back to pass" variant="secondary" onPress={onClose} />
    </ScrollView>
  );
}
