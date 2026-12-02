import { describe, expect, it } from "vitest";
import {
  COOLDOWN_MS,
  MAX_DISMISSALS,
  afterDismissal,
  canShowInstall,
  type InstallState,
} from "./installRules";

const fresh: InstallState = {
  installed: false,
  never: false,
  dismissals: 0,
  hiddenUntil: 0,
};
const NOW = 1_000_000_000_000;

describe("canShowInstall", () => {
  it("shows to a new visitor on both areas", () => {
    expect(canShowInstall(fresh, NOW, "public")).toBe(true);
    expect(canShowInstall(fresh, NOW, "home")).toBe(true);
  });

  it("never shows once installed or switched off", () => {
    expect(canShowInstall({ ...fresh, installed: true }, NOW, "home")).toBe(
      false,
    );
    expect(canShowInstall({ ...fresh, never: true }, NOW, "home")).toBe(false);
  });

  it("waits 3 days after a dismissal", () => {
    const once = afterDismissal(fresh, NOW);
    expect(once.hiddenUntil).toBe(NOW + COOLDOWN_MS);
    expect(canShowInstall(once, NOW + COOLDOWN_MS - 1, "home")).toBe(false);
    expect(canShowInstall(once, NOW + COOLDOWN_MS + 1, "home")).toBe(true);
  });

  it("keeps the public pages quiet after any dismissal", () => {
    const once = afterDismissal(fresh, NOW);
    expect(canShowInstall(once, NOW + COOLDOWN_MS + 1, "public")).toBe(false);
  });

  it("stops entirely after 5 dismissals", () => {
    let state = fresh;
    let t = NOW;
    for (let i = 0; i < MAX_DISMISSALS; i++) {
      state = afterDismissal(state, t);
      t += COOLDOWN_MS + 1;
    }
    expect(state.dismissals).toBe(5);
    expect(state.never).toBe(true);
    expect(canShowInstall(state, t + COOLDOWN_MS * 100, "home")).toBe(false);
  });

  it("still shows after 4 dismissals once the wait is over", () => {
    let state = fresh;
    let t = NOW;
    for (let i = 0; i < MAX_DISMISSALS - 1; i++) {
      state = afterDismissal(state, t);
      t += COOLDOWN_MS + 1;
    }
    expect(canShowInstall(state, t, "home")).toBe(true);
  });
});
