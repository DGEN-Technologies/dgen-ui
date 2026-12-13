import { beforeEach, describe, expect, it } from "vitest";
import { cleanCode, getCode, isOfficialHost, setCode } from "./antiPhishing";

beforeEach(() => localStorage.clear());

describe("isOfficialHost", () => {
  it("accepts only DGEN's own addresses", () => {
    for (const h of [
      "wallet.dgentech.io",
      "WALLET.dgentech.io",
      "dgentech-staging.netlify.app",
      "deploy-preview-174--dgentech-dev.netlify.app",
      "localhost",
    ])
      expect(isOfficialHost(h)).toBe(true);
    for (const h of [
      "wallet-dgentech.io",
      "wallet.dgentech.io.evil.com",
      "dgentech.io",
      "deploy-preview-1--dgentech-dev.netlify.app.evil.com",
      "wa11et.dgentech.io",
      "",
    ])
      expect(isOfficialHost(h)).toBe(false);
  });
});

describe("anti-phishing code", () => {
  it("saves a clean phrase and clears it", () => {
    expect(setCode("  blue   tiger 42 ")).toBe(true);
    expect(getCode()).toBe("blue tiger 42");
    expect(setCode(null)).toBe(true);
    expect(getCode()).toBe("");
  });
  it("refuses too short, too long or markup", () => {
    expect(cleanCode("ab")).toBeNull();
    expect(cleanCode("x".repeat(33))).toBeNull();
    expect(cleanCode("<script>")).toBeNull();
    expect(setCode("<b>hi</b>")).toBe(false);
  });
});
