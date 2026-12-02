/**
 * Fail-safe storage for the wallet recovery phrase.
 *
 * Rules this module enforces (see the Nov 2026 security review, finding C1):
 *
 * 1. A stored wallet record is NEVER overwritten or deleted implicitly. If a
 *    record exists but cannot be decrypted, the caller gets "unreadable" and
 *    must show a recovery screen. Nothing here ever generates a phrase.
 * 2. Replacing a stored wallet needs an explicit `replaceExisting` flag, and
 *    even then the old encrypted record is first copied to an archive key so
 *    it can still be recovered later.
 * 3. A non-secret marker (IndexedDB and localStorage) remembers that a wallet was used on this
 *    device, so a record that disappears (storage eviction) is reported as
 *    "missing" (restore it) rather than "none" (brand new user).
 *
 * Nothing in this module logs or returns a phrase except through the
 * `ready` result of `loadStoredWallet`.
 */
import * as bip39 from "bip39";
import { SecureStorage } from "./secureStorage";

export type LoadResult =
  | { status: "ready"; mnemonic: string; migrated: boolean }
  | { status: "none" }
  | { status: "missing" }
  | { status: "unreadable"; reason: "decrypt-failed" | "invalid-phrase" }
  | { status: "unavailable"; reason: string };

export class WalletExistsError extends Error {
  code = "WALLET_EXISTS";
  constructor(
    message = "A different wallet is already saved on this device. It was not changed.",
  ) {
    super(message);
    this.name = "WalletExistsError";
  }
}

type Storage = Pick<
  SecureStorage,
  | "init"
  | "unlock"
  | "store"
  | "retrieve"
  | "remove"
  | "hasRecord"
  | "readRaw"
  | "writeRaw"
  | "listKeys"
>;

const defaultStorage = (): Storage => SecureStorage.getInstance();

/**
 * Current record: encrypted with the PIN-unlocked key (see walletUnlock.ts,
 * security review H1).
 */
export const mnemonicStorageKey = (userId: string) =>
  `walletMnemonicV2_${userId}`;
/**
 * Previous record: encrypted with a random key kept next to it on the device
 * (or, in very old builds, a key made from the user id). Read only as a
 * fallback, and removed once the current record has been read on a later
 * app start.
 */
export const legacyMnemonicStorageKey = (userId: string) =>
  `walletMnemonic_${userId}`;
const migrationMetaKey = (userId: string) => `walletMnemonicV2Meta_${userId}`;
export const archiveStoragePrefix = (userId: string) =>
  `walletMnemonicArchive_${userId}_`;
const markerKey = (userId: string) => `dgen_wallet_marker_${userId}`;

/** Normalise whitespace and case the way the restore forms do. */
export const normalizePhrase = (phrase: string) =>
  phrase.trim().toLowerCase().split(/\s+/).join(" ");

const getLocalStorage = (): globalThis.Storage | null => {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
};

const markerRecordKey = (userId: string) => `walletMarker_${userId}`;

/**
 * True when this device has had a wallet for `userId` before. The marker is
 * kept both in IndexedDB (survives the localStorage.clear() done on the
 * login page) and in localStorage (survives an IndexedDB reset).
 */
export const hasWalletMarker = async (
  userId: string,
  storage: Storage = defaultStorage(),
): Promise<boolean> => {
  const ls = getLocalStorage();
  try {
    if (ls?.getItem(markerKey(userId))) return true;
  } catch {
    // ignore
  }
  try {
    await storage.init();
    return await storage.hasRecord(markerRecordKey(userId));
  } catch {
    return false;
  }
};

const setWalletMarker = async (
  userId: string,
  storage: Storage = defaultStorage(),
) => {
  const value = JSON.stringify({ since: new Date().toISOString() });
  const ls = getLocalStorage();
  try {
    if (ls && !ls.getItem(markerKey(userId)))
      ls.setItem(markerKey(userId), value);
  } catch {
    // Marker is best effort; the encrypted record is the source of truth.
  }
  try {
    if (!(await storage.hasRecord(markerRecordKey(userId)))) {
      await storage.writeRaw(markerRecordKey(userId), value);
    }
  } catch {
    // best effort
  }
};

/**
 * Ask the browser not to evict wallet storage (Safari, low disk). Best
 * effort: returns false when unsupported or refused.
 */
export const requestPersistentStorage = async (): Promise<boolean> => {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.persist) {
      return false;
    }
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
};

export type LoadOptions = {
  /** Keys the previous record may be encrypted with (old random key). */
  legacyPasswords?: string[];
  /** Id of this app start. The previous record is only removed once the
   * current one has been read in a DIFFERENT app start than the one that
   * wrote it. */
  sessionId?: string;
  /** Called after the previous record is removed (drop the old key). */
  onLegacyRetired?: () => Promise<void> | void;
};

const decryptRecord = async (
  storage: Storage,
  password: string,
  userId: string,
  key: string,
): Promise<string | null> => {
  try {
    await storage.unlock(password, userId);
    return await storage.retrieve(key);
  } catch {
    return null;
  }
};

/**
 * Encrypt the phrase under the current key into the current record, read it
 * back, and only keep it if it matches. Never touches the previous record.
 * A current record that exists but could not be read is archived first,
 * never overwritten.
 */
const writeCurrentRecord = async (
  storage: Storage,
  phrase: string,
  password: string,
  userId: string,
  sessionId: string,
): Promise<boolean> => {
  const key = mnemonicStorageKey(userId);
  const before = await storage.readRaw(key);
  if (before !== undefined && before !== null) {
    await archiveRecord(storage, key, userId, "unreadable-new-record");
  }
  try {
    await storage.unlock(password, userId);
    await storage.store(key, phrase);
    const check = await storage.retrieve(key);
    if (check !== null && normalizePhrase(check) === phrase) {
      await storage.writeRaw(migrationMetaKey(userId), {
        writtenSession: sessionId,
        writtenAt: new Date().toISOString(),
      });
      return true;
    }
  } catch {
    // fall through to roll back
  }
  if (before !== undefined && before !== null) {
    await storage.writeRaw(key, before).catch(() => {});
  } else {
    await storage.remove(key).catch(() => {});
  }
  return false;
};

/**
 * Remove the previous record once the current one has been read on a later
 * app start than the one that wrote it.
 */
const maybeRetireLegacy = async (
  storage: Storage,
  userId: string,
  sessionId: string,
  options: LoadOptions,
) => {
  try {
    if (!(await storage.hasRecord(legacyMnemonicStorageKey(userId)))) return;
    const meta = (await storage.readRaw(migrationMetaKey(userId))) as {
      writtenSession?: string;
    } | null;
    if (!meta?.writtenSession || meta.writtenSession === sessionId) return;
    await storage.remove(legacyMnemonicStorageKey(userId));
    await options.onLegacyRetired?.();
  } catch {
    // Best effort: keeping the previous record a little longer is safe.
  }
};

const defaultSessionId = (() => {
  const bytes = new Uint8Array(8);
  globalThis.crypto?.getRandomValues?.(bytes);
  return `${Date.now().toString(36)}-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
})();

/**
 * Read the stored wallet. Never creates, replaces or deletes a wallet.
 *
 * Order (doc/wallet-key-storage.md, migration plan):
 * 1. The current record with the current (PIN-unlocked) key.
 * 2. If that is missing or cannot be read: the previous record with the
 *    previous keys. When that works, the phrase is written to the current
 *    record (read back to check) and the previous record is KEPT.
 * 3. If both fail: "unreadable", so the recovery screen shows. Never a new
 *    phrase.
 * The previous record is removed only after the current record has been
 * read on a later app start.
 */
export const loadStoredWallet = async (
  password: string,
  userId: string,
  storage: Storage = defaultStorage(),
  options: LoadOptions = {},
): Promise<LoadResult> => {
  const key = mnemonicStorageKey(userId);
  const legacyKey = legacyMnemonicStorageKey(userId);
  const sessionId = options.sessionId || defaultSessionId;

  let hasCurrent: boolean;
  let hasLegacy: boolean;
  try {
    await storage.init();
    hasCurrent = await storage.hasRecord(key);
    hasLegacy = await storage.hasRecord(legacyKey);
  } catch (error) {
    return {
      status: "unavailable",
      reason: error instanceof Error ? error.message : "storage error",
    };
  }

  if (!hasCurrent && !hasLegacy) {
    return {
      status: (await hasWalletMarker(userId, storage)) ? "missing" : "none",
    };
  }

  let invalidPhrase = false;

  if (hasCurrent) {
    const value = await decryptRecord(storage, password, userId, key);
    if (value !== null) {
      const phrase = normalizePhrase(value);
      if (bip39.validateMnemonic(phrase)) {
        await maybeRetireLegacy(storage, userId, sessionId, options);
        await storage.unlock(password, userId).catch(() => {});
        await setWalletMarker(userId, storage);
        return { status: "ready", mnemonic: phrase, migrated: false };
      }
      invalidPhrase = true;
    }
  }

  if (hasLegacy) {
    const candidates = [
      ...(options.legacyPasswords || []).filter(Boolean),
      userId,
      `wallet-key-${userId}`,
    ];
    for (const candidate of candidates) {
      const value = await decryptRecord(storage, candidate, userId, legacyKey);
      if (value === null) continue;
      const phrase = normalizePhrase(value);
      if (!bip39.validateMnemonic(phrase)) {
        invalidPhrase = true;
        break;
      }
      const migrated = await writeCurrentRecord(
        storage,
        phrase,
        password,
        userId,
        sessionId,
      );
      await storage.unlock(password, userId).catch(() => {});
      await setWalletMarker(userId, storage);
      return { status: "ready", mnemonic: phrase, migrated };
    }
  }

  await storage.unlock(password, userId).catch(() => {});
  return {
    status: "unreadable",
    reason: invalidPhrase ? "invalid-phrase" : "decrypt-failed",
  };
};

const archiveRecord = async (
  storage: Storage,
  key: string,
  userId: string,
  reason: string,
): Promise<string | null> => {
  const raw = await storage.readRaw(key);
  if (raw === undefined || raw === null) return null;
  const archiveKey = `${archiveStoragePrefix(userId)}${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const record =
    typeof raw === "object"
      ? {
          ...(raw as object),
          archivedAt: new Date().toISOString(),
          reason,
          from: key,
        }
      : { value: raw, archivedAt: new Date().toISOString(), reason, from: key };
  await storage.writeRaw(archiveKey, record);
  if (!(await storage.hasRecord(archiveKey))) {
    throw new Error("Could not archive the existing wallet. Nothing changed.");
  }
  return archiveKey;
};

/**
 * Copy the current encrypted record to an archive key. Returns the archive
 * key, or null when there was nothing to archive.
 */
export const archiveStoredWallet = async (
  userId: string,
  reason: string,
  storage: Storage = defaultStorage(),
): Promise<string | null> => {
  await storage.init();
  const legacy = await archiveRecord(
    storage,
    legacyMnemonicStorageKey(userId),
    userId,
    reason,
  );
  const current = await archiveRecord(
    storage,
    mnemonicStorageKey(userId),
    userId,
    reason,
  );
  return current || legacy;
};

/** Remove both wallet records. Only call after archiveStoredWallet. */
export const removeStoredWalletRecords = async (
  userId: string,
  storage: Storage = defaultStorage(),
) => {
  await storage.init();
  await storage.remove(mnemonicStorageKey(userId));
  await storage.remove(legacyMnemonicStorageKey(userId));
  await storage.remove(migrationMetaKey(userId)).catch(() => {});
};

/** Number of archived (replaced or unreadable) wallet records kept. */
export const countArchivedWallets = async (
  userId: string,
  storage: Storage = defaultStorage(),
): Promise<number> => {
  await storage.init();
  return (await storage.listKeys(archiveStoragePrefix(userId))).length;
};

/**
 * Save a recovery phrase.
 *
 * - No wallet stored: saves it.
 * - The same phrase is already stored: no change.
 * - A different or unreadable wallet is stored: throws WalletExistsError
 *   unless `replaceExisting` is true. With `replaceExisting`, the old record
 *   is archived first and restored if the new one cannot be read back.
 */
export const storeWallet = async (
  mnemonic: string,
  password: string,
  userId: string,
  options: { replaceExisting?: boolean } = {},
  storage: Storage = defaultStorage(),
  loadOptions: LoadOptions = {},
): Promise<void> => {
  const phrase = normalizePhrase(mnemonic || "");
  if (!bip39.validateMnemonic(phrase)) {
    throw new Error("Invalid recovery phrase");
  }

  await storage.init();
  const key = mnemonicStorageKey(userId);
  const legacyKey = legacyMnemonicStorageKey(userId);
  let previous: unknown = undefined;
  let previousLegacy: unknown = undefined;

  const hasCurrent = await storage.hasRecord(key);
  const hasLegacy = await storage.hasRecord(legacyKey);
  if (hasCurrent || hasLegacy) {
    const current = await loadStoredWallet(
      password,
      userId,
      storage,
      loadOptions,
    );
    if (current.status === "ready" && current.mnemonic === phrase) {
      await setWalletMarker(userId, storage);
      return;
    }
    if (!options.replaceExisting) {
      throw new WalletExistsError();
    }
    previous = await storage.readRaw(key);
    previousLegacy = await storage.readRaw(legacyKey);
    await archiveStoredWallet(
      userId,
      current.status === "ready" ? "replaced" : "unreadable",
      storage,
    );
  }

  try {
    await storage.unlock(password, userId);
    await storage.store(key, phrase);
    const check = await storage.retrieve(key);
    if (check === null || normalizePhrase(check) !== phrase) {
      throw new Error("Wallet could not be saved safely");
    }
  } catch (error) {
    // Put the previous record back (it is also in the archive).
    if (previous !== undefined && previous !== null) {
      await storage.writeRaw(key, previous).catch(() => {});
    } else {
      await storage.remove(key).catch(() => {});
    }
    throw error;
  }

  // The replaced wallet's previous record must not come back as a fallback.
  // It is in the archive.
  if (previousLegacy !== undefined && previousLegacy !== null) {
    await storage.remove(legacyKey).catch(() => {});
  }
  await storage.remove(migrationMetaKey(userId)).catch(() => {});

  await setWalletMarker(userId, storage);
};
