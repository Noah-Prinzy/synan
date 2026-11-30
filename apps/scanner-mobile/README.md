# Synan Gate Scanner Mobile (`@synan/scanner-mobile`)

Offline-first React Native (Expo CNG + `expo-dev-client`) Gate Scanner built directly on `@synan/scanner-core` and `@synan/contracts`.

## Features
- **Offline Ed25519 QR & Allowlist verification** via `@synan/scanner-core/noble` (`@noble/ed25519` + `@noble/hashes` + `expo-crypto` CSPRNG) — verified against RFC 8032 §7.1 on Hermes without WebCrypto.
- **Durable on-device SQLite scan queue** (`expo-sqlite` in WAL mode) — every scan commits locally before the verdict appears, survives battery loss/crashes, supports 60 s Undo, and drains idempotently when connectivity returns.
- **Hardware-backed token storage** (`expo-secure-store`) for rotating refresh tokens and stable scanner device IDs.
- **Camera QR + Native NFC wristbands**:
  - **Android:** continuous background NFC tag discovery (`react-native-nfc-manager`, zero popup sheet) + `expo-camera` QR viewfinder with torch.
  - **iOS:** `expo-camera` QR viewfinder + tap-to-scan CoreNFC wristband sessions.
- **Gate ergonomics:** `expo-keep-awake`, distinct verdict haptics (`expo-haptics`), offline WAV audio cues (`expo-audio`), 2-second minimum verdict dwell, Dark/Light/System ruled instrument UI.

## Setup & Local Build

1. Copy `.env.example` to `.env` (or configure the API URL directly on the Sign In screen):
   ```bash
   cp apps/scanner-mobile/.env.example apps/scanner-mobile/.env
   ```
2. Generate native Android / iOS projects with Expo Continuous Native Generation (CNG):
   ```bash
   pnpm --filter @synan/scanner-mobile prebuild
   ```
3. Run on a connected Android device (recommended for live Camera + NFC testing):
   ```bash
   pnpm --filter @synan/scanner-mobile android
   ```
4. Or start Metro for an already-installed dev-client APK:
   ```bash
   pnpm --filter @synan/scanner-mobile start
   ```

## Tests & Typecheck

```bash
pnpm --filter @synan/scanner-mobile typecheck
pnpm --filter @synan/scanner-mobile test
```
