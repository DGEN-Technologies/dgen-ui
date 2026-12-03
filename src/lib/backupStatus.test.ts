import { beforeEach, describe, expect, it } from "vitest";
import {
  clearBackupConfirmed,
  deferBackupPrompt,
  isBackupConfirmed,
  setBackupConfirmed,
  shouldPromptBackup,
} from "./backupStatus";

describe("backupStatus", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("starts unconfirmed and asks on Receive", () => {
    expect(isBackupConfirmed("u1")).toBe(false);
    expect(shouldPromptBackup("u1")).toBe(true);
  });

  it("stops asking once confirmed, per account", () => {
    setBackupConfirmed("u1");
    expect(isBackupConfirmed("u1")).toBe(true);
    expect(shouldPromptBackup("u1")).toBe(false);
    expect(isBackupConfirmed("u2")).toBe(false);
    expect(shouldPromptBackup("u2")).toBe(true);
  });

  it("do it later only lasts for this session and stays unconfirmed", () => {
    deferBackupPrompt("u1");
    expect(shouldPromptBackup("u1")).toBe(false);
    expect(isBackupConfirmed("u1")).toBe(false);
    sessionStorage.clear();
    expect(shouldPromptBackup("u1")).toBe(true);
  });

  it("a replaced wallet needs a new backup", () => {
    setBackupConfirmed("u1");
    clearBackupConfirmed("u1");
    expect(isBackupConfirmed("u1")).toBe(false);
  });

  it("ignores a missing account id", () => {
    setBackupConfirmed(undefined);
    expect(isBackupConfirmed(undefined)).toBe(false);
    expect(shouldPromptBackup(null)).toBe(false);
  });
});
