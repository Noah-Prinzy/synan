import React, { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import * as Haptics from "expo-haptics";
import { ActionButton, NoticeBanner, TonalPanel } from "../components/Primitives";
import type { AttendeeApiClient } from "../data/api-client";
import { extractSignInToken, normalizeApiOrigin } from "../data/deep-link";
import type { StoredAttendeeSession } from "../data/storage";
import { MONO_FONT, type AttendeePalette } from "../theme/tokens";

interface SignInScreenProps {
  palette: AttendeePalette;
  api: AttendeeApiClient;
  apiOrigin: string;
  onChangeApiOrigin: (next: string) => void;
  onSignedIn: (session: StoredAttendeeSession) => void;
  onCancel?: () => void;
}

export function SignInScreen({ palette, api, apiOrigin, onChangeApiOrigin, onSignedIn, onCancel }: SignInScreenProps) {
  const [email, setEmail] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [serverInput, setServerInput] = useState(apiOrigin);
  const [showServer, setShowServer] = useState(!apiOrigin);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState<"send" | "verify" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const commitServer = () => {
    const cleaned = normalizeApiOrigin(serverInput);
    if (cleaned !== apiOrigin) onChangeApiOrigin(cleaned);
    return cleaned;
  };

  const handleRequestLink = async () => {
    if (busy) return;
    const origin = commitServer();
    if (!origin) {
      setError("Enter the Synan API server URL first.");
      setShowServer(true);
      return;
    }
    const addr = email.trim();
    if (!addr.includes("@")) {
      setError("Enter the email address you registered with.");
      return;
    }
    setBusy("send");
    setError(null);
    try {
      await api.requestEmailLink(addr, "/pass");
      setSentTo(addr);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send a sign-in link.");
    } finally {
      setBusy(null);
    }
  };

  const handleVerifyToken = async () => {
    if (busy) return;
    const origin = commitServer();
    if (!origin) {
      setError("Enter the Synan API server URL first.");
      setShowServer(true);
      return;
    }
    const token = extractSignInToken(tokenInput);
    if (!token) {
      setError("Paste the full sign-in link from your email (or the token after #t=).");
      return;
    }
    setBusy("verify");
    setError(null);
    try {
      const session = await api.verifyEmailLink(token);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      onSignedIn(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : "That sign-in link is invalid or has expired.");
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
          SIGN IN · PASSWORDLESS
        </Text>
        <Text style={{ color: palette.foreground, fontSize: 28, fontWeight: "700", letterSpacing: -0.5 }}>
          Open your pass.
        </Text>
        <Text style={{ color: palette.mutedForeground, fontSize: 16, lineHeight: 23 }}>
          We email a single-use link to your address. Tap the link on this phone (or paste it below) to sign in.
        </Text>
      </View>

      {error ? <NoticeBanner palette={palette} tone="error" text={error} /> : null}
      {sentTo ? (
        <NoticeBanner
          palette={palette}
          tone="success"
          text={`Sign-in link sent to ${sentTo}. Open it on this phone to sign in automatically, or paste the link below.`}
        />
      ) : null}

      <TonalPanel palette={palette} padding={20}>
        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
          1 · REQUEST MAGIC LINK
        </Text>
        <TextInput
          value={email}
          onChangeText={(v) => {
            setEmail(v);
            if (error) setError(null);
          }}
          placeholder="you@example.com"
          placeholderTextColor={palette.mutedForeground}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          style={{
            minHeight: 48,
            paddingHorizontal: 12,
            backgroundColor: palette.background,
            color: palette.foreground,
            borderBottomWidth: 2,
            borderBottomColor: palette.fieldRule,
            fontSize: 16,
          }}
        />
        <ActionButton
          palette={palette}
          label={sentTo ? "Send another sign-in link" : "Email me a sign-in link"}
          loading={busy === "send"}
          disabled={busy !== null && busy !== "send"}
          onPress={() => void handleRequestLink()}
        />
      </TonalPanel>

      <TonalPanel palette={palette} padding={20}>
        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
          2 · PASTE LINK OR TOKEN (OPTIONAL)
        </Text>
        <TextInput
          value={tokenInput}
          onChangeText={(v) => {
            setTokenInput(v);
            if (error) setError(null);
          }}
          placeholder="Paste https://synan.vercel.app/#t=… or token"
          placeholderTextColor={palette.mutedForeground}
          autoCapitalize="none"
          autoCorrect={false}
          style={{
            minHeight: 48,
            paddingHorizontal: 12,
            backgroundColor: palette.background,
            color: palette.foreground,
            borderBottomWidth: 2,
            borderBottomColor: palette.fieldRule,
            fontFamily: MONO_FONT,
            fontSize: 13,
          }}
        />
        <ActionButton
          palette={palette}
          label="Sign in with link"
          variant="secondary"
          loading={busy === "verify"}
          disabled={busy !== null && busy !== "verify"}
          onPress={() => void handleVerifyToken()}
        />
      </TonalPanel>

      {showServer ? (
        <TonalPanel palette={palette} padding={18}>
          <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: MONO_FONT, letterSpacing: 0.8 }}>
            SYNAN API SERVER
          </Text>
          <TextInput
            value={serverInput}
            onChangeText={setServerInput}
            onBlur={commitServer}
            placeholder="https://35-209-160-205.sslip.io"
            placeholderTextColor={palette.mutedForeground}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={{
              minHeight: 44,
              paddingHorizontal: 12,
              backgroundColor: palette.background,
              color: palette.foreground,
              borderBottomWidth: 2,
              borderBottomColor: palette.fieldRule,
              fontFamily: MONO_FONT,
              fontSize: 13,
            }}
          />
        </TonalPanel>
      ) : (
        <ActionButton
          palette={palette}
          label={`Server: ${apiOrigin || "Not set"} (change)`}
          variant="secondary"
          onPress={() => setShowServer(true)}
        />
      )}

      {onCancel ? <ActionButton palette={palette} label="Cancel" variant="secondary" onPress={onCancel} /> : null}
    </ScrollView>
  );
}
