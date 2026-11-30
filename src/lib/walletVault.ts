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

export const mnemonicStorageKey = (userId: string) =>
  `walletMnemonic_${userId}`;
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

const decryptWith = async (
  storage: Storage,
  password: string,
  userId: string,
): Promise<string | null> => {
  await storage.unlock(password, userId);
  return storage.retrieve(mnemonicStorageKey(userId));
};

/**
 * Re-encrypt a phrase that was read with a legacy key under the current key.
 * The original record is kept until the new one is proven readable; if the
 * read back does not match, the original is written back untouched.
 */
const migrateRecord = async (
  storage: Storage,
  phrase: string,
  password: string,
  userId: string,
): Promise<boolean> => {
  const key = mnemonicStorageKey(userId);
  const original = await storage.readRaw(key);
  try {
    await storage.unlock(password, userId);
    await storage.store(key, phrase);
    const check = await storage.retrieve(key);
    if (check !== null && normalizePhrase(check) === phrase) return true;
  } catch {
    // fall through to roll back
  }
  await storage.writeRaw(key, original);
  return false;
};

/**
 * Read the stored wallet. Never creates, replaces or deletes anything except
 * re-encrypting a legacy record (with verified roll back).
 */
export const loadStoredWallet = async (
  password: string,
  userId: string,
  storage: Storage = defaultStorage(),
): Promise<LoadResult> => {
  const key = mnemonicStorageKey(userId);

  let exists: boolean;
  try {
    await storage.init();
    exists = await storage.hasRecord(key);
  } catch (error) {
    return {
      status: "unavailable",
      reason: error instanceof Error ? error.message : "storage error",
    };
  }

  if (!exists) {
    return {
      status: (await hasWalletMarker(userId, storage)) ? "missing" : "none",
    };
  }

  // Current key first, then the two legacy keys older builds used.
  const candidates: Array<{ password: string; legacy: boolean }> = [
    { password, legacy: false },
    { password: userId, legacy: true },
    { password: `wallet-key-${userId}`, legacy: true },
  ];

  for (const candidate of candidates) {
    let value: string | null = null;
    try {
      value = await decryptWith(storage, candidate.password, userId);
    } catch {
      value = null;
    }
    if (value === null) continue;

    const phrase = normalizePhrase(value);
    if (!bip39.validateMnemonic(phrase)) {
      await storage.unlock(password, userId).catch(() => {});
      return { status: "unreadable", reason: "invalid-phrase" };
    }

    let migrated = false;
    if (candidate.legacy) {
      migrated = await migrateRecord(storage, phrase, password, userId);
    }
    await storage.unlock(password, userId).catch(() => {});
    await setWalletMarker(userId, storage);
    return { status: "ready", mnemonic: phrase, migrated };
  }

  await storage.unlock(password, userId).catch(() => {});
  return { status: "unreadable", reason: "decrypt-failed" };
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
  const key = mnemonicStorageKey(userId);
  const raw = await storage.readRaw(key);
  if (raw === undefined || raw === null) return null;

  const archiveKey = `${archiveStoragePrefix(userId)}${Date.now()}`;
  const record =
    typeof raw === "object"
      ? { ...(raw as object), archivedAt: new Date().toISOString(), reason }
      : { value: raw, archivedAt: new Date().toISOString(), reason };
  await storage.writeRaw(archiveKey, record);

  if (!(await storage.hasRecord(archiveKey))) {
    throw new Error("Could not archive the existing wallet. Nothing changed.");
  }
  return archiveKey;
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
): Promise<void> => {
  const phrase = normalizePhrase(mnemonic || "");
  if (!bip39.validateMnemonic(phrase)) {
    throw new Error("Invalid recovery phrase");
  }

  await storage.init();
  const key = mnemonicStorageKey(userId);
  let previous: unknown = undefined;

  if (await storage.hasRecord(key)) {
    const current = await loadStoredWallet(password, userId, storage);
    if (current.status === "ready" && current.mnemonic === phrase) {
      await setWalletMarker(userId, storage);
      return;
    }
    if (!options.replaceExisting) {
      throw new WalletExistsError();
    }
    previous = await storage.readRaw(key);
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
    if (previous !== undefined) {
      await storage.writeRaw(key, previous).catch(() => {});
    } else {
      await storage.remove(key).catch(() => {});
    }
    throw error;
  }

  await setWalletMarker(userId, storage);
};
