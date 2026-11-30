/**
 * Unit tests for mobile Gate Scanner adapters:
 *   - SqliteScanStorage running real SQLite SQL statements against Node's built-in `node:sqlite`
 *   - SecureStore session storage + async refresh mutex + device ID backup
 *   - NFC tag UID extraction & normalisation
 *   - Dark/Light/System palette resolution
 */
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { ScanQueue, type QueueRecord } from "@synan/scanner-core/queue";

vi.mock("expo-sqlite", () => ({
  openDatabaseAsync: vi.fn(),
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock("react-native", () => ({
  Platform: { OS: "android", select: (m: Record<string, unknown>) => m.android ?? m.default },
}));
vi.mock("react-native-nfc-manager", () => ({
  default: { isSupported: vi.fn(), isEnabled: vi.fn(), start: vi.fn(), registerTagEvent: vi.fn(), unregisterTagEvent: vi.fn(), setEventListener: vi.fn(), requestTechnology: vi.fn(), getTag: vi.fn(), cancelTechnologyRequest: vi.fn() },
  NfcEvents: { DiscoverTag: "DiscoverTag" },
  NfcTech: { MifareIOS: "MifareIOS", Iso15693IOS: "Iso15693IOS", IsoDep: "IsoDep", NfcA: "NfcA" },
}));

import { SqliteScanStorage, type SqliteDbLike } from "../src/adapters/sqlite-storage";
import { createSecureDeviceBackup, createSecureSessionStorage, type SecureStoreLike } from "../src/adapters/secure-session";
import { extractTagUid } from "../src/adapters/nfc";
import { DARK_PALETTE, LIGHT_PALETTE, resolvePalette } from "../src/theme/tokens";

/** Wraps Node's real SQLite engine (`node:sqlite`) as `SqliteDbLike` so every SQL query executes for real. */
function makeRealSqliteDb(): SqliteDbLike {
  const db = new DatabaseSync(":memory:");
  return {
    async execAsync(source: string) {
      db.exec(source);
    },
    async runAsync(source: string, ...params: unknown[]) {
      const res = db.prepare(source).run(...(params as (string | number | null)[]));
      return { changes: Number(res.changes) };
    },
    async getFirstAsync<T>(source: string, ...params: unknown[]) {
      const row = db.prepare(source).get(...(params as (string | number | null)[]));
      return (row as T | undefined) ?? null;
    },
    async getAllAsync<T>(source: string, ...params: unknown[]) {
      return db.prepare(source).all(...(params as (string | number | null)[])) as T[];
    },
    async withTransactionAsync(task: () => Promise<void>) {
      db.exec("BEGIN");
      try {
        await task();
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    async closeAsync() {
      db.close();
    },
  };
}

function makeRecord(key: string, at: number, state: QueueRecord["state"] = "pending"): QueueRecord {
  return {
    idem_key: key,
    at,
    user: "user-1",
    assignment_id: "asg-1",
    event_id: "11111111-1111-4111-8111-111111111111",
    device_id: "scanner-android-1",
    offline: {
      idem_key: key,
      checkpoint_id: "22222222-2222-4222-8222-222222222222",
      presented: { medium: "nfc", uid: "04A29F31C7D0E2" },
      occurred_at: new Date(at).toISOString(),
      clock_offset_ms: 0,
      offline: true,
      local_result: "admitted",
    },
    online: null,
    send_as: "offline",
    state,
    inflight_until: 0,
    next_at: 0,
    attempts: 0,
    decided_by: "local",
    shown: "admitted",
    outcome: null,
    rejection: null,
    synced_at: null,
    credential_key: "cred-1",
    checkpoint: { id: "22222222-2222-4222-8222-222222222222", perimeter: true, zoneId: "z1", roomId: null },
    direction: "in",
    email_cid: null,
    undone: false,
    undo: null,
    display: { medium: "nfc", identifier: "04A2…D0E2", tier: "VIP", rooms: [], lastInAt: null },
  };
}

describe("SqliteScanStorage (real SQLite SQL)", () => {
  it("persists KV entries, enforces insert-once scans, filters by state, updates transactionally, and prunes", async () => {
    const storage = await SqliteScanStorage.fromDatabase(makeRealSqliteDb());
    const queue = new ScanQueue(storage);

    await storage.putKv("clock", { offset: -250, at: 1234 });
    expect(await storage.getKv<{ offset: number }>("clock")).toEqual({ offset: -250, at: 1234 });
    await storage.putKv("clock", { offset: 120, at: 5678 });
    expect(await storage.getKv<{ offset: number }>("clock")).toEqual({ offset: 120, at: 5678 });

    expect(await queue.add(makeRecord("scan-1", 1000))).toBe(true);
    expect(await queue.add(makeRecord("scan-1", 2000))).toBe(false); // INSERT OR IGNORE never overwrites
    expect(await queue.add(makeRecord("scan-2", 2000, "held"))).toBe(true);
    expect(await queue.depth()).toBe(1);
    expect((await queue.unsent()).map((r) => r.idem_key)).toEqual(["scan-1", "scan-2"]);

    await queue.markSent(
      "scan-1",
      {
        idem_key: "scan-1",
        scan_id: "99999999-9999-4999-8999-999999999999",
        result: "admitted",
        carrier_kind: "nfc",
        replayed: false,
        tier: "VIP",
        room_id: null,
        permitted_room_ids: [],
        last_in_at: null,
        corrected_at: new Date(1000).toISOString(),
        alert_ids: [],
        late_synced: false,
      },
      3000,
    );
    expect(await queue.depth()).toBe(0);
    expect((await storage.scansByState("sent")).map((r) => r.idem_key)).toEqual(["scan-1"]);

    await queue.prune(100_000, 10_000, 0);
    expect((await queue.all()).map((r) => r.idem_key)).toEqual(["scan-2"]);

    await storage.close();
  });
});

describe("SecureStore session & device adapters", () => {
  it("persists sessions & device id and serializes concurrent refresh locks", async () => {
    const bag = new Map<string, string>();
    const fakeStore: SecureStoreLike = {
      async getItemAsync(k) {
        return bag.get(k) ?? null;
      },
      async setItemAsync(k, v) {
        bag.set(k, v);
      },
      async deleteItemAsync(k) {
        bag.delete(k);
      },
    };

    const sessions = createSecureSessionStorage(fakeStore);
    expect(await sessions.read()).toBeNull();
    const s = { access_token: "a", access_expires_at: 9999, refresh_token: "r", refresh_expires_at: 99999, sub: "u1", email: "g@synan.ug" };
    await sessions.write(s);
    expect(await sessions.read()).toEqual(s);

    // Concurrent lock calls run strictly serially.
    const order: string[] = [];
    await Promise.all([
      sessions.withLock!(async () => {
        order.push("start-1");
        await new Promise((r) => setTimeout(r, 15));
        order.push("end-1");
      }),
      sessions.withLock!(async () => {
        order.push("start-2");
        order.push("end-2");
      }),
    ]);
    expect(order).toEqual(["start-1", "end-1", "start-2", "end-2"]);

    await sessions.write(null);
    expect(await sessions.read()).toBeNull();

    const dev = createSecureDeviceBackup(fakeStore);
    await dev.write("scanner-dev-123");
    expect(await dev.read()).toBe("scanner-dev-123");
  });
});

describe("NFC tag UID extraction and theme resolution", () => {
  it("extracts normalised hex UIDs from native tag objects and rejects garbage", () => {
    expect(extractTagUid({ id: "04:a2:9f:31:c7:d0:e2" })).toBe("04A29F31C7D0E2");
    expect(extractTagUid({ id: "not-a-uid" })).toBeNull();
    expect(extractTagUid(null)).toBeNull();
  });

  it("resolves dark, light, and system palettes cleanly", () => {
    expect(resolvePalette("dark", "light")).toBe(DARK_PALETTE);
    expect(resolvePalette("light", "dark")).toBe(LIGHT_PALETTE);
    expect(resolvePalette("system", "light")).toBe(LIGHT_PALETTE);
    expect(resolvePalette("system", "dark")).toBe(DARK_PALETTE);
  });
});
