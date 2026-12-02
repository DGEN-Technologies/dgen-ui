import { describe, it, expect, beforeEach } from "vitest";
import * as bip39 from "bip39";
import { SecureStorage } from "./secureStorage";
import {
  archiveStoragePrefix,
  legacyMnemonicStorageKey,
  loadStoredWallet,
  mnemonicStorageKey,
  storeWallet,
} from "./walletVault";

// Migration to the PIN-unlocked key (doc/wallet-key-storage.md). Phrases are
// never printed: comparisons use === so failures do not echo them.
const newPhrase = () => bip39.generateMnemonic(128);
const OLD_KEY = "old-random-device-key";
const NEW_KEY = "dgen-unlock-v1:" + "ab".repeat(32);

let n = 0;
const freshUser = () => `unlock-mig-${Date.now()}-${n++}`;
const storage = SecureStorage.getInstance();

const putLegacy = async (userId: string, phrase: string, key = OLD_KEY) => {
  await storage.unlock(key, userId);
  await storage.store(legacyMnemonicStorageKey(userId), phrase);
};

const opts = (sessionId: string, retired?: { n: number }) => ({
  legacyPasswords: [OLD_KEY],
  sessionId,
  onLegacyRetired: () => {
    if (retired) retired.n++;
  },
});

describe("PIN unlock migration", () => {
  let userId: string;

  beforeEach(async () => {
    localStorage.clear();
    userId = freshUser();
    await storage.init();
  });

  it("re-encrypts to a NEW record, reads it back, and keeps the old one", async () => {
    const phrase = newPhrase();
    await putLegacy(userId, phrase);
    const oldRaw = JSON.stringify(
      await storage.readRaw(legacyMnemonicStorageKey(userId)),
    );

    const r = await loadStoredWallet(NEW_KEY, userId, storage, opts("start-1"));
    expect(r.status === "ready" && r.mnemonic === phrase && r.migrated).toBe(
      true,
    );
    // New record decrypts with the new key.
    await storage.unlock(NEW_KEY, userId);
    expect(
      (await storage.retrieve(mnemonicStorageKey(userId))) === phrase,
    ).toBe(true);
    // Old record untouched.
    expect(
      JSON.stringify(
        await storage.readRaw(legacyMnemonicStorageKey(userId)),
      ) === oldRaw,
    ).toBe(true);
  });

  it("keeps the old record during the same app start", async () => {
    const phrase = newPhrase();
    await putLegacy(userId, phrase);
    const retired = { n: 0 };
    await loadStoredWallet(NEW_KEY, userId, storage, opts("start-1", retired));
    const again = await loadStoredWallet(
      NEW_KEY,
      userId,
      storage,
      opts("start-1", retired),
    );
    expect(again.status === "ready" && !again.migrated).toBe(true);
    expect(await storage.hasRecord(legacyMnemonicStorageKey(userId))).toBe(
      true,
    );
    expect(retired.n).toBe(0);
  });

  it("removes the old record and key only after a read on a LATER start", async () => {
    const phrase = newPhrase();
    await putLegacy(userId, phrase);
    const retired = { n: 0 };
    await loadStoredWallet(NEW_KEY, userId, storage, opts("start-1", retired));
    const later = await loadStoredWallet(
      NEW_KEY,
      userId,
      storage,
      opts("start-2", retired),
    );
    expect(later.status === "ready" && later.mnemonic === phrase).toBe(true);
    expect(await storage.hasRecord(legacyMnemonicStorageKey(userId))).toBe(
      false,
    );
    expect(retired.n).toBe(1);
  });

  it("falls back to the old record when the new one fails, and archives the broken one", async () => {
    const phrase = newPhrase();
    await putLegacy(userId, phrase);
    // A new record that does not decrypt with the new key.
    await storage.unlock("some-other-key", userId);
    await storage.store(mnemonicStorageKey(userId), newPhrase());

    const r = await loadStoredWallet(NEW_KEY, userId, storage, opts("start-1"));
    expect(r.status === "ready" && r.mnemonic === phrase).toBe(true);
    expect((await storage.listKeys(archiveStoragePrefix(userId))).length).toBe(
      1,
    );
    expect(await storage.hasRecord(legacyMnemonicStorageKey(userId))).toBe(
      true,
    );
  });

  it("shows the recovery screen (unreadable) when both fail, and changes nothing", async () => {
    await putLegacy(userId, newPhrase(), "lost-key");
    await storage.unlock("other-lost-key", userId);
    await storage.store(mnemonicStorageKey(userId), newPhrase());
    const before = JSON.stringify([
      await storage.readRaw(mnemonicStorageKey(userId)),
      await storage.readRaw(legacyMnemonicStorageKey(userId)),
    ]);

    const r = await loadStoredWallet(NEW_KEY, userId, storage, opts("start-1"));
    expect(r.status).toBe("unreadable");
    const after = JSON.stringify([
      await storage.readRaw(mnemonicStorageKey(userId)),
      await storage.readRaw(legacyMnemonicStorageKey(userId)),
    ]);
    expect(after === before).toBe(true);
  });

  it("a wrong unlock secret never replaces the wallet", async () => {
    const phrase = newPhrase();
    await storeWallet(phrase, NEW_KEY, userId);
    const r = await loadStoredWallet(
      "dgen-unlock-v1:" + "cd".repeat(32),
      userId,
      storage,
      opts("start-1"),
    );
    expect(r.status).toBe("unreadable");
    const ok = await loadStoredWallet(
      NEW_KEY,
      userId,
      storage,
      opts("start-2"),
    );
    expect(ok.status === "ready" && ok.mnemonic === phrase).toBe(true);
  });

  it("keeps the old record if the new one cannot be read back", async () => {
    const phrase = newPhrase();
    await putLegacy(userId, phrase);
    const flaky = {
      init: () => storage.init(),
      unlock: (p: string, u?: string) => storage.unlock(p, u),
      store: (k: string, v: string) => storage.store(k, v),
      retrieve: async (k: string) =>
        k === mnemonicStorageKey(userId) ? null : storage.retrieve(k),
      remove: (k: string) => storage.remove(k),
      hasRecord: (k: string) => storage.hasRecord(k),
      readRaw: (k: string) => storage.readRaw(k),
      writeRaw: (k: string, v: unknown) => storage.writeRaw(k, v),
      listKeys: (p: string) => storage.listKeys(p),
    };
    const r = await loadStoredWallet(
      NEW_KEY,
      userId,
      flaky as any,
      opts("start-1"),
    );
    expect(r.status === "ready" && r.mnemonic === phrase && !r.migrated).toBe(
      true,
    );
    expect(await storage.hasRecord(mnemonicStorageKey(userId))).toBe(false);
    expect(await storage.hasRecord(legacyMnemonicStorageKey(userId))).toBe(
      true,
    );
  });

  it("new wallets are written only under the new key", async () => {
    await storeWallet(newPhrase(), NEW_KEY, userId);
    expect(await storage.hasRecord(mnemonicStorageKey(userId))).toBe(true);
    expect(await storage.hasRecord(legacyMnemonicStorageKey(userId))).toBe(
      false,
    );
  });

  it("restoring over a migrated wallet archives both records and drops the old fallback", async () => {
    await putLegacy(userId, newPhrase());
    await loadStoredWallet(NEW_KEY, userId, storage, opts("start-1"));
    const restored = newPhrase();
    await storeWallet(
      restored,
      NEW_KEY,
      userId,
      { replaceExisting: true },
      storage,
      opts("start-1"),
    );
    expect(await storage.hasRecord(legacyMnemonicStorageKey(userId))).toBe(
      false,
    );
    expect((await storage.listKeys(archiveStoragePrefix(userId))).length).toBe(
      2,
    );
    const r = await loadStoredWallet(NEW_KEY, userId, storage, opts("start-2"));
    expect(r.status === "ready" && r.mnemonic === restored).toBe(true);
  });
});
