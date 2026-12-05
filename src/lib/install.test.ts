import { describe, expect, it } from "vitest";
import { MOBILE_INSTALL_VIEWPORT_MAX, isMobileInstallTarget } from "./install";

const desktop = {
  isIOS: false,
  isAndroid: false,
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  pointerCoarse: false,
  viewportWidth: 1280,
};

describe("isMobileInstallTarget", () => {
  it("hides the install card on a desktop browser", () => {
    expect(isMobileInstallTarget(desktop)).toBe(false);
  });

  it("hides the card when a desktop window is resized to a phone width", () => {
    expect(isMobileInstallTarget({ ...desktop, viewportWidth: 390 })).toBe(
      false,
    );
  });

  it("hides the card on a large desktop touch screen", () => {
    expect(
      isMobileInstallTarget({
        ...desktop,
        pointerCoarse: true,
        viewportWidth: 1440,
      }),
    ).toBe(false);
  });

  it("shows the card on iPhone and iPad", () => {
    expect(
      isMobileInstallTarget({
        isIOS: true,
        isAndroid: false,
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
        pointerCoarse: true,
        viewportWidth: 390,
      }),
    ).toBe(true);
    expect(
      isMobileInstallTarget({
        isIOS: true,
        isAndroid: false,
        userAgent:
          "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
        pointerCoarse: true,
        viewportWidth: 1024,
      }),
    ).toBe(true);
  });

  it("shows the card on Android phones and tablets", () => {
    expect(
      isMobileInstallTarget({
        isIOS: false,
        isAndroid: true,
        userAgent:
          "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
        pointerCoarse: true,
        viewportWidth: 412,
      }),
    ).toBe(true);
    expect(
      isMobileInstallTarget({
        isIOS: false,
        isAndroid: true,
        userAgent:
          "Mozilla/5.0 (Linux; Android 15; SM-X810) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        pointerCoarse: true,
        viewportWidth: 1280,
      }),
    ).toBe(true);
  });

  it("shows the card on a small coarse-pointer device without a clear UA", () => {
    expect(
      isMobileInstallTarget({
        isIOS: false,
        isAndroid: false,
        userAgent: "Mozilla/5.0",
        pointerCoarse: true,
        viewportWidth: MOBILE_INSTALL_VIEWPORT_MAX,
      }),
    ).toBe(true);
  });
});
