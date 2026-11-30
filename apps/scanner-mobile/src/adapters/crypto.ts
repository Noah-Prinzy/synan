/**
 * Pure-JS Ed25519 + SHA-256 adapter backed by `@noble/ed25519` + `@noble/hashes` and native
 * CSPRNG bytes from `expo-crypto` — works offline on Hermes (Android & iOS) with zero WebCrypto.
 */
import * as Crypto from "expo-crypto";
import { createNobleCryptoAdapter } from "@synan/scanner-core/noble";

export const mobileCryptoAdapter = createNobleCryptoAdapter((length: number) => Crypto.getRandomBytes(length));
