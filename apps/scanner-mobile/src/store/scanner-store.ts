/**
 * Mobile Gate Scanner reactive store built on `@synan/scanner-core`.
 *
 * Persists UI preferences (`apiOrigin`, `gateId`, `shiftStartedAt`, `sound`, `vibrate`, `themeMode`)
 * in the same SQLite KV store as the allowlist and clock cache, and keeps operator tokens + device
 * id in hardware-backed `expo-secure-store`.
 */
import { useSyncExternalStore } from "react";
import Constants from "expo-constants";
import { createScannerClient, type ScannerClient } from "@synan/scanner-core/client";
import { normalizeApiOrigin } from "@synan/scanner-core/config";
import { ScannerRuntime, type ApiState, type HostState } from "@synan/scanner-core/runtime";
import type { Gate, Presented, Scan } from "@synan/scanner-core/types";
import type { HandoverSummary } from "@synan/contracts/rest";
import { mobileCryptoAdapter } from "../adapters/crypto";
import { createNetInfoAdapter } from "../adapters/network";
import { createSecureDeviceBackup, createSecureSessionStorage } from "../adapters/secure-session";
import { SqliteScanStorage } from "../adapters/sqlite-storage";
import type { ThemeMode } from "../theme/tokens";

export interface MobileScannerState extends HostState {
  booted: boolean;
  apiOrigin: string;
  shiftStartedAt: number | null;
  sound: boolean;
  vibrate: boolean;
  themeMode: ThemeMode;
  networkOnline: boolean;
}

interface PersistedPrefs {
  apiOrigin?: string;
  gateId?: string | null;
  shiftStartedAt?: number | null;
  sound?: boolean;
  vibrate?: boolean;
  themeMode?: ThemeMode;
}

const PREFS_KV_KEY = "mobile_prefs_v1";

function defaultApiOrigin(): string {
  const extra = (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl;
  return normalizeApiOrigin(extra || process.env.EXPO_PUBLIC_API_URL || "");
}

let state: MobileScannerState = {
  booted: false,
  apiOrigin: defaultApiOrigin(),
  gateId: null,
  shiftStartedAt: null,
  scans: [],
  lastSyncAt: null,
  allowlistAt: null,
  clockOffsetMs: 0,
  apiReachable: true,
  forceOffline: false,
  sound: true,
  vibrate: true,
  themeMode: "dark",
  networkOnline: true,
};

const listeners = new Set<() => void>();
let storagePromise: Promise<SqliteScanStorage> | null = null;
let storageInstance: SqliteScanStorage | null = null;

function openSharedStorage(): Promise<SqliteScanStorage> {
  storagePromise ??= SqliteScanStorage.open().then((s) => {
    storageInstance = s;
    return s;
  });
  return storagePromise;
}

function notify() {
  for (const l of listeners) l();
}

function persistPrefs() {
  if (!storageInstance) return;
  const prefs: PersistedPrefs = {
    apiOrigin: state.apiOrigin,
    gateId: state.gateId,
    shiftStartedAt: state.shiftStartedAt,
    sound: state.sound,
    vibrate: state.vibrate,
    themeMode: state.themeMode,
  };
  void storageInstance.putKv(PREFS_KV_KEY, prefs).catch(() => undefined);
}

function patchState(patch: Partial<MobileScannerState>, savePrefs = false) {
  state = { ...state, ...patch };
  if (savePrefs) persistPrefs();
  notify();
}

const networkAdapter = createNetInfoAdapter();
networkAdapter.subscribe((online) => {
  patchState({ networkOnline: online });
});

export const mobileClient: ScannerClient = createScannerClient({
  apiOrigin: () => state.apiOrigin,
  storage: createSecureSessionStorage(),
});

export const mobileRuntime = new ScannerRuntime({
  client: mobileClient,
  openStorage: openSharedStorage,
  crypto: mobileCryptoAdapter,
  network: networkAdapter,
  deviceBackup: createSecureDeviceBackup(),
});

let started = false;

/** Boot SQLite preferences and connect `ScannerRuntime` once at app startup. */
export async function bootMobileScanner(): Promise<void> {
  if (started) return;
  started = true;
  try {
    const s = await openSharedStorage();
    const saved = await s.getKv<PersistedPrefs>(PREFS_KV_KEY);
    if (saved) {
      patchState({
        apiOrigin: saved.apiOrigin ? normalizeApiOrigin(saved.apiOrigin) : state.apiOrigin,
        gateId: saved.gateId ?? null,
        shiftStartedAt: saved.shiftStartedAt ?? null,
        sound: saved.sound ?? true,
        vibrate: saved.vibrate ?? true,
        themeMode: saved.themeMode ?? "dark",
      });
    }
  } catch {
    /* keep defaults */
  }
  mobileRuntime.connect({
    get: () => state,
    patch: (p) => patchState(p, p.gateId !== undefined),
  });
  await mobileRuntime.whenReady();
  patchState({ booted: true, networkOnline: networkAdapter.isOnline() });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useScannerState(): MobileScannerState {
  return useSyncExternalStore(subscribe, () => state);
}

export function useScannerApi(): ApiState {
  return useSyncExternalStore(mobileRuntime.subscribeApi, mobileRuntime.getApi);
}

export function isLinkUp(s: MobileScannerState): boolean {
  return s.networkOnline && !s.forceOffline && s.apiReachable;
}

export function setApiOrigin(raw: string): void {
  const normalized = normalizeApiOrigin(raw);
  patchState({ apiOrigin: normalized }, true);
  if (normalized) void mobileRuntime.probeOnce();
}

export function pairGate(gate: Gate): void {
  patchState({ gateId: gate.id, shiftStartedAt: state.shiftStartedAt ?? Date.now() }, true);
  mobileRuntime.pair(gate);
}

export function releaseGate(): void {
  patchState({ gateId: null, shiftStartedAt: null }, true);
}

export async function handOverShift(): Promise<HandoverSummary | null> {
  return mobileRuntime.endShift(mobileRuntime.gateById(state.gateId));
}

export function setPreference(key: "sound" | "vibrate", value: boolean): void {
  patchState({ [key]: value }, true);
}

export function setThemeMode(themeMode: ThemeMode): void {
  patchState({ themeMode }, true);
}

export function setForceOffline(on: boolean): void {
  patchState({ forceOffline: on });
  mobileRuntime.forceOffline(on);
}

export function decideScan(presented: Presented, gate: Gate): Promise<Scan> {
  return mobileRuntime.decide(presented, gate);
}

export function undoScan(id: string): Promise<void> {
  return mobileRuntime.undo(id);
}

export function syncQueueNow(): Promise<void> {
  return mobileRuntime.syncNow();
}

export function roomNamesFor(ids: string[] | null): string[] {
  const names = mobileRuntime.getApi().roomNames;
  return (ids ?? []).map((id) => names[id]).filter((n): n is string => Boolean(n));
}
