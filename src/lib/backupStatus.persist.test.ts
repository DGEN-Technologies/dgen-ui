import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearBackupConfirmed,
  isBackupConfirmed,
  setBackupConfirmed,
  syncBackupConfirmed,
} from "./backupStatus";

describe("backup confirmed survives the login page clearing localStorage", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("comes back from IndexedDB after localStorage is cleared", async () => {
    setBackupConfirmed("alice");
    await syncBackupConfirmed("alice");
    localStorage.clear();
    expect(isBackupConfirmed("alice")).toBe(false);
    expect(await syncBackupConfirmed("alice")).toBe(true);
    expect(isBackupConfirmed("alice")).toBe(true);
  });

  it("does not leak to another account on the same browser", async () => {
    setBackupConfirmed("alice");
    await syncBackupConfirmed("alice");
    localStorage.clear();
    expect(await syncBackupConfirmed("bob")).toBe(false);
    expect(isBackupConfirmed("bob")).toBe(false);
  });

  it("a replaced wallet stays unconfirmed", async () => {
    setBackupConfirmed("carol");
    await syncBackupConfirmed("carol");
    clearBackupConfirmed("carol");
    localStorage.clear();
    expect(await syncBackupConfirmed("carol")).toBe(false);
  });
});
