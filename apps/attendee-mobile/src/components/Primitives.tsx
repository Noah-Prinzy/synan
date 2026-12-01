import React, { type ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { MONO_FONT, type AttendeePalette } from "../theme/tokens";

export function ActionButton({
  palette,
  label,
  onPress,
  variant = "primary",
  disabled = false,
  loading = false,
}: {
  palette: AttendeePalette;
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "destructive";
  disabled?: boolean;
  loading?: boolean;
}) {
  const bg =
    variant === "primary"
      ? palette.action
      : variant === "destructive"
        ? palette.destructiveTint
        : palette.muted;
  const fg =
    variant === "primary"
      ? palette.actionForeground
      : variant === "destructive"
        ? palette.destructive
        : palette.foreground;
  const inactive = disabled || loading;

  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => ({
        minHeight: 48,
        paddingHorizontal: 18,
        paddingVertical: 12,
        backgroundColor: bg,
        alignItems: "center",
        justifyContent: "center",
        flexDirection: "row",
        gap: 8,
        opacity: inactive ? 0.5 : pressed ? 0.82 : 1,
      })}
    >
      {loading ? <ActivityIndicator size="small" color={fg} /> : null}
      <Text style={{ color: fg, fontSize: 15, fontWeight: "600", letterSpacing: 0.2 }}>{label}</Text>
    </Pressable>
  );
}

export function StatusPill({
  glyph,
  label,
  color,
  tint,
}: {
  glyph: string;
  label: string;
  color: string;
  tint: string;
}) {
  return (
    <View
      style={{
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 5,
        backgroundColor: tint,
      }}
    >
      <Text style={{ color, fontSize: 12, fontWeight: "700", fontFamily: MONO_FONT }}>{glyph}</Text>
      <Text style={{ color, fontSize: 12, fontWeight: "700", letterSpacing: 0.8, fontFamily: MONO_FONT }}>{label}</Text>
    </View>
  );
}

export function NoticeBanner({
  palette,
  tone,
  text,
  actionLabel,
  onAction,
}: {
  palette: AttendeePalette;
  tone: "info" | "warning" | "error" | "success";
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const color =
    tone === "error"
      ? palette.destructive
      : tone === "warning"
        ? palette.warning
        : tone === "success"
          ? palette.success
          : palette.brand;
  const bg =
    tone === "error"
      ? palette.destructiveTint
      : tone === "warning"
        ? palette.warningTint
        : tone === "success"
          ? palette.successTint
          : palette.surface;

  return (
    <View style={{ backgroundColor: bg, padding: 14, gap: 8 }}>
      <Text selectable style={{ color: tone === "info" ? palette.foreground : color, fontSize: 14, lineHeight: 20 }}>
        {text}
      </Text>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="button" style={{ alignSelf: "flex-start", paddingVertical: 4 }}>
          <Text style={{ color, fontSize: 14, fontWeight: "600" }}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function TonalPanel({
  palette,
  children,
  padding = 18,
}: {
  palette: AttendeePalette;
  children: ReactNode;
  padding?: number;
}) {
  return <View style={{ backgroundColor: palette.surface, padding, gap: 12 }}>{children}</View>;
}

export function LoadingBlock({ palette, label }: { palette: AttendeePalette; label: string }) {
  return (
    <View style={{ paddingVertical: 48, alignItems: "center", justifyContent: "center", gap: 12 }}>
      <ActivityIndicator color={palette.brand} />
      <Text style={{ color: palette.mutedForeground, fontSize: 15 }}>{label}</Text>
    </View>
  );
}

export function EmptyBlock({
  palette,
  title,
  body,
  actionLabel,
  onAction,
}: {
  palette: AttendeePalette;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={{ paddingVertical: 28, gap: 12 }}>
      <Text style={{ color: palette.foreground, fontSize: 22, fontWeight: "700", letterSpacing: -0.3 }}>{title}</Text>
      <Text style={{ color: palette.mutedForeground, fontSize: 16, lineHeight: 23 }}>{body}</Text>
      {actionLabel && onAction ? (
        <View style={{ paddingTop: 6 }}>
          <ActionButton palette={palette} label={actionLabel} onPress={onAction} />
        </View>
      ) : null}
    </View>
  );
}
