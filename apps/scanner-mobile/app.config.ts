import type { ExpoConfig, ConfigContext } from "expo/config";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Synan Gate",
  slug: "synan-gate",
  scheme: "synan-scan",
  version: "0.1.0",
  orientation: "default",
  userInterfaceStyle: "automatic",
  backgroundColor: "#0A0A0A",
  android: {
    package: "ug.synan.scanner",
    adaptiveIcon: {
      backgroundColor: "#0A0A0A",
    },
    permissions: [
      "android.permission.CAMERA",
      "android.permission.NFC",
      "android.permission.VIBRATE",
      "android.permission.WAKE_LOCK",
      "android.permission.INTERNET",
      "android.permission.ACCESS_NETWORK_STATE",
    ],
  },
  ios: {
    bundleIdentifier: "ug.synan.scanner",
    supportsTablet: true,
    infoPlist: {
      NSCameraUsageDescription: "Scan attendee QR passes at perimeter gates.",
      NFCReaderUsageDescription: "Read attendee NFC wristbands at gates.",
    },
  },
  plugins: [
    [
      "expo-camera",
      {
        cameraPermission: "Scan attendee QR passes at perimeter gates.",
        recordAudioAndroid: false,
      },
    ],
    "expo-sqlite",
    "expo-secure-store",
    "expo-audio",
    [
      "react-native-nfc-manager",
      {
        nfcPermission: "Read attendee NFC wristbands at gates.",
        selectIdentifiers: ["A0000002471001"],
        systemCodes: ["8008"],
        includeNdefEntitlement: false,
      },
    ],
  ],
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? "",
  },
});
