/**
 * Offline-first persistence for Synan Attendee Mobile:
 *  - SqliteAttendeeCache (expo-sqlite WAL): caches active pass, rotating PortalCodeBatch (+ clock
 *    offset), registrations, public events, and room occupancy for instant offline rendering.
 *  - SecureSessionStore (expo-secure-store): holds refresh & access tokens in hardware-backed
 *    Keychain / Android Keystore.
 *
 * Both accept injectable drivers so Vitest tests run real SQL via `node:sqlite` in Node.
 */
import type { EventSummary, Me, MyCredential, MyRegistrationItem, PortalCodeBatch, PublicOccupancy } from "@synan/contracts/rest";
import type { ThemeMode } from "../theme/tokens";

export interface StoredAttendeeSession {
  access_token: string;
  access_expires_at: string;
  refresh_token: string;
  refresh_expires_at: string;
  email: string;
  sub: string;
  name: string | null;
}

export interface CachedCodeBatch {
  eventId: string;
  batch: PortalCodeBatch;
  serverOffsetMs: number;
  cachedAt: number;
}

export interface SqlDriver {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<void>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
}

export interface SecretStoreDriver {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`;

export class SqliteAttendeeCache {
  private ready = false;

  constructor(private readonly db: SqlDriver) {}

  async init(): Promise<void> {
    if (this.ready) return;
    await this.db.execAsync("PRAGMA journal_mode = WAL;");
    await this.db.execAsync(SCHEMA_SQL);
    this.ready = true;
  }

  async getJson<T>(key: string): Promise<T | null> {
    await this.init();
    const row = await this.db.getFirstAsync<{ value: string }>("SELECT value FROM kv WHERE key = ?", [key]);
    if (!row) return null;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return null;
    }
  }

  async setJson(key: string, value: unknown): Promise<void> {
    await this.init();
    await this.db.runAsync(
      "INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      [key, JSON.stringify(value), Date.now()],
    );
  }

  async deleteKey(key: string): Promise<void> {
    await this.init();
    await this.db.runAsync("DELETE FROM kv WHERE key = ?", [key]);
  }

  async clearPersonCache(): Promise<void> {
    await this.init();
    await this.db.runAsync("DELETE FROM kv WHERE key LIKE 'person:%'");
  }

  /* ---- typed accessors ---- */

  getPass(eventId?: string | null): Promise<MyCredential | null> {
    return this.getJson<MyCredential>(eventId ? `person:pass:${eventId}` : "person:pass:current");
  }

  async savePass(credential: MyCredential): Promise<void> {
    await this.setJson("person:pass:current", credential);
    await this.setJson(`person:pass:${credential.event_id}`, credential);
  }

  getCodeBatch(eventId: string): Promise<CachedCodeBatch | null> {
    return this.getJson<CachedCodeBatch>(`person:codes:${eventId}`);
  }

  saveCodeBatch(entry: CachedCodeBatch): Promise<void> {
    return this.setJson(`person:codes:${entry.eventId}`, entry);
  }

  getRegistrations(): Promise<MyRegistrationItem[] | null> {
    return this.getJson<MyRegistrationItem[]>("person:registrations");
  }

  saveRegistrations(items: MyRegistrationItem[]): Promise<void> {
    return this.setJson("person:registrations", items);
  }

  getProfile(): Promise<Me | null> {
    return this.getJson<Me>("person:me");
  }

  saveProfile(me: Me): Promise<void> {
    return this.setJson("person:me", me);
  }

  getEvents(): Promise<EventSummary[] | null> {
    return this.getJson<EventSummary[]>("public:events");
  }

  saveEvents(items: EventSummary[]): Promise<void> {
    return this.setJson("public:events", items);
  }

  getOccupancy(eventId: string): Promise<PublicOccupancy | null> {
    return this.getJson<PublicOccupancy>(`public:occupancy:${eventId}`);
  }

  saveOccupancy(eventId: string, occ: PublicOccupancy): Promise<void> {
    return this.setJson(`public:occupancy:${eventId}`, occ);
  }

  async getTheme(): Promise<ThemeMode> {
    const mode = await this.getJson<ThemeMode>("pref:theme");
    return mode === "dark" || mode === "light" || mode === "system" ? mode : "system";
  }

  saveTheme(mode: ThemeMode): Promise<void> {
    return this.setJson("pref:theme", mode);
  }

  getApiOrigin(): Promise<string | null> {
    return this.getJson<string>("pref:api_origin");
  }

  saveApiOrigin(origin: string): Promise<void> {
    return this.setJson("pref:api_origin", origin);
  }
}

const SESSION_KEY = "synan.attendee.session.v1";

export class SecureSessionStore {
  constructor(private readonly store: SecretStoreDriver) {}

  async read(): Promise<StoredAttendeeSession | null> {
    const raw = await this.store.getItemAsync(SESSION_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StoredAttendeeSession;
    } catch {
      return null;
    }
  }

  async save(session: StoredAttendeeSession): Promise<void> {
    await this.store.setItemAsync(SESSION_KEY, JSON.stringify(session));
  }

  async clear(): Promise<void> {
    await this.store.deleteItemAsync(SESSION_KEY);
  }
}

export async function openExpoSqliteCache(): Promise<SqliteAttendeeCache> {
  const SQLite = await import("expo-sqlite");
  const db = await SQLite.openDatabaseAsync("synan-attendee.db");
  const cache = new SqliteAttendeeCache({
    execAsync: (sql) => db.execAsync(sql),
    runAsync: async (sql, params = []) => {
      await db.runAsync(sql, params as never[]);
    },
    getFirstAsync: <T,>(sql: string, params: unknown[] = []) => db.getFirstAsync<T>(sql, params as never[]),
  });
  await cache.init();
  return cache;
}

export async function openExpoSessionStore(): Promise<SecureSessionStore> {
  const SecureStore = await import("expo-secure-store");
  return new SecureSessionStore({
    getItemAsync: (k) => SecureStore.getItemAsync(k),
    setItemAsync: (k, v) => SecureStore.setItemAsync(k, v),
    deleteItemAsync: (k) => SecureStore.deleteItemAsync(k),
  });
}
