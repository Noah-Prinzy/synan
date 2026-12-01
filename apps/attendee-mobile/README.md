# Synan Attendee Pass Mobile (`@synan/attendee-mobile`)

Offline-first React Native (Expo SDK 58 CNG) Attendee Pass app for Synan events, targeting Android and iOS against your live Synan HTTPS API.

## Capabilities

- **Offline Rotating QR Pass:** Caches the 15-minute pre-signed `PortalCodeBatch` and server clock offset in WAL SQLite (`expo-sqlite`), automatically boosts screen brightness to 100% (`expo-brightness`) while displaying the gate pass, and restores previous brightness on exit.
- **Native NFC Wristband Pairing (Android & iOS CoreNFC):** Tap-to-pair via `react-native-nfc-manager` (`POST /api/v1/me/credential/bind`) plus 6-character desk code fallback and one-tap **Report Lost Band**.
- **Magic-Link Deep-Link Sign-In:** Handles `synan://auth?t=...` and universal links (`https://synan.vercel.app/#t=...`) via `expo-linking` with paste-link fallback and hardware-backed token storage (`expo-secure-store`).
- **Live Room Occupancy & Event Discovery:** Shows real-time room capacities (`GET /api/v1/events/:id/occupancy`), event schedule, and self-service registration (including VIP approval requests).

## Commands

```bash
# Typecheck & unit tests (executes real SQLite SQL via node:sqlite)
pnpm --filter @synan/attendee-mobile typecheck
pnpm --filter @synan/attendee-mobile test

# Generate native Android / iOS projects (Expo CNG)
cd apps/attendee-mobile
EXPO_PUBLIC_API_URL=https://35-209-160-205.sslip.io pnpm exec expo prebuild --platform android
EXPO_PUBLIC_API_URL=https://35-209-160-205.sslip.io pnpm run android
```
