/**
 * Cross-platform unit tests for `@synan/scanner-core` — runs in pure Node with ZERO DOM globals,
 * verifying the exact adapters React Native (Hermes) will use: `@noble/ed25519` + `@noble/hashes`,
 * async `SessionStorage` (like expo-secure-store), and `ScanStorage` (like expo-sqlite).
 */
import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { base64urlEncode, buildSignedQr, parseSignedQr } from "@synan/contracts/qr";
import type { AllowlistPayload, SigningKey, StaffAssignment } from "@synan/contracts/rest";
import { createScannerClient, type Session, type SessionStorage } from "../src/client";
import { normalizeApiOrigin, restBaseFor, wsBaseFor } from "../src/config";
import {
  AllowlistRejected,
  ed25519Supported,
  emailCidHash,
  importKeys,
  newIdemKey,
  nfcHash,
  verifyAllowlistJws,
  verifyQr,
  webCryptoAdapter,
} from "../src/crypto";
import { createNobleCryptoAdapter } from "../src/noble";
import { ScanQueue, type QueueRecord } from "../src/queue";
import { ScannerRuntime, type Host, type HostState } from "../src/runtime";
import { MemoryScanStorage } from "../src/storage";
import { normaliseUid, shortUid } from "../src/types";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const CP_ID = "22222222-2222-4222-8222-222222222222";
const ROOM_ID = "33333333-3333-4333-8333-333333333333";
const ASG_ID = "44444444-4444-4444-8444-444444444444";
const USER_ID = "55555555-5555-4555-8555-555555555555";

interface TestKey {
  pair: { publicKey: CryptoKey; privateKey: CryptoKey };
  qrKid: string;
  published: SigningKey;
}

async function makeKey(purpose: "qr" | "allowlist", kid: string = crypto.randomUUID()): Promise<TestKey> {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as unknown as { publicKey: CryptoKey; privateKey: CryptoKey };
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const x = base64urlEncode(raw);
  const qrKid = createHash("sha256").update(raw).digest().subarray(0, 4).toString("hex");
  return {
    pair,
    qrKid,
    published: { kid, purpose, alg: "EdDSA", kty: "OKP", crv: "Ed25519", x, qr_kid: qrKid, active_from: new Date(0).toISOString(), retired_at: null },
  };
}

async function signWithKey(k: TestKey, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, k.pair.privateKey, data));
}

async function signAllowlist(k: TestKey, payload: AllowlistPayload): Promise<string> {
  const h = Buffer.from(JSON.stringify({ alg: "EdDSA", kid: k.published.kid, typ: "synan-allowlist+jws" })).toString("base64url");
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = await signWithKey(k, new TextEncoder().encode(`${h}.${p}`));
  return `${h}.${p}.${Buffer.from(sig).toString("base64url")}`;
}

const ref16 = (n: number) => base64urlEncode(Uint8Array.from({ length: 16 }, (_, i) => (i * 11 + n) & 0xff));

describe("Noble pure-JS Ed25519 + SHA-256 adapter", () => {
  const noble = createNobleCryptoAdapter((len) => new Uint8Array(randomBytes(len)));

  it("passes the RFC 8032 §7.1 self-test and generates 32-char hex idempotency keys", async () => {
    expect(await ed25519Supported(noble)).toBe(true);
    const key = newIdemKey(noble);
    expect(key).toMatch(/^[0-9a-f]{32}$/);
  });

  it("verifies server-signed portal QR, emailed QR, and allowlist JWS identically to WebCrypto", async () => {
    const qrKey = await makeKey("qr");
    const allowKey = await makeKey("allowlist");
    const nowMs = 1_800_000_000_000;
    const nowS = Math.floor(nowMs / 1000);
    const ref = ref16(1);
    const cid = ref16(7);

    const portalBuilt = buildSignedQr({ kind: "portal", kid: qrKey.qrKid, exp: nowS + 60, ttl: 60, ref });
    const portalStr = portalBuilt.finish(await signWithKey(qrKey, portalBuilt.signed));
    const emailBuilt = buildSignedQr({ kind: "email", kid: qrKey.qrKid, exp: nowS + 3600, ref, cid });
    const emailStr = emailBuilt.finish(await signWithKey(qrKey, emailBuilt.signed));

    const nobleKeys = await importKeys([qrKey.published, allowKey.published], noble);
    const webKeys = await importKeys([qrKey.published, allowKey.published], webCryptoAdapter);
    expect(nobleKeys).toHaveLength(2);

    const parsedPortal = parseSignedQr(portalStr)!;
    const parsedEmail = parseSignedQr(emailStr)!;
    expect(await verifyQr(parsedPortal, nobleKeys, nowMs, 5, noble)).toEqual({ ok: true });
    expect(await verifyQr(parsedPortal, webKeys, nowMs, 5, webCryptoAdapter)).toEqual({ ok: true });
    expect(await verifyQr(parsedEmail, nobleKeys, nowMs, 5, noble)).toEqual({ ok: true });

    // Tampered payload fails closed.
    const tampered = { ...parsedPortal, signed: parsedPortal.signed.slice() };
    tampered.signed[0]! ^= 0xff;
    expect(await verifyQr(tampered, nobleKeys, nowMs, 5, noble)).toEqual({ ok: false, reason: "bad_signature" });

    // Allowlist JWS verifies cleanly and rejects bad signatures.
    const payload: AllowlistPayload = {
      event_id: EVENT_ID,
      checkpoint_id: CP_ID,
      shift_end: new Date(nowMs + 3600_000).toISOString(),
      revocation_epoch: 1,
      access_rules_version: 1,
      window_start: new Date(nowMs - 600_000).toISOString(),
      window_end: new Date(nowMs + 3600_000).toISOString(),
      issued_at: new Date(nowMs - 600_000).toISOString(),
      entries: [],
    };
    const jws = await signAllowlist(allowKey, payload);
    expect(await verifyAllowlistJws(jws, allowKey.published.kid, nobleKeys, nowMs, noble)).toEqual(payload);
    const [jwsH, jwsP, jwsS] = jws.split(".");
    const badJws = `${jwsH}.${jwsP}.${jwsS![0] === "A" ? "B" : "A"}${jwsS!.slice(1)}`;
    await expect(verifyAllowlistJws(badJws, allowKey.published.kid, nobleKeys, nowMs, noble)).rejects.toBeInstanceOf(AllowlistRejected);
  });

  it("matches WebCrypto SHA-256 digests for NFC UIDs and email CIDs", async () => {
    expect(await nfcHash("04a29f31c7d0e2", noble)).toBe(await nfcHash("04A29F31C7D0E2", webCryptoAdapter));
    expect(await emailCidHash("cid-sample-123", noble)).toBe(await emailCidHash("cid-sample-123", webCryptoAdapter));
  });
});

describe("MemoryScanStorage and ScanQueue", () => {
  it("enforces insert-once semantics, never regresses sent records, and prunes old done items", async () => {
    const storage = new MemoryScanStorage();
    const queue = new ScanQueue(storage);
    const base: QueueRecord = {
      idem_key: "k-1",
      at: 1000,
      user: USER_ID,
      assignment_id: ASG_ID,
      event_id: EVENT_ID,
      device_id: "scanner-mobile-1",
      offline: { idem_key: "k-1", checkpoint_id: CP_ID, presented: { medium: "nfc", uid: "04AABBCC" }, occurred_at: new Date(1000).toISOString(), clock_offset_ms: 0, offline: true, local_result: "admitted" },
      online: null,
      send_as: "offline",
      state: "pending",
      inflight_until: 0,
      next_at: 0,
      attempts: 0,
      decided_by: "local",
      shown: "admitted",
      outcome: null,
      rejection: null,
      synced_at: null,
      credential_key: "cred-1",
      checkpoint: { id: CP_ID, perimeter: true, zoneId: "z1", roomId: null },
      direction: "in",
      email_cid: null,
      undone: false,
      undo: null,
      display: { medium: "nfc", identifier: "04AA…BBCC", tier: "VIP", rooms: [], lastInAt: null },
    };

    expect(await queue.add(base)).toBe(true);
    expect(await queue.add({ ...base, attempts: 99 })).toBe(false);
    expect(await queue.depth()).toBe(1);

    await queue.markSent(
      "k-1",
      {
        idem_key: "k-1",
        scan_id: "66666666-6666-4666-8666-666666666666",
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
      2000,
    );
    // Sent records cannot regress to pending.
    await queue.update("k-1", (r) => ({ ...r, state: "pending" }));
    expect((await queue.all())[0]?.state).toBe("sent");

    // Pruning drops old sent records beyond `keep`, keeping unsent ones.
    await queue.add({ ...base, idem_key: "k-pending", at: 500 });
    await queue.prune(100_000, 10_000, 0);
    expect((await queue.all()).map((r) => r.idem_key)).toEqual(["k-pending"]);
  });
});

describe("ScannerRuntime end-to-end without DOM globals (mobile adapter path)", () => {
  it("hydrates async session, verifies allowlist via Noble Ed25519, decides offline, withholds undo, and syncs on reconnect", async () => {
    const noble = createNobleCryptoAdapter((len) => new Uint8Array(randomBytes(len)));
    const qrKey = await makeKey("qr");
    const allowKey = await makeKey("allowlist");
    const nowMs = Date.now();
    const nowS = Math.floor(nowMs / 1000);
    const ref = ref16(3);
    const bandUid = "04A29F31C7D0E2";
    const bandHash = await nfcHash(bandUid, noble);

    const allowPayload: AllowlistPayload = {
      event_id: EVENT_ID,
      checkpoint_id: CP_ID,
      shift_end: new Date(nowMs + 3600_000).toISOString(),
      revocation_epoch: 1,
      access_rules_version: 1,
      window_start: new Date(nowMs - 600_000).toISOString(),
      window_end: new Date(nowMs + 3600_000).toISOString(),
      issued_at: new Date(nowMs - 600_000).toISOString(),
      entries: [
        {
          credential_hash: ref,
          nfc_hashes: [bandHash],
          dead_nfc_hashes: [],
          tier: "VIP",
          permitted_room_ids: [ROOM_ID],
          perimeter_room_ids: [ROOM_ID],
          revoked: false,
          state: "active",
          qr_email_spent: false,
        },
      ],
    };
    const allowJws = await signAllowlist(allowKey, allowPayload);

    const assignment: StaffAssignment = {
      id: ASG_ID,
      user_id: USER_ID,
      checkpoint_id: CP_ID,
      shift_start: new Date(nowMs - 3600_000).toISOString(),
      shift_end: new Date(nowMs + 3600_000).toISOString(),
      event_id: EVENT_ID,
      handed_over_at: null,
      checkpoint: {
        id: CP_ID,
        label: "Main Gate",
        perimeter: true,
        direction: "in",
        zone_id: "zone-1",
        zone_name: "Ground",
        room_id: null,
        room_name: null,
      },
      event: { id: EVENT_ID, title: "Synan Live", slug: "synan-live", rooms: [{ room_id: ROOM_ID, name: "Main Hall" }] },
    };

    const syncedPayloads: unknown[] = [];
    const mockFetch: typeof globalThis.fetch = async (input, init) => {
      const u = new URL(String(input));
      const jsonRes = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

      if (u.pathname === "/api/v1/time") return jsonRes({ epoch_ms: Date.now(), qr_leeway_s: 5, undo_window_s: 60 });
      if (u.pathname === "/api/v1/auth/signing-keys") return jsonRes({ keys: [qrKey.published, allowKey.published], qr_leeway_s: 5, undo_window_s: 60 });
      if (u.pathname === "/api/v1/me/assignments") return jsonRes({ items: [assignment] });
      if (u.pathname === `/api/v1/events/${EVENT_ID}/allowlist`) return jsonRes({ kid: allowKey.published.kid, jws: allowJws });
      if (u.pathname === "/api/v1/gates/heartbeat") return jsonRes({ ok: true });
      if (u.pathname === "/api/v1/scans") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { scans: { idem_key: string; occurred_at: string }[] };
        syncedPayloads.push(body);
        return jsonRes({
          results: body.scans.map((s) => ({
            idem_key: s.idem_key,
            scan_id: crypto.randomUUID(),
            result: "admitted",
            carrier_kind: "nfc",
            replayed: false,
            tier: "VIP",
            room_id: null,
            permitted_room_ids: [ROOM_ID],
            last_in_at: null,
            corrected_at: s.occurred_at,
            alert_ids: [],
            late_synced: false,
          })),
          rejected: [],
        });
      }
      return jsonRes({ error: { code: "NOT_FOUND", message: u.pathname } }, 404);
    };

    // Async-only SessionStorage (like expo-secure-store).
    let storedSession: Session | null = {
      access_token: "tok-access",
      access_expires_at: nowMs + 3600_000,
      refresh_token: "tok-refresh",
      refresh_expires_at: nowMs + 86_400_000,
      sub: USER_ID,
      email: "guard@synan.test",
    };
    const asyncSessionStorage: SessionStorage = {
      async read() {
        return storedSession;
      },
      async write(s) {
        storedSession = s;
      },
    };

    const client = createScannerClient({ apiOrigin: "https://api.synan.test", storage: asyncSessionStorage, fetch: mockFetch });
    const storage = new MemoryScanStorage();
    let online = true;
    const netListeners = new Set<(up: boolean) => void>();

    let hostState: HostState = {
      gateId: null,
      scans: [],
      lastSyncAt: null,
      allowlistAt: null,
      clockOffsetMs: 0,
      apiReachable: true,
      forceOffline: false,
    };
    const host: Host = {
      get: () => hostState,
      patch: (p) => {
        hostState = { ...hostState, ...p };
      },
    };

    const rt = new ScannerRuntime({
      client,
      openStorage: async () => storage,
      crypto: noble,
      network: {
        isOnline: () => online,
        subscribe(l) {
          netListeners.add(l);
          return () => netListeners.delete(l);
        },
      },
      createWebSocket: () => {
        throw new Error("no ws in test");
      },
      disableTimers: true,
    });

    try {
      rt.connect(host);
      await rt.whenReady();
      await rt.loadGates();
      expect(rt.getApi().session?.sub).toBe(USER_ID);
      expect(rt.getApi().gates).toHaveLength(1);
      const gate = rt.getApi().gates[0]!;
      host.patch({ gateId: gate.id });
      await rt.refreshAllowlist(gate);
      expect(rt.getApi().allowlistTrust).toBe("inside");

      // Go offline and scan a signed portal QR: admitted locally via Noble Ed25519!
      online = false;
      const portalBuilt = buildSignedQr({ kind: "portal", kid: qrKey.qrKid, exp: nowS + 60, ttl: 60, ref });
      const qrData = portalBuilt.finish(await signWithKey(qrKey, portalBuilt.signed));
      const qrScan = await rt.decide({ medium: "qr", data: qrData }, gate);
      expect(qrScan.result).toBe("admitted");
      expect(qrScan.offline).toBe(true);
      expect(qrScan.synced).toBe(false);
      expect(qrScan.tier).toBe("VIP");

      // Undo the offline admission: withheld locally so it is never sent on reconnect.
      await rt.undo(qrScan.id);
      expect(hostState.scans.find((s) => s.id === qrScan.id)?.heldBack).toBe(true);

      // Scan the NFC wristband offline: admitted locally (previous QR was undone so not already_inside!).
      const nfcScan = await rt.decide({ medium: "nfc", uid: bandUid }, gate);
      expect(nfcScan.result).toBe("admitted");
      expect(nfcScan.offline).toBe(true);
      expect(nfcScan.synced).toBe(false);

      // Reconnect and drain the queue: only the NFC scan is sent, not the withheld QR scan.
      online = true;
      await rt.syncNow();
      expect(syncedPayloads).toHaveLength(1);
      const sentScans = (syncedPayloads[0] as { scans: { idem_key: string }[] }).scans;
      expect(sentScans.map((s) => s.idem_key)).toEqual([nfcScan.id]);
      expect(hostState.scans.find((s) => s.id === nfcScan.id)?.synced).toBe(true);
    } finally {
      rt.dispose();
      client.dispose();
    }
  });
});

describe("UID and API origin helpers", () => {
  it("normalises NFC UIDs and API origins cleanly", () => {
    expect(normaliseUid("04:a2:9f-31 c7d0e2")).toBe("04A29F31C7D0E2");
    expect(normaliseUid("not-hex")).toBeNull();
    expect(shortUid("04A29F31C7D0E2")).toBe("04A2…D0E2");
    expect(normalizeApiOrigin("https://api.synan.ug/api/v1/")).toBe("https://api.synan.ug");
    expect(restBaseFor("https://api.synan.ug/")).toBe("https://api.synan.ug/api/v1");
    expect(wsBaseFor("https://api.synan.ug/")).toBe("wss://api.synan.ug");
  });
});
