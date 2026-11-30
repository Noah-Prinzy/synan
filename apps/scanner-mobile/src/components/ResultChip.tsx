import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { SCAN_RESULT_COPY } from "@synan/contracts/copy";
import type { ScanResult } from "@synan/contracts/enums";
import { MONO_FONT, toneColor, TONE_GLYPH, type ScannerPalette } from "../theme/tokens";

export function ResultChip({ result, palette }: { result: ScanResult; palette: ScannerPalette }) {
  const copy = SCAN_RESULT_COPY[result];
  const color = toneColor(palette, copy.tone);
  return (
    <View style={[styles.chip, { borderColor: color }]}>
      <Text style={[styles.text, { color }]} numberOfLines={1}>
        {TONE_GLYPH[copy.tone]} {copy.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 2,
    alignSelf: "flex-start",
  },
  text: {
    fontFamily: MONO_FONT,
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
});
