import type { ExpoConfig, ConfigContext } from "expo/config";

const WEB_HOST = process.env.EXPO_PUBLIC_WEB_HOST ?? "synan.vercel.app";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Synan",
  slug: "synan-attendee",
  scheme: "synan",
  version: "0.1.0",
  orientation: "portrait",
  userInterfaceStyle: "automatic",
  backgroundColor: "#0A0A0A",
  android: {
    package: "ug.synan.attendee",
    adaptiveIcon: {
      backgroundColor: "#0A0A0A",
    },
    permissions: [
      "android.permission.NFC",
      "android.permission.VIBRATE",
      "android.permission.WAKE_LOCK",
      "android.permission.INTERNET",
      "android.permission.ACCESS_NETWORK_STATE",
    ],
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          { scheme: "https", host: WEB_HOST, pathPrefix: "/auth" },
          { scheme: "https", host: WEB_HOST, pathPrefix: "/pass" },
        ],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  ios: {
    bundleIdentifier: "ug.synan.attendee",
    supportsTablet: true,
    associatedDomains: [`applinks:${WEB_HOST}`],
    infoPlist: {
      NFCReaderUsageDescription: "Tap your event wristband to pair it with your Synan pass.",
    },
  },
  plugins: [
    "expo-sqlite",
    "expo-secure-store",
    [
      "react-native-nfc-manager",
      {
        nfcPermission: "Tap your event wristband to pair it with your Synan pass.",
        selectIdentifiers: ["A0000002471001"],
        systemCodes: ["8008"],
        includeNdefEntitlement: false,
      },
    ],
  ],
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? "",
    webOrigin: `https://${WEB_HOST}`,
  },
});
