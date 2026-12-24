import { describe, it, expect } from "vitest";
import {
  getPasswordStrength,
  isPasswordLongEnough,
  MIN_PASSWORD_LENGTH,
  PASSWORD_STRENGTH_LABELS,
  PASSWORD_STRENGTH_SUGGESTION,
  PASSWORD_TOO_SHORT_MESSAGE,
} from "./passwordPolicy";

describe("password length policy", () => {
  it("requires at least 8 characters", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
    expect(isPasswordLongEnough("1234567")).toBe(false);
    expect(isPasswordLongEnough("12345678")).toBe(true);
    expect(isPasswordLongEnough("")).toBe(false);
    expect(isPasswordLongEnough(undefined)).toBe(false);
  });

  it("has a friendly message", () => {
    expect(PASSWORD_TOO_SHORT_MESSAGE).toBe(
      "Password must be at least 8 characters.",
    );
  });
});

describe("password strength", () => {
  it("returns nothing for an empty password", () => {
    expect(getPasswordStrength("")).toBeNull();
    expect(getPasswordStrength(undefined)).toBeNull();
  });

  it("is weak below the 8 character minimum", () => {
    expect(getPasswordStrength("ab1")).toBe("weak");
    expect(getPasswordStrength("abc12")).toBe("weak");
    expect(getPasswordStrength("abc123")).toBe("weak");
    expect(getPasswordStrength("abcd123")).toBe("weak");
  });

  it("is weak from 8 to 9 characters without letters and numbers", () => {
    expect(getPasswordStrength("abcdef")).toBe("weak");
    expect(getPasswordStrength("abcdefgh")).toBe("weak");
    expect(getPasswordStrength("123456789")).toBe("weak");
  });

  it("is medium from 8 to 9 characters with letters and numbers", () => {
    expect(getPasswordStrength("abcd1234")).toBe("medium");
    expect(getPasswordStrength("abcd12345")).toBe("medium");
  });

  it("is medium at 10+ characters without both letters and numbers", () => {
    expect(getPasswordStrength("abcdefghij")).toBe("medium");
    expect(getPasswordStrength("1234567890")).toBe("medium");
  });

  it("is strong at 10+ characters with letters and numbers", () => {
    expect(getPasswordStrength("abcdefg123")).toBe("strong");
    expect(getPasswordStrength("Password2026!")).toBe("strong");
  });

  it("uses plain labels and a suggestion without dashes", () => {
    expect(Object.values(PASSWORD_STRENGTH_LABELS)).toEqual([
      "Weak",
      "Medium",
      "Strong",
    ]);
    expect(PASSWORD_STRENGTH_SUGGESTION).toBe(
      "For a strong password, use 10+ characters with letters and numbers.",
    );
    expect(PASSWORD_STRENGTH_SUGGESTION).not.toMatch(
      /[\u2012\u2013\u2014\u2015]| - /,
    );
  });
});
