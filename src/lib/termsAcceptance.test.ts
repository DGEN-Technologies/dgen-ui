import { describe, expect, it } from "vitest";
import { needsTermsAcceptance } from "./termsAcceptance";

describe("needsTermsAcceptance", () => {
  const current = "2026-12-17";

  it("does not prompt when signed out", () => {
    expect(needsTermsAcceptance(null, current)).toBe(false);
    expect(needsTermsAcceptance(undefined, current)).toBe(false);
  });

  it("does not prompt when the server does not return the field", () => {
    expect(needsTermsAcceptance({ username: "a" }, current)).toBe(false);
  });

  it("prompts when the saved version is empty", () => {
    expect(needsTermsAcceptance({ termsVersion: "" }, current)).toBe(true);
  });

  it("prompts when the saved version is older", () => {
    expect(needsTermsAcceptance({ termsVersion: "2026-01-26" }, current)).toBe(
      true,
    );
  });

  it("does not prompt when the current version is saved", () => {
    expect(needsTermsAcceptance({ termsVersion: "2026-12-17" }, current)).toBe(
      false,
    );
  });
});
