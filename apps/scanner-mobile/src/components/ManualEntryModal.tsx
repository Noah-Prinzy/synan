/**
 * Manual entry modal (`123`): fallback for damaged wristbands or unscannable QR codes.
 */
import React, { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { MONO_FONT, type ScannerPalette } from "../theme/tokens";

export function ManualEntryModal({
  visible,
  perimeter,
  palette,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  perimeter: boolean;
  palette: ScannerPalette;
  onClose: () => void;
  onSubmit: (value: string) => boolean;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = () => {
    const ok = onSubmit(value);
    if (!ok) {
      setError(perimeter ? "Enter an 8–32 hex wristband UID or a full Synan pass code." : "Enter an 8–32 hex wristband UID.");
      return;
    }
    setValue("");
    setError(null);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={[styles.backdrop, { backgroundColor: palette.scrim }]}>
        <View style={[styles.sheet, { backgroundColor: palette.card, borderColor: palette.border }]}>
          <View style={[styles.header, { borderBottomColor: palette.border }]}>
            <Text style={[styles.title, { color: palette.foreground }]}>Type a wristband or pass</Text>
            <Pressable onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close">
              <Text style={[styles.closeText, { color: palette.mutedForeground }]}>✕</Text>
            </Pressable>
          </View>

          <View style={styles.body}>
            <Text style={[styles.hint, { color: palette.mutedForeground }]}>
              {perimeter ? "Enter a wristband hex UID (e.g. 04A29F31C7D0E2) or paste a signed pass code." : "Interior gate: enter a wristband hex UID."}
            </Text>
            <TextInput
              value={value}
              onChangeText={(t) => {
                setValue(t);
                setError(null);
              }}
              placeholder="04A29F31C7D0E2"
              placeholderTextColor={palette.mutedForeground}
              autoCapitalize="characters"
              autoCorrect={false}
              autoFocus
              returnKeyType="go"
              onSubmitEditing={handleSubmit}
              style={[
                styles.input,
                {
                  color: palette.foreground,
                  backgroundColor: palette.background,
                  borderColor: error ? palette.destructive : palette.input,
                },
              ]}
            />
            {error ? <Text style={[styles.error, { color: palette.destructive }]}>{error}</Text> : null}

            <View style={styles.actions}>
              <Pressable onPress={onClose} style={[styles.btn, { borderColor: palette.border }]}>
                <Text style={[styles.btnText, { color: palette.foreground }]}>Cancel</Text>
              </Pressable>
              <Pressable onPress={handleSubmit} style={[styles.btn, { backgroundColor: palette.action, borderColor: palette.action }]}>
                <Text style={[styles.btnText, { color: palette.actionForeground, fontWeight: "600" }]}>Check pass</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheet: {
    borderTopWidth: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 18,
    fontWeight: "600",
  },
  closeBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  closeText: {
    fontFamily: MONO_FONT,
    fontSize: 18,
  },
  body: {
    padding: 18,
  },
  hint: {
    fontSize: 14,
    lineHeight: 20,
  },
  input: {
    marginTop: 12,
    minHeight: 54,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontFamily: MONO_FONT,
    fontSize: 17,
  },
  error: {
    marginTop: 8,
    fontSize: 14,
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
