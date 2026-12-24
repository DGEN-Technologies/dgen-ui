import { beforeEach, describe, expect, it } from "vitest";
import {
  clearCachedBalance,
  readCachedBalance,
  writeCachedBalance,
} from "./balanceCache";

describe("balanceCache", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("stores and reads per-user numeric balance snapshots without leaking between users", () => {
    writeCachedBalance("user-a", 12345);
    writeCachedBalance("user-b", 999);

    const a = readCachedBalance("user-a");
    const b = readCachedBalance("user-b");
    expect(a?.balanceSat).toBe(12345);
    expect(b?.balanceSat).toBe(999);
    expect(readCachedBalance("user-c")).toBeNull();
  });

  it("ignores negative or non-finite values and corrupted entries", () => {
    writeCachedBalance("user-a", -10);
    writeCachedBalance("user-a", Number.NaN);
    expect(readCachedBalance("user-a")).toBeNull();

    localStorage.setItem("dgen_last_balance_user-a", "{bad json");
    expect(readCachedBalance("user-a")).toBeNull();
  });

  it("clears a specific user or all cached balances on logout", () => {
    writeCachedBalance("user-a", 5000);
    writeCachedBalance("user-b", 8000);

    clearCachedBalance("user-a");
    expect(readCachedBalance("user-a")).toBeNull();
    expect(readCachedBalance("user-b")?.balanceSat).toBe(8000);

    clearCachedBalance();
    expect(readCachedBalance("user-b")).toBeNull();
  });
});
