/**
 * The switch (roadmap Phase 3). `VITE_API_URL` unset: the scanner runs on the mock exactly as
 * before. Set (the API's origin, e.g. `http://127.0.0.1:5180`): it signs in, scans, queues and
 * syncs against the real API.
 */
import { normalizeApiOrigin, restBaseFor, wsBaseFor } from "@synan/scanner-core/config";

const raw = (import.meta.env.VITE_API_URL as string | undefined)?.trim() ?? "";

/** True when the scanner talks to the real API. */
export const API_MODE = raw !== "";

/** The API origin, without a trailing slash or the `/api/v1` base path. */
export const API_ORIGIN = normalizeApiOrigin(raw);

/** REST base (02 §5). */
export const REST_BASE = restBaseFor(API_ORIGIN);

/** WebSocket base (02 §6): channels hang off the origin, not the REST base. */
export const WS_BASE = wsBaseFor(API_ORIGIN);

export {
  ALLOWLIST_REFRESH_MS,
  CLOCK_REFRESH_MS,
  DEFAULT_QR_LEEWAY_S,
  DEFAULT_UNDO_WINDOW_S,
  ONLINE_VERDICT_TIMEOUT_MS,
  REFRESH_RETRY_DELAY_MS,
  REFRESH_TIMEOUT_MS,
  REQUEST_TIMEOUT_MS,
  REST_HEARTBEAT_MS,
  RETIRED_KEY_GRACE_MS,
  STALE_MS,
  STREAM_HEARTBEAT_MS,
  SYNC_BATCH,
  UNDO_MARGIN_MS,
  UNDO_WINDOW_MS,
} from "@synan/scanner-core/config";
