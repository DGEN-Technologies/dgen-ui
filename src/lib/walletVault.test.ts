import { describe, it, expect, beforeEach } from "vitest";
import * as bip39 from "bip39";
import { SecureStorage } from "./secureStorage";
import {
  WalletExistsError,
  archiveStoragePrefix,
  countArchivedWallets,
  hasWalletMarker,
  legacyMnemonicStorageKey,
  loadStoredWallet,
  mnemonicStorageKey,
  storeWallet,
} from "./walletVault";

// Phrases are generated fresh for every test and never printed: assertions
// compare with `===` so a failure does not echo a phrase into the log.
const newPhrase = () => bip39.generateMnemonic(128);
const PASSWORD = "current-device-key";

let n = 0;
const freshUser = () => `vault-test-user-${Date.now()}-${n++}`;

const storage = SecureStorage.getInstance();

const rawOf = async (userId: string) => {
  await storage.init();
  return JSON.stringify(await storage.readRaw(mnemonicStorageKey(userId)));
};

describe("walletVault (fail-safe recovery phrase storage)", () => {
  let userId: string;

  beforeEach(async () => {
    localStorage.clear();
    userId = freshUser();
    await storage.init();
  });

  it("reports none when nothing is stored and no wallet was used here", async () => {
    const result = await loadStoredWallet(PASSWORD, userId);
    expect(result.status).toBe("none");
  });

  it("saves and loads a wallet, and remembers it was used on this device", async () => {
    const phrase = newPhrase();
    await storeWallet(phrase, PASSWORD, userId);
    const result = await loadStoredWallet(PASSWORD, userId);
    expect(result.status).toBe("ready");
    expect(result.status === "ready" && result.mnemonic === phrase).toBe(true);
    expect(await hasWalletMarker(userId)).toBe(true);
  });

  it("reports unreadable (not none) when the record cannot be decrypted, and leaves it untouched", async () => {
    await storeWallet(newPhrase(), PASSWORD, userId);
    const before = await rawOf(userId);

    const result = await loadStoredWallet("a-different-key", userId);

    expect(result.status).toBe("unreadable");
    expect((await rawOf(userId)) === before).toBe(true);
  });

  it("refuses to overwrite a different stored wallet without replaceExisting", async () => {
    await storeWallet(newPhrase(), PASSWORD, userId);
    const before = await rawOf(userId);

    await expect(storeWallet(newPhrase(), PASSWORD, userId)).rejects.toThrow(
      WalletExistsError,
    );
    expect((await rawOf(userId)) === before).toBe(true);
  });

  it("refuses to overwrite an unreadable stored wallet without replaceExisting", async () => {
    await storeWallet(newPhrase(), "old-lost-key", userId);
    const before = await rawOf(userId);

    await expect(storeWallet(newPhrase(), PASSWORD, userId)).rejects.toThrow(
      WalletExistsError,
    );
    expect((await rawOf(userId)) === before).toBe(true);
  });

  it("treats saving the same phrase again as a no-op", async () => {
    const phrase = newPhrase();
    await storeWallet(phrase, PASSWORD, userId);
    await storeWallet(phrase, PASSWORD, userId);
    expect(await countArchivedWallets(userId)).toBe(0);
  });

  it("archives the old wallet before an explicit replace, and the archive still decrypts", async () => {
    const oldPhrase = newPhrase();
    const newOne = newPhrase();
    await storeWallet(oldPhrase, PASSWORD, userId);

    await storeWallet(newOne, PASSWORD, userId, { replaceExisting: true });

    const current = await loadStoredWallet(PASSWORD, userId);
    expect(current.status === "ready" && current.mnemonic === newOne).toBe(
      true,
    );
    const archives = await storage.listKeys(archiveStoragePrefix(userId));
    expect(archives).toHaveLength(1);
    await storage.unlock(PASSWORD, userId);
    expect((await storage.retrieve(archives[0])) === oldPhrase).toBe(true);
  });

  it("archives an unreadable wallet (never deletes it) when the user restores", async () => {
    await storeWallet(newPhrase(), "old-lost-key", userId);
    const before = await storage.readRaw(mnemonicStorageKey(userId));

    const restored = newPhrase();
    await storeWallet(restored, PASSWORD, userId, { replaceExisting: true });

    const archives = await storage.listKeys(archiveStoragePrefix(userId));
    expect(archives).toHaveLength(1);
    const archived = (await storage.readRaw(archives[0])) as any;
    expect(
      JSON.stringify(archived.data) === JSON.stringify((before as any).data),
    ).toBe(true);
    const current = await loadStoredWallet(PASSWORD, userId);
    expect(current.status === "ready" && current.mnemonic === restored).toBe(
      true,
    );
  });

  it("reports missing (restore, do not create) when a wallet used here has disappeared", async () => {
    await storeWallet(newPhrase(), PASSWORD, userId);
    await storage.remove(mnemonicStorageKey(userId));

    const result = await loadStoredWallet(PASSWORD, userId);
    expect(result.status).toBe("missing");
  });

  it("still reports missing after the login page clears localStorage", async () => {
    await storeWallet(newPhrase(), PASSWORD, userId);
    await storage.remove(mnemonicStorageKey(userId));
    localStorage.clear();

    const result = await loadStoredWallet(PASSWORD, userId);
    expect(result.status).toBe("missing");
  });

  it("migrates a wallet saved with a legacy key to the current key", async () => {
    const phrase = newPhrase();
    await storage.unlock(userId, userId); // legacy: userId used as the key
    await storage.store(legacyMnemonicStorageKey(userId), phrase);

    const first = await loadStoredWallet(PASSWORD, userId);
    expect(first.status === "ready" && first.migrated).toBe(true);
    expect(first.status === "ready" && first.mnemonic === phrase).toBe(true);

    await storage.unlock(PASSWORD, userId);
    expect(
      (await storage.retrieve(mnemonicStorageKey(userId))) === phrase,
    ).toBe(true);
  });

  it("reports unreadable when the decrypted value is not a valid phrase", async () => {
    await storage.unlock(PASSWORD, userId);
    await storage.store(mnemonicStorageKey(userId), "not a recovery phrase");
    const result = await loadStoredWallet(PASSWORD, userId);
    expect(result.status).toBe("unreadable");
  });

  it("reports unavailable when storage cannot be opened", async () => {
    const broken = {
      ...storage,
      init: async () => {
        throw new Error("IndexedDB blocked");
      },
    } as any;
    const result = await loadStoredWallet(PASSWORD, userId, broken);
    expect(result.status).toBe("unavailable");
  });

  it("puts the previous wallet back if the replacement cannot be read back", async () => {
    const oldPhrase = newPhrase();
    await storeWallet(oldPhrase, PASSWORD, userId);

    let stored = false;
    const flaky = {
      init: () => storage.init(),
      unlock: (p: string, u?: string) => storage.unlock(p, u),
      store: async (k: string, v: string) => {
        await storage.store(k, v);
        stored = true;
      },
      retrieve: async (k: string) => (stored ? null : storage.retrieve(k)),
      remove: (k: string) => storage.remove(k),
      hasRecord: (k: string) => storage.hasRecord(k),
      readRaw: (k: string) => storage.readRaw(k),
      writeRaw: (k: string, v: unknown) => storage.writeRaw(k, v),
      listKeys: (p: string) => storage.listKeys(p),
    };

    await expect(
      storeWallet(
        newPhrase(),
        PASSWORD,
        userId,
        { replaceExisting: true },
        flaky as any,
      ),
    ).rejects.toThrow();

    const current = await loadStoredWallet(PASSWORD, userId);
    expect(current.status === "ready" && current.mnemonic === oldPhrase).toBe(
      true,
    );
  });

  it("rejects an invalid phrase without touching storage", async () => {
    await expect(
      storeWallet("definitely not twelve valid words", PASSWORD, userId),
    ).rejects.toThrow("Invalid recovery phrase");
    expect(await storage.hasRecord(mnemonicStorageKey(userId))).toBe(false);
  });
});
