import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, useColorScheme, View } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { MyCredential } from "@synan/contracts/rest";
import { LoadingBlock, NoticeBanner } from "./components/Primitives";
import { AttendeeApiClient } from "./data/api-client";
import { extractSignInToken, normalizeApiOrigin } from "./data/deep-link";
import {
  openExpoSessionStore,
  openExpoSqliteCache,
  type SqliteAttendeeCache,
  type StoredAttendeeSession,
} from "./data/storage";
import { AccountScreen } from "./screens/AccountScreen";
import { EventsScreen } from "./screens/EventsScreen";
import { PairBandScreen } from "./screens/PairBandScreen";
import { PassScreen } from "./screens/PassScreen";
import { RoomsScreen } from "./screens/RoomsScreen";
import { SignInScreen } from "./screens/SignInScreen";
import { MONO_FONT, resolvePalette, type ThemeMode } from "./theme/tokens";

type TabKey = "pass" | "rooms" | "events" | "account";

const DEFAULT_API_URL = normalizeApiOrigin(
  (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ?? process.env.EXPO_PUBLIC_API_URL ?? "",
);

function AttendeeAppInner() {
  const systemScheme = useColorScheme();
  const [hydrated, setHydrated] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>("system");
  const [apiOrigin, setApiOrigin] = useState(DEFAULT_API_URL);
  const [session, setSession] = useState<StoredAttendeeSession | null>(null);
  const [online, setOnline] = useState(true);
  const [tab, setTab] = useState<TabKey>("pass");
  const [showSignIn, setShowSignIn] = useState(false);
  const [pairingCredential, setPairingCredential] = useState<MyCredential | null>(null);
  const [pairedUpdate, setPairedUpdate] = useState<MyCredential | null>(null);
  const [activeEventId, setActiveEventId] = useState<string | null>(null);
  const [activeEventSlug, setActiveEventSlug] = useState<string | null>(null);
  const [linkStatus, setLinkStatus] = useState<{ tone: "info" | "success" | "error"; text: string } | null>(null);

  const cacheRef = useRef<SqliteAttendeeCache | null>(null);
  const apiRef = useRef<AttendeeApiClient | null>(null);
  const originRef = useRef(apiOrigin);
  originRef.current = apiOrigin;

  const palette = useMemo(() => resolvePalette(themeMode, systemScheme), [themeMode, systemScheme]);

  // Hydrate SQLite cache, saved preferences, and SecureStore session before rendering tabs.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const [cache, sessionStore] = await Promise.all([openExpoSqliteCache(), openExpoSessionStore()]);
      const [savedTheme, savedOrigin] = await Promise.all([cache.getTheme(), cache.getApiOrigin()]);
      const resolvedOrigin = savedOrigin || DEFAULT_API_URL;
      originRef.current = resolvedOrigin;

      const api = new AttendeeApiClient({
        getOrigin: () => originRef.current,
        sessionStore,
        onSignedOut: () => {
          setSession(null);
          void cache.clearPersonCache();
        },
      });
      const existing = await api.hydrate();
      const cachedPass = existing ? await cache.getPass() : null;

      if (!alive) return;
      cacheRef.current = cache;
      apiRef.current = api;
      setThemeMode(savedTheme);
      setApiOrigin(resolvedOrigin);
      setSession(existing);
      if (cachedPass) {
        setActiveEventId(cachedPass.event_id);
        setActiveEventSlug(cachedPass.event?.slug ?? null);
      }
      setHydrated(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Track device network connectivity.
  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      setOnline(state.isConnected !== false && state.isInternetReachable !== false);
    });
    return () => unsub();
  }, []);

  // Handle incoming universal / scheme magic-link URLs (`synan://auth?t=...`, `https://synan.vercel.app/#t=...`).
  const consumeDeepLink = useCallback(async (url: string | null) => {
    const token = extractSignInToken(url);
    const api = apiRef.current;
    if (!token || !api || !originRef.current) return;
    setLinkStatus({ tone: "info", text: "Verifying your sign-in link…" });
    try {
      const next = await api.verifyEmailLink(token);
      setSession(next);
      setShowSignIn(false);
      setTab("pass");
      setLinkStatus({ tone: "success", text: "Signed in. Your pass is ready." });
      setTimeout(() => setLinkStatus(null), 4000);
    } catch (err) {
      setLinkStatus({
        tone: "error",
        text: err instanceof Error ? err.message : "That sign-in link is invalid or has expired.",
      });
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    void Linking.getInitialURL().then((url) => void consumeDeepLink(url));
    const sub = Linking.addEventListener("url", ({ url }) => {
      void consumeDeepLink(url);
    });
    return () => sub.remove();
  }, [hydrated, consumeDeepLink]);

  const handleChangeTheme = (mode: ThemeMode) => {
    setThemeMode(mode);
    void cacheRef.current?.saveTheme(mode);
  };

  const handleChangeApiOrigin = (next: string) => {
    const normalized = normalizeApiOrigin(next);
    originRef.current = normalized;
    setApiOrigin(normalized);
    void cacheRef.current?.saveApiOrigin(normalized);
  };

  if (!hydrated || !cacheRef.current || !apiRef.current) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: palette.background, justifyContent: "center" }}>
        <StatusBar style={palette.mode === "dark" ? "light" : "dark"} />
        <LoadingBlock palette={palette} label="Opening Synan…" />
      </SafeAreaView>
    );
  }

  const cache = cacheRef.current;
  const api = apiRef.current;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.background }} edges={["top", "bottom"]}>
      <StatusBar style={palette.mode === "dark" ? "light" : "dark"} />

      {/* Minimal top wordmark bar (docs/05 §2.1) */}
      <View
        style={{
          paddingHorizontal: 20,
          paddingVertical: 14,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          backgroundColor: palette.background,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: online ? palette.success : palette.warning }} />
          <Text style={{ color: palette.foreground, fontSize: 18, fontWeight: "800", letterSpacing: 1.5, fontFamily: MONO_FONT }}>
            SYNAN
          </Text>
        </View>
        {!showSignIn && !pairingCredential ? (
          <Pressable
            onPress={() => (session ? setTab("account") : setShowSignIn(true))}
            accessibilityRole="button"
            style={{ paddingHorizontal: 12, paddingVertical: 6, backgroundColor: palette.surface }}
          >
            <Text style={{ color: palette.foreground, fontSize: 13, fontWeight: "600" }}>
              {session ? (session.name || session.email).slice(0, 18) : "Sign in"}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {linkStatus ? (
        <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          <NoticeBanner palette={palette} tone={linkStatus.tone} text={linkStatus.text} />
        </View>
      ) : null}

      <View style={{ flex: 1 }}>
        {showSignIn ? (
          <SignInScreen
            palette={palette}
            api={api}
            apiOrigin={apiOrigin}
            onChangeApiOrigin={handleChangeApiOrigin}
            onSignedIn={(next) => {
              setSession(next);
              setShowSignIn(false);
              setTab("pass");
            }}
            onCancel={() => setShowSignIn(false)}
          />
        ) : pairingCredential ? (
          <PairBandScreen
            palette={palette}
            api={api}
            credential={pairingCredential}
            onPaired={(updated) => {
              setPairedUpdate(updated);
              setPairingCredential(null);
            }}
            onClose={() => setPairingCredential(null)}
          />
        ) : tab === "pass" ? (
          <PassScreen
            palette={palette}
            api={api}
            cache={cache}
            session={session}
            online={online}
            credentialOverride={pairedUpdate}
            onRequireSignIn={() => setShowSignIn(true)}
            onBrowseEvents={() => setTab("events")}
            onOpenPairBand={(cred) => setPairingCredential(cred)}
            onActiveEventChange={(id) => {
              setActiveEventId(id);
            }}
          />
        ) : tab === "rooms" ? (
          <RoomsScreen
            palette={palette}
            api={api}
            cache={cache}
            eventId={activeEventId}
            eventSlug={activeEventSlug}
            online={online}
            onBrowseEvents={() => setTab("events")}
          />
        ) : tab === "events" ? (
          <EventsScreen
            palette={palette}
            api={api}
            cache={cache}
            session={session}
            online={online}
            onRegistered={(eventId) => {
              setActiveEventId(eventId);
              setTab("pass");
            }}
            onSelectOccupancyEvent={(eventId) => setActiveEventId(eventId)}
          />
        ) : (
          <AccountScreen
            palette={palette}
            themeMode={themeMode}
            onChangeThemeMode={handleChangeTheme}
            api={api}
            cache={cache}
            apiOrigin={apiOrigin}
            session={session}
            online={online}
            onRequireSignIn={() => setShowSignIn(true)}
            onSignedOut={() => {
              setSession(null);
              setActiveEventId(null);
              setPairedUpdate(null);
              setTab("pass");
            }}
          />
        )}
      </View>

      {/* Bottom square tonal navigation bar */}
      {!showSignIn && !pairingCredential ? (
        <View style={{ flexDirection: "row", backgroundColor: palette.surface }}>
          {(
            [
              { key: "pass", label: "Pass" },
              { key: "rooms", label: "Rooms" },
              { key: "events", label: "Events" },
              { key: "account", label: "Account" },
            ] as const
          ).map((item) => {
            const active = tab === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => setTab(item.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={{
                  flex: 1,
                  minHeight: 54,
                  alignItems: "center",
                  justifyContent: "center",
                  borderTopWidth: 2,
                  borderTopColor: active ? palette.brand : "transparent",
                }}
              >
                <Text
                  style={{
                    color: active ? palette.foreground : palette.mutedForeground,
                    fontSize: 13,
                    fontWeight: active ? "700" : "500",
                    letterSpacing: 0.3,
                  }}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AttendeeAppInner />
    </SafeAreaProvider>
  );
}
