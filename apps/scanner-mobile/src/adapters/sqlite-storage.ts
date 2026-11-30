/**
 * Durable SQLite implementation of `@synan/scanner-core`'s `ScanStorage` over `expo-sqlite`.
 *
 * Uses WAL journal mode so every scan is durably committed before its verdict is rendered on
 * screen, and wraps `updateScan` in a transaction so concurrent sync + undo updates never race.
 */
import * as SQLite from "expo-sqlite";
import type { QueueRecord, RecordState } from "@synan/scanner-core/queue";
import type { ScanStorage } from "@synan/scanner-core/storage";

/** Minimal async surface matching `expo-sqlite`'s `SQLiteDatabase` (also mockable in unit tests). */
export interface SqliteDbLike {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, ...params: unknown[]): Promise<{ changes: number }>;
  getFirstAsync<T>(source: string, ...params: unknown[]): Promise<T | null>;
  getAllAsync<T>(source: string, ...params: unknown[]): Promise<T[]>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
  closeAsync(): Promise<void>;
}

export const SCANNER_SQLITE_DB = "synan-scanner.db";

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scans (
  idem_key TEXT PRIMARY KEY NOT NULL,
  state TEXT NOT NULL,
  at INTEGER NOT NULL,
  payload TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS scans_state_idx ON scans (state);
CREATE INDEX IF NOT EXISTS scans_at_idx ON scans (at);
`;

export class SqliteScanStorage implements ScanStorage {
  private constructor(private readonly db: SqliteDbLike) {}

  /** Open the on-device `expo-sqlite` database and ensure tables/indexes exist. */
  static async open(name = SCANNER_SQLITE_DB): Promise<SqliteScanStorage> {
    const db = await SQLite.openDatabaseAsync(name);
    return SqliteScanStorage.fromDatabase(db as unknown as SqliteDbLike);
  }

  /** Wrap an already-open `SqliteDbLike` handle (useful for unit tests). */
  static async fromDatabase(db: SqliteDbLike): Promise<SqliteScanStorage> {
    await db.execAsync(SCHEMA_SQL);
    return new SqliteScanStorage(db);
  }

  async getKv<T>(key: string): Promise<T | undefined> {
    const row = await this.db.getFirstAsync<{ value: string }>("SELECT value FROM kv WHERE key = ?", key);
    if (!row) return undefined;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return undefined;
    }
  }

  async putKv(key: string, value: unknown): Promise<void> {
    if (value === undefined) {
      await this.db.runAsync("DELETE FROM kv WHERE key = ?", key);
      return;
    }
    await this.db.runAsync(
      "INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      key,
      JSON.stringify(value),
    );
  }

  async addScan(record: QueueRecord): Promise<boolean> {
    const res = await this.db.runAsync(
      "INSERT OR IGNORE INTO scans (idem_key, state, at, payload) VALUES (?, ?, ?, ?)",
      record.idem_key,
      record.state,
      record.at,
      JSON.stringify(record),
    );
    return res.changes > 0;
  }

  async allScans(): Promise<QueueRecord[]> {
    const rows = await this.db.getAllAsync<{ payload: string }>("SELECT payload FROM scans ORDER BY at ASC");
    return rows.map((r) => JSON.parse(r.payload) as QueueRecord);
  }

  async scansByState(state: RecordState): Promise<QueueRecord[]> {
    const rows = await this.db.getAllAsync<{ payload: string }>("SELECT payload FROM scans WHERE state = ? ORDER BY at ASC", state);
    return rows.map((r) => JSON.parse(r.payload) as QueueRecord);
  }

  async countScansByState(state: RecordState): Promise<number> {
    const row = await this.db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM scans WHERE state = ?", state);
    return row?.n ?? 0;
  }

  async updateScan(key: string, fn: (current: QueueRecord | undefined) => QueueRecord | undefined): Promise<QueueRecord | undefined> {
    let result: QueueRecord | undefined;
    await this.db.withTransactionAsync(async () => {
      const row = await this.db.getFirstAsync<{ payload: string }>("SELECT payload FROM scans WHERE idem_key = ?", key);
      const current = row ? (JSON.parse(row.payload) as QueueRecord) : undefined;
      const next = fn(current);
      if (next !== undefined) {
        await this.db.runAsync(
          "INSERT INTO scans (idem_key, state, at, payload) VALUES (?, ?, ?, ?) ON CONFLICT(idem_key) DO UPDATE SET state = excluded.state, at = excluded.at, payload = excluded.payload",
          next.idem_key,
          next.state,
          next.at,
          JSON.stringify(next),
        );
        result = next;
      } else {
        result = current;
      }
    });
    return result;
  }

  async deleteScans(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    await this.db.withTransactionAsync(async () => {
      for (const k of keys) {
        await this.db.runAsync("DELETE FROM scans WHERE idem_key = ?", k);
      }
    });
  }

  async close(): Promise<void> {
    await this.db.closeAsync();
  }
}
