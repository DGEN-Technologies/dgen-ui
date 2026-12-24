export const MIN_LOCK_TIMEOUT_MS = 60_000;
export const MAX_LOCK_TIMEOUT_MS = 86_400_000;
export const DEFAULT_LOCK_TIMEOUT_MS = 15 * 60 * 1000;
export const PBKDF2_ITERATIONS_V2 = 100_000;
export const PBKDF2_ITERATIONS_V3 = 600_000;

export function clampLockTimeout(milliseconds: number): number {
  if (!Number.isFinite(milliseconds)) return DEFAULT_LOCK_TIMEOUT_MS;
  return Math.min(
    MAX_LOCK_TIMEOUT_MS,
    Math.max(MIN_LOCK_TIMEOUT_MS, Math.round(milliseconds)),
  );
}

export class SecureStorage {
  private static instance: SecureStorage;
  private db: IDBDatabase | null = null;
  private encryptionKey: CryptoKey | null = null;
  private legacyV2Key: CryptoKey | null = null;
  private lockTimer: number | null = null;
  private locking = false;
  private lockListeners = new Set<() => void>();
  private readonly DB_NAME = "dgen_secure";
  private readonly STORE_NAME = "vault";
  private lockTimeout: number = DEFAULT_LOCK_TIMEOUT_MS;

  private static readonly TIMEOUT_KEY = "dgen_lock_timeout_ms";

  private constructor() {
    // Keep the auto-lock choice across reloads so Security shows, and the
    // timer uses, what the user picked.
    try {
      if (typeof localStorage !== "undefined") {
        const saved = Number(localStorage.getItem(SecureStorage.TIMEOUT_KEY));
        if (
          Number.isFinite(saved) &&
          saved >= MIN_LOCK_TIMEOUT_MS &&
          saved <= MAX_LOCK_TIMEOUT_MS
        ) {
          this.lockTimeout = saved;
        }
      }
    } catch {
      // storage unavailable: keep the default
    }
  }

  static getInstance(): SecureStorage {
    if (!SecureStorage.instance) {
      SecureStorage.instance = new SecureStorage();
    }
    return SecureStorage.instance;
  }

  /** Register a callback invoked whenever storage locks (including idle timeout). */
  onLock(listener: () => void): () => void {
    this.lockListeners.add(listener);
    return () => this.lockListeners.delete(listener);
  }

  async init(): Promise<void> {
    if (!this.checkBrowserSupport()) {
      throw new Error("Browser does not support required crypto APIs");
    }

    if (typeof indexedDB === "undefined") {
      console.warn("IndexedDB not available in test environment");
      return;
    }

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.DB_NAME, 1);

      request.onerror = () => reject(new Error("Failed to open database"));

      request.onsuccess = () => {
        this.db = request.result;
        resolve();
      };

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(this.STORE_NAME)) {
          db.createObjectStore(this.STORE_NAME);
        }
      };
    });
  }

  private checkBrowserSupport(): boolean {
    if (typeof window === "undefined") {
      return typeof globalThis.crypto?.subtle !== "undefined";
    }
    return !!(window.crypto?.subtle && window.indexedDB);
  }

  async unlock(password: string, userId?: string): Promise<boolean> {
    // Use user-specific salt for better isolation
    const saltKey = userId ? `salt_${userId}` : "salt";
    const salt = await this.getSalt(saltKey);
    const [v3Key, v2Key] = await Promise.all([
      this.deriveKey(password, salt, PBKDF2_ITERATIONS_V3),
      this.deriveKey(password, salt, PBKDF2_ITERATIONS_V2),
    ]);
    this.encryptionKey = v3Key;
    this.legacyV2Key = v2Key;
    this.resetLockTimer();
    return true;
  }

  async lock(): Promise<void> {
    const wasUnlocked =
      this.encryptionKey !== null || this.legacyV2Key !== null;
    this.encryptionKey = null;
    this.legacyV2Key = null;
    if (this.lockTimer) {
      clearTimeout(this.lockTimer);
      this.lockTimer = null;
    }
    this.clearMemory();

    if (wasUnlocked && !this.locking) {
      this.locking = true;
      try {
        for (const listener of this.lockListeners) {
          try {
            listener();
          } catch {
            // ignore listener errors
          }
        }
      } finally {
        this.locking = false;
      }
    }
  }

  private clearMemory(): void {
    if (
      typeof window !== "undefined" &&
      typeof (window as any).gc === "function"
    ) {
      (window as any).gc();
    }
  }

  resetLockTimer(): void {
    // Only an unlocked vault has a timer to restart.
    if (!this.encryptionKey) return;
    if (this.lockTimer) clearTimeout(this.lockTimer);
    if (typeof window === "undefined") return;
    this.lockTimer = window.setTimeout(() => {
      void this.lock();
    }, this.lockTimeout);
  }

  // Set lock timeout (in milliseconds), clamped to [1 minute, 24 hours]
  setLockTimeout(milliseconds: number): void {
    const clamped = clampLockTimeout(milliseconds);
    this.lockTimeout = clamped;
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(SecureStorage.TIMEOUT_KEY, String(clamped));
      }
    } catch {
      // storage unavailable: the choice lasts until reload
    }
    // Reset timer with new timeout if already running
    if (this.encryptionKey && this.lockTimer) {
      this.resetLockTimer();
    }
  }

  // Get current lock timeout
  getLockTimeout(): number {
    return this.lockTimeout;
  }

  private async getSalt(saltKey: string = "salt"): Promise<Uint8Array> {
    if (!this.db) throw new Error("Database not initialized");

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction([this.STORE_NAME], "readonly");
      const store = transaction.objectStore(this.STORE_NAME);
      const request = store.get(saltKey);

      request.onsuccess = async () => {
        if (request.result) {
          resolve(new Uint8Array(request.result));
        } else {
          const cryptoObj =
            typeof window !== "undefined" ? window.crypto : globalThis.crypto;
          const salt = cryptoObj.getRandomValues(new Uint8Array(16));
          await this.storeSalt(salt, saltKey);
          resolve(salt);
        }
      };

      request.onerror = () => reject(new Error("Failed to get salt"));
    });
  }

  private async storeSalt(
    salt: Uint8Array,
    saltKey: string = "salt",
  ): Promise<void> {
    if (!this.db) throw new Error("Database not initialized");

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction([this.STORE_NAME], "readwrite");
      const store = transaction.objectStore(this.STORE_NAME);
      const request = store.put(Array.from(salt), saltKey);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error("Failed to store salt"));
    });
  }

  private async deriveKey(
    password: string,
    salt: Uint8Array,
    iterations: number = PBKDF2_ITERATIONS_V3,
  ): Promise<CryptoKey> {
    const cryptoObj =
      typeof window !== "undefined" ? window.crypto : globalThis.crypto;
    const encoder = new TextEncoder();
    const keyMaterial = await cryptoObj.subtle.importKey(
      "raw",
      encoder.encode(password),
      "PBKDF2",
      false,
      ["deriveKey"],
    );

    return cryptoObj.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt,
        iterations,
        hash: "SHA-256",
      },
      keyMaterial,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }

  async store(key: string, value: string): Promise<void> {
    if (!this.encryptionKey) throw new Error("Storage locked");
    if (!this.db) throw new Error("Database not initialized");

    this.resetLockTimer();

    const cryptoObj =
      typeof window !== "undefined" ? window.crypto : globalThis.crypto;
    const iv = cryptoObj.getRandomValues(new Uint8Array(12));
    const encoder = new TextEncoder();

    const encrypted = await cryptoObj.subtle.encrypt(
      { name: "AES-GCM", iv },
      this.encryptionKey,
      encoder.encode(value),
    );

    const data = {
      version: 3,
      iterations: PBKDF2_ITERATIONS_V3,
      iv: Array.from(iv),
      data: Array.from(new Uint8Array(encrypted)),
    };

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction([this.STORE_NAME], "readwrite");
      const store = transaction.objectStore(this.STORE_NAME);
      const request = store.put(data, key);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error("Failed to store data"));
    });
  }

  async retrieve(key: string): Promise<string | null> {
    if (!this.encryptionKey) throw new Error("Storage locked");
    if (!this.db) throw new Error("Database not initialized");

    this.resetLockTimer();

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction([this.STORE_NAME], "readonly");
      const store = transaction.objectStore(this.STORE_NAME);
      const request = store.get(key);

      request.onsuccess = async () => {
        if (!request.result || !request.result.iv || !request.result.data) {
          resolve(null);
          return;
        }

        const cryptoObj =
          typeof window !== "undefined" ? window.crypto : globalThis.crypto;
        const iv = new Uint8Array(request.result.iv);
        const ciphertext = new Uint8Array(request.result.data);
        const isV3 =
          request.result.version === 3 ||
          request.result.iterations === PBKDF2_ITERATIONS_V3;

        const keysToTry = isV3
          ? [this.encryptionKey, this.legacyV2Key]
          : [this.legacyV2Key, this.encryptionKey];

        for (const candidateKey of keysToTry) {
          if (!candidateKey) continue;
          try {
            const decrypted = await cryptoObj.subtle.decrypt(
              { name: "AES-GCM", iv },
              candidateKey,
              ciphertext,
            );
            const decoder = new TextDecoder();
            resolve(decoder.decode(decrypted));
            return;
          } catch {
            // Try fallback key for legacy V2 / V3 migration compatibility
          }
        }
        resolve(null);
      };

      request.onerror = () => reject(new Error("Failed to retrieve data"));
    });
  }

  /**
   * True when ANY record is stored under `key`, whether or not it can be
   * decrypted. Used to tell "no wallet here" apart from "a wallet is here
   * but we could not open it", which must never be treated the same way.
   */
  async hasRecord(key: string): Promise<boolean> {
    const raw = await this.readRaw(key);
    return raw !== undefined && raw !== null;
  }

  /** Read the stored (still encrypted) record without decrypting it. */
  async readRaw(key: string): Promise<unknown> {
    if (!this.db) throw new Error("Database not initialized");

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction([this.STORE_NAME], "readonly");
      const store = transaction.objectStore(this.STORE_NAME);
      const request = store.get(key);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("Failed to read data"));
    });
  }

  /** Write an already encrypted record as is (used to archive or roll back). */
  async writeRaw(key: string, value: unknown): Promise<void> {
    if (!this.db) throw new Error("Database not initialized");

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction([this.STORE_NAME], "readwrite");
      const store = transaction.objectStore(this.STORE_NAME);
      const request = store.put(value, key);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error("Failed to write data"));
    });
  }

  /** List stored record keys that start with `prefix`. */
  async listKeys(prefix: string): Promise<string[]> {
    if (!this.db) throw new Error("Database not initialized");

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction([this.STORE_NAME], "readonly");
      const store = transaction.objectStore(this.STORE_NAME);
      const request = store.getAllKeys();

      request.onsuccess = () =>
        resolve(
          (request.result as IDBValidKey[])
            .map((k) => String(k))
            .filter((k) => k.startsWith(prefix)),
        );
      request.onerror = () => reject(new Error("Failed to list keys"));
    });
  }

  async remove(key: string): Promise<void> {
    if (!this.db) throw new Error("Database not initialized");

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction([this.STORE_NAME], "readwrite");
      const store = transaction.objectStore(this.STORE_NAME);
      const request = store.delete(key);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error("Failed to remove data"));
    });
  }

  isUnlocked(): boolean {
    return this.encryptionKey !== null;
  }
}

export const secureStorage = SecureStorage.getInstance();
