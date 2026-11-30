/**
 * Hardware-backed session token & device-id storage via `expo-secure-store` (Android Keystore /
 * iOS Keychain) with an in-process async mutex around refresh token rotation.
 */
import * as SecureStore from "expo-secure-store";
import type { Session, SessionStorage } from "@synan/scanner-core/client";
import type { DeviceIdBackup } from "@synan/scanner-core/runtime";

export interface SecureStoreLike {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

const SESSION_KEY = "syn_scanner_session_v1";
const DEVICE_KEY = "syn_scanner_device_v1";

/** Simple FIFO promise mutex for serializing refresh rotation inside the RN process. */
function createAsyncMutex() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const next = tail.then(fn, fn);
    tail = next.catch(() => undefined);
    return next;
  };
}

export function createSecureSessionStorage(store: SecureStoreLike = SecureStore): SessionStorage {
  const withLock = createAsyncMutex();
  return {
    async read(): Promise<Session | null> {
      try {
        const raw = await store.getItemAsync(SESSION_KEY);
        return raw ? (JSON.parse(raw) as Session) : null;
      } catch {
        return null;
      }
    },
    async write(session: Session | null): Promise<void> {
      if (session) await store.setItemAsync(SESSION_KEY, JSON.stringify(session));
      else await store.deleteItemAsync(SESSION_KEY);
    },
    withLock,
  };
}

export function createSecureDeviceBackup(store: SecureStoreLike = SecureStore): DeviceIdBackup {
  return {
    async read(): Promise<string | null> {
      try {
        return await store.getItemAsync(DEVICE_KEY);
      } catch {
        return null;
      }
    },
    async write(id: string): Promise<void> {
      await store.setItemAsync(DEVICE_KEY, id);
    },
  };
}
