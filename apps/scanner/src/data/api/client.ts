/**
 * Browser REST client adapter over `@synan/scanner-core/client`.
 * Uses `localStorage` + `window` storage events + Web Locks (`navigator.locks`) for cross-tab
 * refresh-token serialization.
 */
import {
  ApiFailure,
  createScannerClient,
  PATHS,
  refreshWithRetry,
  type CallInput,
  type CallOptions,
  type Op,
  type Session,
  type SessionStorage,
} from "@synan/scanner-core/client";
import { API_ORIGIN } from "./config";

export { ApiFailure, PATHS, refreshWithRetry, type CallInput, type CallOptions, type Op, type Session };

const SESSION_KEY = "syn.scanner.session.v1";
const LOCK = "synan-scanner-refresh";

export function readSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

const browserSessionStorage: SessionStorage = {
  readSync: readSession,
  read: readSession,
  write(s) {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  },
  subscribe(listener) {
    if (typeof window === "undefined") return () => {};
    const onStorage = (e: StorageEvent) => {
      if (e.key === SESSION_KEY) listener(readSession());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  },
  async withLock<T>(fn: () => Promise<T>): Promise<T> {
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    return locks ? await locks.request(LOCK, fn) : fn();
  },
};

export const scannerClient = createScannerClient({
  apiOrigin: API_ORIGIN,
  storage: browserSessionStorage,
});

export const onSession = scannerClient.onSession;
export const currentSession = scannerClient.currentSession;
export const refreshSession = scannerClient.refreshSession;
export const signIn = scannerClient.signIn;
export const signOut = scannerClient.signOut;
export const call = scannerClient.call;
