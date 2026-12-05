import { beforeEach, describe, expect, it } from "vitest";
import {
  MAX_HOME_BACKUP_SHOWS,
  clearBackupConfirmed,
  deferBackupPrompt,
  deferHomeBackupBanner,
  getHomeBackupBannerShows,
  isBackupConfirmed,
  recordHomeBackupBannerShown,
  setBackupConfirmed,
  shouldPromptBackup,
  shouldShowHomeBackupBanner,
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

describe("home backup banner", () => {
  it("shows until the user backs up, defers only for this session, and returns next visit", () => {
    expect(shouldShowHomeBackupBanner("u1")).toBe(true);
    deferHomeBackupBanner("u1");
    expect(shouldShowHomeBackupBanner("u1")).toBe(false);
    expect(isBackupConfirmed("u1")).toBe(false);
    sessionStorage.clear();
    expect(shouldShowHomeBackupBanner("u1")).toBe(true);
  });

  it("counts a visit once, caps at 5, and then never shows again", () => {
    for (let i = 1; i <= MAX_HOME_BACKUP_SHOWS; i++) {
      sessionStorage.clear();
      expect(shouldShowHomeBackupBanner("u1")).toBe(true);
      recordHomeBackupBannerShown("u1");
      recordHomeBackupBannerShown("u1");
      expect(getHomeBackupBannerShows("u1")).toBe(i);
    }
    sessionStorage.clear();
    expect(shouldShowHomeBackupBanner("u1")).toBe(false);
    expect(getHomeBackupBannerShows("u1")).toBe(5);
  });

  it("hides permanently once the backup is done", () => {
    recordHomeBackupBannerShown("u1");
    setBackupConfirmed("u1");
    expect(shouldShowHomeBackupBanner("u1")).toBe(false);
    sessionStorage.clear();
    expect(shouldShowHomeBackupBanner("u1")).toBe(false);
  });

  it("starts the count over when a wallet is replaced", () => {
    for (let i = 0; i < MAX_HOME_BACKUP_SHOWS; i++) {
      sessionStorage.clear();
      recordHomeBackupBannerShown("u1");
    }
    clearBackupConfirmed("u1");
    sessionStorage.clear();
    expect(getHomeBackupBannerShows("u1")).toBe(0);
    expect(shouldShowHomeBackupBanner("u1")).toBe(true);
  });
});
