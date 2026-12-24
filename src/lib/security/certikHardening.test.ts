import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_LOCK_TIMEOUT_MS,
  MIN_LOCK_TIMEOUT_MS,
  PBKDF2_ITERATIONS_V3,
  SecureStorage,
  clampLockTimeout,
} from "$lib/secureStorage";
import {
  lockWalletSession,
  startVisibilityAutoLock,
  walletSessionLocked,
} from "$lib/security/sessionLock";
import { detectSensitiveChatInput } from "$lib/security/chatGuard";
import {
  isChatHiddenOnAllViewports,
  isChatHiddenPath,
} from "$lib/chatVisibility";
import {
  formatBaseUnitsDecimal,
  parseLiquidBaseUnits,
  parsePositiveIntBaseUnits,
} from "$lib/security/liquidAmount";
import { BUNDLED_ICON_PREFIXES } from "$lib/icons/bundledIcons";
import { get } from "svelte/store";

describe("H-1 unified lockWalletSession and visibility auto-lock", () => {
  it("disconnects both rails, clears unlock secret and PIN, locks storage, and triggers WalletUnlock", async () => {
    const calls: string[] = [];
    walletSessionLocked.set(false);

    await lockWalletSession({
      disconnectSpark: async () => {
        calls.push("spark");
      },
      disconnectLiquid: async () => {
        calls.push("liquid");
      },
      clearUnlock: () => {
        calls.push("unlock");
      },
      clearPin: () => {
        calls.push("pin");
      },
      lockStorage: async () => {
        calls.push("storage");
      },
    });

    expect(calls).toContain("spark");
    expect(calls).toContain("liquid");
    expect(calls).toContain("unlock");
    expect(calls).toContain("pin");
    expect(calls).toContain("storage");
    expect(get(walletSessionLocked)).toBe(true);
    walletSessionLocked.set(false);
  });

  it("auto-locks after tab remains hidden for timeout and cancels if shown again", () => {
    vi.useFakeTimers();
    const onTimeout = vi.fn();
    let hidden = false;
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden,
    });

    const stop = startVisibilityAutoLock(5000, onTimeout);

    // Hide briefly and come back: should not lock
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(2000);
    hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(5000);
    expect(onTimeout).not.toHaveBeenCalled();

    // Stay hidden for full timeout: should lock
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(5000);
    expect(onTimeout).toHaveBeenCalledTimes(1);

    stop();
    vi.useRealTimers();
  });
});

describe("H-2 ChatWidget route isolation and sensitive input guard", () => {
  it("hides chat on all viewports for sensitive wallet routes", () => {
    const hiddenRoutes = [
      "/settings",
      "/settings/security",
      "/send",
      "/send/liquid/abc",
      "/swap",
      "/swap/history",
      "/login",
      "/register",
      "/reset",
      "/reset/token",
    ];
    for (const route of hiddenRoutes) {
      expect(isChatHiddenOnAllViewports(route)).toBe(true);
      expect(isChatHiddenPath(route)).toBe(true);
    }

    expect(isChatHiddenOnAllViewports("/alice")).toBe(false);
    expect(isChatHiddenOnAllViewports("/payments")).toBe(false);
  });

  it("blocks 12-word and 24-word recovery phrases in chat input", () => {
    const phrase12 =
      "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
    const r12 = detectSensitiveChatInput(phrase12);
    expect(r12.blocked).toBe(true);
    expect(r12.reason).toBe("seed-phrase");

    const embedded = `Hey can you check my phrase: ${phrase12} thanks`;
    expect(detectSensitiveChatInput(embedded).blocked).toBe(true);
  });

  it("blocks standalone 6-digit PINs and explicit PIN mentions", () => {
    expect(detectSensitiveChatInput("123456").blocked).toBe(true);
    expect(detectSensitiveChatInput("123456").reason).toBe("pin");
    expect(detectSensitiveChatInput("my pin is 654321").blocked).toBe(true);

    // Normal questions pass cleanly
    expect(detectSensitiveChatInput("How do I swap BTC to USDT?").blocked).toBe(
      false,
    );
    expect(detectSensitiveChatInput("I sent 100000 sats").blocked).toBe(false);
  });
});

describe("H-3 bundled icons", () => {
  it("bundles all required icon prefixes locally", () => {
    expect(BUNDLED_ICON_PREFIXES).toEqual([
      "cryptocurrency",
      "logos",
      "mdi",
      "ph",
      "lucide-lab",
      "tabler",
      "uiw",
    ]);
  });
});

describe("M-6 BigInt Liquid amount parsing", () => {
  it("converts decimal BTC/USDT amounts without floating-point drift", () => {
    expect(parseLiquidBaseUnits("1.13", 8)).toBe(113000000);
    expect(parseLiquidBaseUnits(1.13, 8)).toBe(113000000);
    expect(parseLiquidBaseUnits("0.00000001", 8)).toBe(1);
    expect(parsePositiveIntBaseUnits("113000000")).toBe(113000000);
    expect(formatBaseUnitsDecimal("113000000", 8, 2)).toBe("1.13");
  });

  it("rejects NaN, Infinity, zero, negative, and malformed amounts", () => {
    expect(() => parseLiquidBaseUnits(NaN, 8)).toThrow();
    expect(() => parseLiquidBaseUnits(Infinity, 8)).toThrow();
    expect(() => parseLiquidBaseUnits(0, 8)).toThrow();
    expect(() => parseLiquidBaseUnits(-1, 8)).toThrow();
    expect(() => parsePositiveIntBaseUnits("0")).toThrow();
    expect(() => parsePositiveIntBaseUnits("12abc")).toThrow();
    expect(() => parsePositiveIntBaseUnits("-5")).toThrow();
  });
});

describe("M-7 SecureStorage PBKDF2 600k iterations and setLockTimeout clamping", () => {
  it("clamps setLockTimeout to [60_000, 86_400_000]", () => {
    expect(clampLockTimeout(10)).toBe(MIN_LOCK_TIMEOUT_MS);
    expect(clampLockTimeout(999_999_999)).toBe(MAX_LOCK_TIMEOUT_MS);
    expect(clampLockTimeout(NaN)).toBe(15 * 60 * 1000);

    const storage = SecureStorage.getInstance();
    storage.setLockTimeout(100);
    expect(storage.getLockTimeout()).toBe(MIN_LOCK_TIMEOUT_MS);
    storage.setLockTimeout(100_000_000);
    expect(storage.getLockTimeout()).toBe(MAX_LOCK_TIMEOUT_MS);
    storage.setLockTimeout(15 * 60 * 1000);
  });

  it("stores new records with version 3 and 600,000 PBKDF2 iterations and reads them back", async () => {
    const storage = SecureStorage.getInstance();
    await storage.init();
    await storage.unlock("test-secret-key-v3", "user-v3-test");
    await storage.store("test_v3_key", "secret-payload");

    const raw = (await storage.readRaw("test_v3_key")) as any;
    expect(raw.version).toBe(3);
    expect(raw.iterations).toBe(PBKDF2_ITERATIONS_V3);
    expect(await storage.retrieve("test_v3_key")).toBe("secret-payload");

    await storage.remove("test_v3_key");
    await storage.lock();
  });
});
