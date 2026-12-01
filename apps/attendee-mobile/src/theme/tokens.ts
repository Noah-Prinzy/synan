/**
 * Synan Attendee design tokens for React Native (`StyleSheet`).
 * Follows docs/05-design-system.md (D-24 & D-37): neutral dark/light ground, square corners
 * (`borderRadius: 0`), tonal surfaces instead of ruled hairlines, Daybreak blue strictly as
 * accent (never button/card fill), and ink primary actions.
 */

export type ThemeMode = "system" | "dark" | "light";

export type PassDisplayState = "READY" | "NOT YET BOUND" | "UNDER REVIEW" | "REVOKED" | "REPLACED";

export interface AttendeePalette {
  mode: "dark" | "light";
  background: string;
  foreground: string;
  surface: string;
  muted: string;
  mutedForeground: string;
  brand: string;
  action: string;
  actionForeground: string;
  success: string;
  successTint: string;
  warning: string;
  warningTint: string;
  destructive: string;
  destructiveTint: string;
  fieldRule: string;
  scrim: string;
}

export const DARK_PALETTE: AttendeePalette = {
  mode: "dark",
  background: "#0A0A0A",
  foreground: "#FAFAFA",
  surface: "#171717",
  muted: "#262626",
  mutedForeground: "#A1A1A1",
  brand: "#8AB4FF",
  action: "#FAFAFA",
  actionForeground: "#0A0A0A",
  success: "#43C07A",
  successTint: "rgba(67, 192, 122, 0.14)",
  warning: "#E7B643",
  warningTint: "rgba(231, 182, 67, 0.14)",
  destructive: "#FF6467",
  destructiveTint: "rgba(255, 100, 103, 0.14)",
  fieldRule: "rgba(250, 250, 250, 0.24)",
  scrim: "rgba(0, 0, 0, 0.72)",
};

export const LIGHT_PALETTE: AttendeePalette = {
  mode: "light",
  background: "#F7F5F0",
  foreground: "#121110",
  surface: "#FFFFFF",
  muted: "#E9E6DF",
  mutedForeground: "#5E5A52",
  brand: "#2F62D9",
  action: "#121110",
  actionForeground: "#F7F5F0",
  success: "#18753F",
  successTint: "rgba(24, 117, 63, 0.11)",
  warning: "#8A5A00",
  warningTint: "rgba(138, 90, 0, 0.11)",
  destructive: "#C0292E",
  destructiveTint: "rgba(192, 41, 46, 0.11)",
  fieldRule: "rgba(18, 17, 16, 0.24)",
  scrim: "rgba(18, 17, 16, 0.55)",
};

export function resolvePalette(mode: ThemeMode, systemScheme: "light" | "dark" | null | undefined): AttendeePalette {
  const effective = mode === "system" ? (systemScheme === "light" ? "light" : "dark") : mode;
  return effective === "light" ? LIGHT_PALETTE : DARK_PALETTE;
}

export function passStateStyle(palette: AttendeePalette, state: PassDisplayState): { color: string; tint: string; glyph: string } {
  switch (state) {
    case "READY":
      return { color: palette.success, tint: palette.successTint, glyph: "✓" };
    case "NOT YET BOUND":
    case "UNDER REVIEW":
      return { color: palette.warning, tint: palette.warningTint, glyph: "!" };
    case "REVOKED":
    case "REPLACED":
      return { color: palette.destructive, tint: palette.destructiveTint, glyph: "✕" };
  }
}

export const TIER_LABEL = {
  VIP: "VIP",
  ORDINARY: "Ordinary",
  PRIVATE_INVITE: "Private Invitation",
  PUBLIC: "Public",
} as const;

export const MONO_FONT = process.env.EXPO_OS === "ios" ? "Menlo" : "monospace";
