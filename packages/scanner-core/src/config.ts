/**
 * Tuning constants and API URL helpers shared by Web and React Native Gate Scanners.
 */

/** Strip trailing slashes and any `/api/v1` suffix from a configured API origin. */
export function normalizeApiOrigin(raw: string | undefined | null): string {
  return (raw?.trim() ?? "").replace(/\/+$/, "").replace(/\/api\/v1$/, "");
}

/** REST base URL (02 §5) derived from an API origin. */
export function restBaseFor(origin: string): string {
  return `${normalizeApiOrigin(origin)}/api/v1`;
}

/** WebSocket base URL (02 §6) derived from an API origin (channels hang off the origin, not /api/v1). */
export function wsBaseFor(origin: string): string {
  return normalizeApiOrigin(origin).replace(/^http/, "ws");
}

/* ------------------------------------------------------------ tuning */

/** An online scan waits this long for the server's verdict before deciding locally. */
export const ONLINE_VERDICT_TIMEOUT_MS = 2500;
/** Ordinary requests. */
export const REQUEST_TIMEOUT_MS = 10_000;
/**
 * A refresh waits at most this long, then retries the SAME token once after REFRESH_RETRY_DELAY_MS:
 * the server re-issues a token whose answer was lost when the same client retries within 10 s, so
 * both attempts must fit inside that grace (a later retry would read as reuse and end the session).
 */
export const REFRESH_TIMEOUT_MS = 4000;
export const REFRESH_RETRY_DELAY_MS = 500;
/** Allowlist refresh while the link is up (it is stale after 15 minutes, O-05). */
export const ALLOWLIST_REFRESH_MS = 5 * 60_000;
/** Allowlist older than the fail-open window (O-05: 15 minutes). */
export const STALE_MS = 15 * 60_000;
/** Clock offset re-measured this often while online (D-14). */
export const CLOCK_REFRESH_MS = 5 * 60_000;
/** REST heartbeat when the stream is not open (a gate is offline after 60 s of silence). */
export const REST_HEARTBEAT_MS = 25_000;
/** Heartbeat frame on `/stream/scans`. */
export const STREAM_HEARTBEAT_MS = 15_000;
/** Items per POST /scans (the contract allows 500). */
export const SYNC_BATCH = 100;
/**
 * QR validity tolerance until the server has said its own (`qr_leeway_s` on GET /time and
 * GET /auth/signing-keys, kept on the device); 5 s is the server's default.
 */
export const DEFAULT_QR_LEEWAY_S = 5;
/**
 * Undo of an admission (06 S3): the server allows it for its own window after the scan
 * (SCAN_UNDO_WINDOW_S, published as `undo_window_s` on GET /time and GET /auth/signing-keys and kept
 * on the device); 60 s until the server has said. The button leaves UNDO_MARGIN_MS early when the
 * server has to agree, so it is never offered when the request would arrive too late.
 */
export const DEFAULT_UNDO_WINDOW_S = 60;
export const UNDO_WINDOW_MS = DEFAULT_UNDO_WINDOW_S * 1000;
export const UNDO_MARGIN_MS = 3000;
/** Retired signing keys keep verifying this long on the server (apps/api domain/keys.ts). */
export const RETIRED_KEY_GRACE_MS = 24 * 3600_000;
