/**
 * Pluggable durable storage contract for the Gate Scanner queue and cached allowlist/keys/clock.
 *
 * Implementations:
 *   - Web PWA (`apps/scanner`): IndexedDB (`Idb` in apps/scanner/src/data/api/idb.ts)
 *   - React Native (`apps/scanner-mobile`): SQLite (`expo-sqlite`)
 *   - Tests / fallback: `MemoryScanStorage` below
 */
import type { QueueRecord, RecordState } from "./queue";

export interface ScanStorage {
  getKv<T>(key: string): Promise<T | undefined>;
  putKv(key: string, value: unknown): Promise<void>;
  /** Insert only; resolves false when `record.idem_key` already exists (never overwrites). */
  addScan(record: QueueRecord): Promise<boolean>;
  allScans(): Promise<QueueRecord[]>;
  scansByState(state: RecordState): Promise<QueueRecord[]>;
  countScansByState(state: RecordState): Promise<number>;
  /**
   * Atomic read-modify-write of one scan record. `fn` returns the replacement record,
   * or `undefined` to leave it unchanged.
   */
  updateScan(key: string, fn: (current: QueueRecord | undefined) => QueueRecord | undefined): Promise<QueueRecord | undefined>;
  deleteScans(keys: string[]): Promise<void>;
  close?(): void | Promise<void>;
}

/** Deep-clone helper so callers cannot mutate stored records by reference. */
function clone<T>(value: T): T {
  if (value === undefined || value === null || typeof value !== "object") return value;
  return structuredClone(value);
}

/** In-memory `ScanStorage` implementation for tests and ephemeral fallback. */
export class MemoryScanStorage implements ScanStorage {
  private readonly kv = new Map<string, unknown>();
  private readonly scans = new Map<string, QueueRecord>();

  async getKv<T>(key: string): Promise<T | undefined> {
    return clone(this.kv.get(key)) as T | undefined;
  }

  async putKv(key: string, value: unknown): Promise<void> {
    this.kv.set(key, clone(value));
  }

  async addScan(record: QueueRecord): Promise<boolean> {
    if (this.scans.has(record.idem_key)) return false;
    this.scans.set(record.idem_key, clone(record));
    return true;
  }

  async allScans(): Promise<QueueRecord[]> {
    return [...this.scans.values()].map((r) => clone(r));
  }

  async scansByState(state: RecordState): Promise<QueueRecord[]> {
    const out: QueueRecord[] = [];
    for (const r of this.scans.values()) {
      if (r.state === state) out.push(clone(r));
    }
    return out;
  }

  async countScansByState(state: RecordState): Promise<number> {
    let n = 0;
    for (const r of this.scans.values()) {
      if (r.state === state) n++;
    }
    return n;
  }

  async updateScan(key: string, fn: (current: QueueRecord | undefined) => QueueRecord | undefined): Promise<QueueRecord | undefined> {
    const cur = this.scans.get(key);
    const snapshot = cur ? clone(cur) : undefined;
    const next = fn(snapshot);
    if (next !== undefined) {
      this.scans.set(key, clone(next));
      return clone(next);
    }
    return snapshot;
  }

  async deleteScans(keys: string[]): Promise<void> {
    for (const k of keys) this.scans.delete(k);
  }
}
