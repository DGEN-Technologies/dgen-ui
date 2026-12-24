import { writable } from "svelte/store";
import { secureStorage } from "$lib/secureStorage";
import { lockSession as clearUnlockSession } from "$lib/walletUnlock";
import { pin } from "$lib/store";

/** Lock the wallet session if the tab stays hidden for 5 minutes. */
export const HIDDEN_TAB_LOCK_MS = 5 * 60 * 1000;

/** Signaled true when lockWalletSession() runs so the app shows WalletUnlock. */
export const walletSessionLocked = writable<boolean>(false);

/** True whenever WalletUnlock or WalletSetup modal is active (hides ChatWidget). */
export const walletLockGateActive = writable<boolean>(false);

export interface LockSessionDeps {
  disconnectSpark?: () => Promise<void>;
  disconnectLiquid?: () => Promise<void>;
  clearUnlock?: () => void;
  clearPin?: () => void;
  lockStorage?: () => Promise<void> | void;
  markLocked?: () => void;
}

let lockInFlight: Promise<void> | null = null;

/**
 * Unified wallet session lock coordinator (H-1):
 * 1. Disconnects Spark and Liquid signing SDKs
 * 2. Clears the server-assisted unlockSecret in memory
 * 3. Clears cached $pin in memory
 * 4. Locks SecureStorage (clears AES-GCM keys)
 * 5. Triggers the WalletUnlock gate
 */
export async function lockWalletSession(
  deps: LockSessionDeps = {},
): Promise<void> {
  if (lockInFlight) return lockInFlight;

  lockInFlight = (async () => {
    const disconnectSpark =
      deps.disconnectSpark ??
      (async () => {
        const spark = await import("$lib/rails/spark");
        await spark.disconnect();
      });
    const disconnectLiquid =
      deps.disconnectLiquid ??
      (async () => {
        const ws = await import("$lib/walletService");
        await ws.disconnect();
      });
    const clearUnlock = deps.clearUnlock ?? clearUnlockSession;
    const clearPin = deps.clearPin ?? (() => pin.set(undefined));
    const lockStorage = deps.lockStorage ?? (() => secureStorage.lock());
    const markLocked = deps.markLocked ?? (() => walletSessionLocked.set(true));

    await Promise.allSettled([disconnectSpark(), disconnectLiquid()]);
    try {
      clearUnlock();
    } catch {
      // continue locking remaining layers
    }
    try {
      clearPin();
    } catch {
      // continue locking remaining layers
    }
    try {
      await lockStorage();
    } catch {
      // continue locking remaining layers
    }
    try {
      const railsMod = await import("$lib/stores/rails");
      railsMod.resetRailState?.();
    } catch {
      // continue locking remaining layers
    }
    markLocked();
  })().finally(() => {
    lockInFlight = null;
  });

  return lockInFlight;
}

/**
 * Start a visibilitychange auto-lock timer: if the tab stays hidden for
 * `timeoutMs`, lock the entire wallet session. Returns a cleanup function.
 */
export function startVisibilityAutoLock(
  timeoutMs: number = HIDDEN_TAB_LOCK_MS,
  onTimeout: () => void | Promise<void> = () => lockWalletSession(),
): () => void {
  if (typeof document === "undefined") return () => {};
  let hiddenTimer: ReturnType<typeof setTimeout> | null = null;

  const clearHiddenTimer = () => {
    if (hiddenTimer !== null) {
      clearTimeout(hiddenTimer);
      hiddenTimer = null;
    }
  };

  const handleVisibilityChange = () => {
    if (document.hidden) {
      clearHiddenTimer();
      hiddenTimer = setTimeout(() => {
        hiddenTimer = null;
        void onTimeout();
      }, timeoutMs);
    } else {
      clearHiddenTimer();
    }
  };

  document.addEventListener("visibilitychange", handleVisibilityChange);
  return () => {
    clearHiddenTimer();
    document.removeEventListener("visibilitychange", handleVisibilityChange);
  };
}
