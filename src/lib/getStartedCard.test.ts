import { describe, expect, it, beforeEach } from "vitest";
import {
  dismissGetStarted,
  getStartedOffersBackup,
  isGetStartedDismissed,
  shouldShowGetStarted,
} from "./getStartedCard";

describe("shouldShowGetStarted", () => {
  it("hides the card once this user has dismissed it", () => {
    expect(
      shouldShowGetStarted({
        dismissed: true,
        balanceKnown: true,
        balanceSat: 0,
        backupConfirmed: false,
      }),
    ).toBe(false);
  });

  it("shows the card when the 12 words are not backed up yet", () => {
    expect(
      shouldShowGetStarted({
        dismissed: false,
        balanceKnown: false,
        balanceSat: 0,
        backupConfirmed: false,
      }),
    ).toBe(true);
    expect(
      shouldShowGetStarted({
        dismissed: false,
        balanceKnown: true,
        balanceSat: 12_000,
        backupConfirmed: false,
      }),
    ).toBe(true);
  });

  it("shows the card for a backed-up wallet with a zero balance", () => {
    expect(
      shouldShowGetStarted({
        dismissed: false,
        balanceKnown: true,
        balanceSat: 0,
        backupConfirmed: true,
      }),
    ).toBe(true);
  });

  it("waits until the balance is known when the backup is already done", () => {
    expect(
      shouldShowGetStarted({
        dismissed: false,
        balanceKnown: false,
        balanceSat: 0,
        backupConfirmed: true,
      }),
    ).toBe(false);
  });

  it("hides the card when the wallet has a balance and a backup", () => {
    expect(
      shouldShowGetStarted({
        dismissed: false,
        balanceKnown: true,
        balanceSat: 1,
        backupConfirmed: true,
      }),
    ).toBe(false);
  });

  it("keeps the add-Bitcoin card when the backup banner is already visible", () => {
    expect(
      shouldShowGetStarted({
        dismissed: false,
        balanceKnown: true,
        balanceSat: 0,
        backupConfirmed: false,
        backupBannerVisible: true,
      }),
    ).toBe(true);
    expect(
      getStartedOffersBackup({
        backupConfirmed: false,
        backupBannerVisible: true,
      }),
    ).toBe(false);
  });

  it("hides the floating card when only backup is needed and the banner is showing", () => {
    expect(
      shouldShowGetStarted({
        dismissed: false,
        balanceKnown: true,
        balanceSat: 5000,
        backupConfirmed: false,
        backupBannerVisible: true,
      }),
    ).toBe(false);
  });
});

describe("get started dismiss flag", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("is remembered per user on this device", () => {
    expect(isGetStartedDismissed("alice")).toBe(false);
    dismissGetStarted("alice");
    expect(isGetStartedDismissed("alice")).toBe(true);
    expect(isGetStartedDismissed("bob")).toBe(false);
  });
});
