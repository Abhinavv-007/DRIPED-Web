import type { RightsDirectoryEntry, RightsRequest, RightsState, RightType } from "./types";
import { sha256 } from "@noble/hashes/sha2.js";
import { messageCommitment } from "@driped/rights";
import { replayLocalRightsState } from "./local-state";

const DB_PREFIX = "driped-rights-";
const DB_VERSION = 1;
const STORE_NAME = "requests";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface LocalRightsEvent {
  id?: string;
  step?: string;
  index?: number;
  commitment?: string;
  event: string;
  at: number;
  raw?: Uint8Array;
  salt?: Uint8Array;
  receipt?: unknown;
  dkimResult?: unknown;
  unsatisfactory?: boolean;
  penaltyAcknowledged?: boolean;
  replyDays?: number;
  receivedAt?: number;
  gmailDate?: number;
  gmailMessageId?: string;
  threadId?: string;
  emailHash?: string;
}

export interface LocalRightsRequest {
  id: string;
  token: string;
  company: string;
  type: RightType;
  createdAt: number;
  state: RightsState;
  events: LocalRightsEvent[];
  directory?: RightsDirectoryEntry;
}

function dbNameForUser(uid: string): string {
  if (!uid) throw new Error("Rights storage requires an authenticated user.");
  return `${DB_PREFIX}${Array.from(sha256(encoder.encode(uid)), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function openDb(uid: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(dbNameForUser(uid), DB_VERSION);
    opening.onupgradeneeded = () => {
      const db = opening.result;
      db.createObjectStore(STORE_NAME, { keyPath: "id" });
    };
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
}

async function withStore<T>(
  uid: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb(uid);
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode);
      const request = run(transaction.objectStore(STORE_NAME));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const rightsStore = {
  get(uid: string, id: string) {
    return withStore<LocalRightsRequest | undefined>(uid, "readonly", (store) => store.get(id));
  },
  list(uid: string) {
    return withStore<LocalRightsRequest[]>(uid, "readonly", (store) => store.getAll());
  },
  put(uid: string, request: LocalRightsRequest) {
    return withStore<IDBValidKey>(uid, "readwrite", (store) => store.put(request));
  },
  async update(uid: string, id: string, mutate: (value: LocalRightsRequest) => LocalRightsRequest) {
    const existing = await this.get(uid, id);
    if (!existing) return;
    await this.put(uid, mutate(existing));
  },
  delete(uid: string, id: string) {
    return withStore<undefined>(uid, "readwrite", (store) => store.delete(id));
  },
  async findForReceipt(uid: string, emailHash: string, gmailMessageId: string | null) {
    const all = await this.list(uid);
    for (const record of all) {
      for (const event of record.events) {
        if (
          (gmailMessageId && event.gmailMessageId === gmailMessageId) ||
          (emailHash && event.emailHash === emailHash)
        ) {
          return { request: record, event };
        }
      }
    }
    return null;
  },
};

export interface RightsBackup {
  version: 1;
  kdf: "PBKDF2-SHA256";
  iterations: 600000;
  salt: string;
  iv: string;
  ciphertext: string;
}

export interface RightsBackupImportResult {
  importedRecords: number;
  importedEvents: number;
  conflicts: number;
}

function eventKey(event: LocalRightsEvent): string {
  if (event.id) return `id:${event.id}`;
  if (event.step !== undefined && event.index !== undefined) return `step:${event.step}:${event.index}`;
  if (event.gmailMessageId) return `${event.event}:gmail:${event.gmailMessageId}`;
  return `${event.event}:at:${event.at}`;
}

function eventCommitment(event: LocalRightsEvent): string {
  if (event.commitment) return event.commitment;
  if (
    event.raw && event.salt &&
    ArrayBuffer.isView(event.raw) && ArrayBuffer.isView(event.salt) &&
    event.salt.length === 32
  ) {
    return messageCommitment(new Uint8Array(event.raw), new Uint8Array(event.salt));
  }
  return JSON.stringify(event.receipt ?? null);
}

function toBase64(value: Uint8Array): string {
  let binary = "";
  value.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function backupKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt.slice().buffer as ArrayBuffer, iterations: 600_000 },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function exportRightsBackup(uid: string, passphrase: string): Promise<Blob> {
  if (passphrase.length < 12) throw new Error("Use a backup passphrase with at least 12 characters.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await backupKey(passphrase, salt);
  const records = await rightsStore.list(uid);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoder.encode(JSON.stringify(records, (_name, value: unknown) =>
      ArrayBuffer.isView(value) && value.constructor.name === "Uint8Array"
        ? { $bytes: toBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) }
        : value,
    )),
  );
  const backup: RightsBackup = {
    version: 1,
    kdf: "PBKDF2-SHA256",
    iterations: 600_000,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
  return new Blob([JSON.stringify(backup)], { type: "application/vnd.driped.rights-backup+json" });
}

export async function importRightsBackup(
  uid: string,
  file: Blob,
  passphrase: string,
): Promise<RightsBackupImportResult> {
  const backup = JSON.parse(await file.text()) as RightsBackup;
  if (backup.version !== 1 || backup.kdf !== "PBKDF2-SHA256" || backup.iterations !== 600_000) {
    throw new Error("Unsupported Rights backup format.");
  }
  const key = await backupKey(passphrase, fromBase64(backup.salt));
  const clear = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(backup.iv).buffer as ArrayBuffer },
    key,
    fromBase64(backup.ciphertext).buffer as ArrayBuffer,
  );
  const records = JSON.parse(decoder.decode(clear), (_name, value: unknown) => {
    if (value && typeof value === "object" && "$bytes" in value) {
      return fromBase64((value as { $bytes: string }).$bytes);
    }
    return value;
  }) as LocalRightsRequest[];
  if (!Array.isArray(records) || records.some((record) => !record.id || !record.token || !Array.isArray(record.events))) {
    throw new Error("Invalid Rights backup contents.");
  }
  const result: RightsBackupImportResult = { importedRecords: 0, importedEvents: 0, conflicts: 0 };
  for (const record of records) {
    const local = await rightsStore.get(uid, record.id);
    if (!local) {
      await rightsStore.put(uid, { ...record, state: replayLocalRightsState(record) });
      result.importedRecords += 1;
      result.importedEvents += record.events.length;
      continue;
    }
    const existingByKey = new Map(local.events.map((event) => [eventKey(event), event]));
    const mergedEvents = [...local.events];
    for (const importedEvent of record.events) {
      const key = eventKey(importedEvent);
      const existing = existingByKey.get(key);
      if (!existing) {
        mergedEvents.push(importedEvent);
        existingByKey.set(key, importedEvent);
        result.importedEvents += 1;
      } else if (eventCommitment(existing) !== eventCommitment(importedEvent)) {
        result.conflicts += 1;
      }
    }
    const merged = { ...local, events: mergedEvents };
    await rightsStore.put(uid, { ...merged, state: replayLocalRightsState(merged) });
  }
  return result;
}

export function requestFromApi(request: RightsRequest, company: string): LocalRightsRequest {
  return {
    id: request.id,
    token: request.token,
    company,
    type: request.type,
    createdAt: request.createdAt,
    state: request.state,
    events: [],
  };
}
