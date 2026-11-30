/**
 * Pure-JS Ed25519 + SHA-256 `CryptoAdapter` backed by `@noble/ed25519` and `@noble/hashes`.
 *
 * Designed for React Native (Hermes / JSC) where WebCrypto `crypto.subtle` is unavailable, and
 * isolated in its own subpath (`@synan/scanner-core/noble`) so web builds using WebCrypto never
 * bundle `@noble/*`.
 */
import * as ed from "@noble/ed25519";
import { sha256 as nobleSha256, sha512 as nobleSha512 } from "@noble/hashes/sha2.js";
import { base64urlDecode } from "@synan/contracts/qr";
import { ED25519_SELF_TEST, type CryptoAdapter } from "./crypto";

let wired = false;
function ensureSha512() {
  if (wired) return;
  ed.hashes.sha512 = nobleSha512;
  wired = true;
}

function defaultRandomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(out);
    return out;
  }
  throw new Error("CSPRNG unavailable: pass a randomBytes function (e.g. expo-crypto getRandomBytes) to createNobleCryptoAdapter()");
}

/**
 * Create a pure-JS Ed25519 + SHA-256 adapter.
 * Pass `randomBytes` on platforms without `globalThis.crypto.getRandomValues` (e.g. `Crypto.getRandomBytes` from `expo-crypto`).
 */
export function createNobleCryptoAdapter(randomBytes: (length: number) => Uint8Array = defaultRandomBytes): CryptoAdapter<Uint8Array<ArrayBuffer>> {
  ensureSha512();
  let selfTest: Promise<boolean> | null = null;

  return {
    ed25519Supported(): Promise<boolean> {
      selfTest ??= (async () => {
        try {
          const pub = base64urlDecode(ED25519_SELF_TEST.x);
          const sig = base64urlDecode(ED25519_SELF_TEST.sig);
          if (!pub || pub.length !== 32 || !sig || sig.length !== 64) return false;
          return ed.verify(sig, new Uint8Array(0), pub, { zip215: false });
        } catch {
          return false;
        }
      })();
      return selfTest;
    },

    async importEd25519(rawPublicKey: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
      if (rawPublicKey.length !== 32) throw new Error("bad key");
      return new Uint8Array(rawPublicKey);
    },

    async verifyEd25519(key: Uint8Array<ArrayBuffer>, signature: Uint8Array<ArrayBuffer>, message: Uint8Array<ArrayBuffer>): Promise<boolean> {
      if (key.length !== 32 || signature.length !== 64) return false;
      try {
        return ed.verify(signature, message, key, { zip215: false });
      } catch {
        return false;
      }
    },

    async sha256(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
      return new Uint8Array(nobleSha256(data));
    },

    randomBytes,
  };
}
