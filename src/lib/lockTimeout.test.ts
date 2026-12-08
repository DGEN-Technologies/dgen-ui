import { describe, it, expect, beforeEach } from "vitest";
import { SecureStorage } from "./secureStorage";

describe("auto-lock timeout", () => {
  beforeEach(() => localStorage.clear());

  it("remembers the chosen timeout across reloads", () => {
    const store = SecureStorage.getInstance();
    store.setLockTimeout(5 * 60 * 1000);
    expect(localStorage.getItem("dgen_lock_timeout_ms")).toBe("300000");
    expect(store.getLockTimeout()).toBe(300000);
  });

  it("does not start a timer while the vault is locked", () => {
    const store = SecureStorage.getInstance();
    store.resetLockTimer();
    // @ts-expect-error reading a private field for the check
    expect(store.lockTimer).toBeNull();
  });
});
