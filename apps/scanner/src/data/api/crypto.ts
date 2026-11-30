/**
 * WebCrypto Ed25519 / SHA-256 verification facade over `@synan/scanner-core/crypto`.
 * Keeps the web bundle free of `@noble/*` by using the default `webCryptoAdapter`.
 */
export * from "@synan/scanner-core/crypto";
