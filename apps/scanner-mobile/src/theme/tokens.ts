/**
 * Synan Gate Scanner design tokens for React Native (`StyleSheet`).
 * Mirrors `packages/ui/src/styles/theme.css` + `scanner-lines.css` (docs/05 §3):
 * square corners (`radius: 0`), 1 px hairlines, brand thread at top edge, high-contrast signals.
 */
import { Platform } from "react-native";
import type { GateTone } from "@synan/contracts/enums";

export type ThemeMode = "dark" | "light" | "system";

export interface ScannerPalette {
  mode: "dark" | "light";
  background: string;
  foreground: string;
  card: string;
  muted: string;
  mutedForeground: string;
  border: string;
  input: string;
  brand: string;
  brandThread: string;
  action: string;
  actionForeground: string;
  success: string;
  warning: string;
  destructive: string;
  scrim: string;
}

export const DARK_PALETTE: ScannerPalette = {
  mode: "dark",
  background: "#0A0A0A",
  foreground: "#FAFAFA",
  card: "#171717",
  muted: "#262626",
  mutedForeground: "#A1A1A1",
  border: "rgba(255, 255, 255, 0.12)",
  input: "rgba(255, 255, 255, 0.18)",
  brand: "#8AB4FF",
  brandThread: "rgba(138, 180, 255, 0.55)",
  action: "#FAFAFA",
  actionForeground: "#0A0A0A",
  success: "#43C07A",
  warning: "#E7B643",
  destructive: "#FF6467",
  scrim: "rgba(0, 0, 0, 0.72)",
};

export const LIGHT_PALETTE: ScannerPalette = {
  mode: "light",
  background: "#F7F5F0",
  foreground: "#121110",
  card: "#FFFFFF",
  muted: "#EAE7DF",
  mutedForeground: "#63605B",
  border: "rgba(18, 17, 16, 0.14)",
  input: "rgba(18, 17, 16, 0.24)",
  brand: "#2F62D9",
  brandThread: "rgba(47, 98, 217, 0.55)",
  action: "#121110",
  actionForeground: "#F7F5F0",
  success: "#16794B",
  warning: "#9A6300",
  destructive: "#C0292E",
  scrim: "rgba(18, 17, 16, 0.55)",
};

export function resolvePalette(mode: ThemeMode, systemScheme: "light" | "dark" | null | undefined): ScannerPalette {
  const effective = mode === "system" ? (systemScheme === "light" ? "light" : "dark") : mode;
  return effective === "light" ? LIGHT_PALETTE : DARK_PALETTE;
}

export function toneColor(palette: ScannerPalette, tone: GateTone): string {
  switch (tone) {
    case "green":
      return palette.success;
    case "amber":
      return palette.warning;
    case "red":
      return palette.destructive;
    default:
      return palette.mutedForeground;
  }
}

export const TONE_GLYPH: Record<GateTone, string> = {
  green: "✓",
  amber: "!",
  red: "✕",
  none: "·",
};

export const TIER_LABEL = {
  VIP: "VIP",
  ORDINARY: "Ordinary",
  PRIVATE_INVITE: "Private Invitation",
  PUBLIC: "Public",
} as const;

export const MONO_FONT = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "monospace",
});
