/**
 * Staff Sign In + Invite Activation + Server URL setup.
 */
import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { ERROR_COPY } from "@synan/contracts/copy";
import { ApiFailure } from "@synan/scanner-core/client";
import { mobileClient, mobileRuntime, setApiOrigin, useScannerState } from "../store/scanner-store";
import { MONO_FONT, type ScannerPalette } from "../theme/tokens";

export function SignInScreen({ ended, palette }: { ended: boolean; palette: ScannerPalette }) {
  const { apiOrigin } = useScannerState();
  const [serverInput, setServerInput] = useState(apiOrigin);
  const [showServer, setShowServer] = useState(!apiOrigin);
  const [mode, setMode] = useState<"signin" | "activate">("signin");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [activateInfo, setActivateInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const ensureServer = (): boolean => {
    const trimmed = serverInput.trim();
    if (!/^https?:\/\/.+/.test(trimmed)) {
      setShowServer(true);
      setError("Enter the server URL starting with https:// (or http:// on local Wi-Fi).");
      return false;
    }
    if (trimmed !== apiOrigin) setApiOrigin(trimmed);
    return true;
  };

  const handleSignIn = async () => {
    if (!ensureServer()) return;
    if (!email.trim() || !password) {
      setError(ERROR_COPY.VALIDATION_FAILED.message);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await mobileRuntime.signIn(email.trim(), password);
      setPassword("");
    } catch (e) {
      setError(
        e instanceof ApiFailure
          ? e.kind === "network"
            ? "No connection to the server. Check the server URL and try again."
            : e.code
              ? (ERROR_COPY[e.code]?.message ?? e.message)
              : e.message
          : ERROR_COPY.INTERNAL.message,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleActivate = async () => {
    if (!ensureServer()) return;
    if (!token.trim() || password.length < 12) {
      setError("Paste your invitation token and choose a password (at least 12 characters).");
      return;
    }
    setBusy(true);
    setError(null);
    setActivateInfo(null);
    try {
      const check = await mobileClient.call("checkActivation", { body: { token: token.trim() } }, { auth: false });
      if (check.state !== "valid") {
        setError("This invitation link is no longer valid. Ask your supervisor for a new one.");
        return;
      }
      await mobileClient.call("activateStaff", { body: { token: token.trim(), password } }, { auth: false });
      setActivateInfo("Account activated. Sign in with your email and new password.");
      setMode("signin");
      setToken("");
      setPassword("");
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : ERROR_COPY.INTERNAL.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1, backgroundColor: palette.background }}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        {ended ? (
          <View style={[styles.banner, { borderColor: palette.border }]}>
            <Text style={[styles.bannerText, { color: palette.foreground }]}>Shift ended. Hand this device to your supervisor.</Text>
          </View>
        ) : null}

        <Text style={[styles.kicker, { color: palette.mutedForeground }]}>SYNAN GATE SCANNER</Text>
        <Text style={[styles.title, { color: palette.foreground }]}>{mode === "signin" ? "Sign in" : "Activate staff invite"}</Text>
        <Text style={[styles.subtitle, { color: palette.mutedForeground }]}>
          {mode === "signin" ? "Use your gate staff account." : "Set your password using the token from your supervisor."}
        </Text>

        <View style={[styles.serverRow, { borderColor: palette.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: palette.mutedForeground }]}>SERVER</Text>
            <Text style={[styles.serverValue, { color: apiOrigin ? palette.foreground : palette.warning }]} numberOfLines={1}>
              {apiOrigin || "Not configured"}
            </Text>
          </View>
          <Pressable onPress={() => setShowServer((v) => !v)} style={[styles.smallBtn, { borderColor: palette.border }]}>
            <Text style={[styles.smallBtnText, { color: palette.foreground }]}>{showServer ? "Hide" : "Change"}</Text>
          </Pressable>
        </View>

        {showServer ? (
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: palette.mutedForeground }]}>API URL</Text>
            <TextInput
              value={serverInput}
              onChangeText={(t) => {
                setServerInput(t);
                setError(null);
              }}
              placeholder="https://34.x.x.x.sslip.io"
              placeholderTextColor={palette.mutedForeground}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={[styles.input, { color: palette.foreground, borderColor: palette.input, fontFamily: MONO_FONT }]}
            />
          </View>
        ) : null}

        {activateInfo ? (
          <View style={[styles.banner, { borderColor: palette.success, marginTop: 14 }]}>
            <Text style={[styles.bannerText, { color: palette.success }]}>{activateInfo}</Text>
          </View>
        ) : null}

        {mode === "signin" ? (
          <>
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: palette.mutedForeground }]}>Email</Text>
              <TextInput
                value={email}
                onChangeText={(t) => {
                  setEmail(t);
                  setError(null);
                }}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                placeholder="staff@synan.ug"
                placeholderTextColor={palette.mutedForeground}
                style={[styles.input, { color: palette.foreground, borderColor: palette.input }]}
              />
            </View>
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: palette.mutedForeground }]}>Password</Text>
              <TextInput
                value={password}
                onChangeText={(t) => {
                  setPassword(t);
                  setError(null);
                }}
                secureTextEntry
                autoComplete="current-password"
                returnKeyType="go"
                onSubmitEditing={() => void handleSignIn()}
                style={[styles.input, { color: palette.foreground, borderColor: error ? palette.destructive : palette.input }]}
              />
            </View>
          </>
        ) : (
          <>
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: palette.mutedForeground }]}>Invite token</Text>
              <TextInput
                value={token}
                onChangeText={(t) => {
                  setToken(t);
                  setError(null);
                }}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Paste activation token"
                placeholderTextColor={palette.mutedForeground}
                style={[styles.input, { color: palette.foreground, borderColor: palette.input, fontFamily: MONO_FONT }]}
              />
            </View>
            <View style={styles.fieldGroup}>
              <Text style={[styles.label, { color: palette.mutedForeground }]}>New password (12+ characters)</Text>
              <TextInput
                value={password}
                onChangeText={(t) => {
                  setPassword(t);
                  setError(null);
                }}
                secureTextEntry
                returnKeyType="go"
                onSubmitEditing={() => void handleActivate()}
                style={[styles.input, { color: palette.foreground, borderColor: palette.input }]}
              />
            </View>
          </>
        )}

        {error ? <Text style={[styles.error, { color: palette.destructive }]}>{error}</Text> : null}

        <Pressable
          disabled={busy}
          onPress={() => void (mode === "signin" ? handleSignIn() : handleActivate())}
          style={[styles.primaryBtn, { backgroundColor: palette.action, opacity: busy ? 0.7 : 1 }]}
        >
          <Text style={[styles.primaryBtnText, { color: palette.actionForeground }]}>
            {busy ? (mode === "signin" ? "Signing in…" : "Activating…") : mode === "signin" ? "Sign in" : "Activate account"}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            setMode((m) => (m === "signin" ? "activate" : "signin"));
            setError(null);
          }}
          style={[styles.linkBtn, { borderColor: palette.border }]}
        >
          <Text style={[styles.linkBtnText, { color: palette.mutedForeground }]}>
            {mode === "signin" ? "Have a staff invite token? Activate here" : "Back to sign in"}
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    paddingHorizontal: 18,
    paddingTop: 28,
    paddingBottom: 32,
  },
  banner: {
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 18,
  },
  bannerText: {
    fontSize: 15,
  },
  kicker: {
    fontFamily: MONO_FONT,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  title: {
    marginTop: 6,
    fontSize: 28,
    fontWeight: "600",
  },
  subtitle: {
    marginTop: 6,
    fontSize: 15,
  },
  serverRow: {
    marginTop: 18,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  serverValue: {
    marginTop: 2,
    fontFamily: MONO_FONT,
    fontSize: 13,
  },
  smallBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  smallBtnText: {
    fontSize: 13,
  },
  fieldGroup: {
    marginTop: 16,
  },
  label: {
    fontSize: 13,
    fontWeight: "500",
  },
  input: {
    marginTop: 6,
    minHeight: 54,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  error: {
    marginTop: 12,
    fontSize: 14,
    lineHeight: 20,
  },
  primaryBtn: {
    marginTop: 22,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    fontSize: 17,
    fontWeight: "600",
  },
  linkBtn: {
    marginTop: 14,
    minHeight: 48,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  linkBtnText: {
    fontSize: 14,
  },
});
