/**
 * Browser Gate Scanner runtime instance built on `@synan/scanner-core/runtime`.
 * Wires IndexedDB, WebCrypto, `localStorage` device-id backup, `navigator.locks`,
 * `BroadcastChannel`, and `window` online/offline events.
 */
import {
  ALLOWLIST_ENDED,
  gatesFromAssignments,
  heartbeatAllowlistAt,
  offlineAllowlist,
  ScannerRuntime,
  type AllowlistTrust,
  type ApiState,
  type Conflict,
  type CrossTabChannel,
  type DeviceIdBackup,
  type EarlierShift,
  type Host,
  type HostState,
  type NetworkAdapter,
  type SyncLock,
} from "@synan/scanner-core/runtime";
import { newIdemKey, webCryptoAdapter } from "@synan/scanner-core/crypto";
import { scannerClient } from "./client";
import { Idb } from "./idb";

export {
  ALLOWLIST_ENDED,
  gatesFromAssignments,
  heartbeatAllowlistAt,
  newIdemKey,
  offlineAllowlist,
  type AllowlistTrust,
  type ApiState,
  type Conflict,
  type EarlierShift,
  type Host,
  type HostState,
};

const DEVICE_KEY = "syn.scanner.device.v1";

const browserDeviceBackup: DeviceIdBackup = {
  read() {
    try {
      return localStorage.getItem(DEVICE_KEY);
    } catch {
      return null;
    }
  },
  write(id) {
    try {
      localStorage.setItem(DEVICE_KEY, id);
    } catch {
      /* storage blocked: IndexedDB keeps it */
    }
  },
};

const browserNetwork: NetworkAdapter = {
  isOnline: () => typeof navigator === "undefined" || navigator.onLine,
  subscribe(listener) {
    if (typeof window === "undefined") return () => {};
    const on = () => listener(true);
    const off = () => listener(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  },
};

const browserSyncLock: SyncLock = {
  async tryRun<T>(name: string, fn: () => Promise<T>): Promise<T | null> {
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    if (!locks) return fn();
    return locks.request(name, { ifAvailable: true }, (lock) => (lock ? fn() : null));
  },
};

function createBrowserChannel(): CrossTabChannel | undefined {
  if (typeof BroadcastChannel === "undefined") return undefined;
  const ch = new BroadcastChannel("synan-scanner");
  return {
    post: (msg) => ch.postMessage(msg),
    subscribe(listener) {
      const prev = ch.onmessage;
      ch.onmessage = (e) => {
        prev?.call(ch, e);
        listener((e.data ?? {}) as { type?: string });
      };
      return () => {
        ch.onmessage = prev;
      };
    },
    close: () => ch.close(),
  };
}

export const runtime = new ScannerRuntime({
  client: scannerClient,
  openStorage: () => Idb.open(),
  crypto: webCryptoAdapter,
  network: browserNetwork,
  deviceBackup: browserDeviceBackup,
  syncLock: browserSyncLock,
  channel: createBrowserChannel(),
});

export const subscribeApi = runtime.subscribeApi;
export const getApi = runtime.getApi;

export async function signIn(email: string, password: string) {
  return runtime.signIn(email, password);
}
export async function signOut() {
  return runtime.signOut();
}
export function reloadGates() {
  return runtime.loadGates();
}
