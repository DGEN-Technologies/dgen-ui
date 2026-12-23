import { describe, it, expect } from "vitest";
import {
  isPasswordLongEnough,
  MIN_PASSWORD_LENGTH,
  PASSWORD_TOO_SHORT_MESSAGE,
} from "./passwordPolicy";

describe("password length policy", () => {
  it("requires at least 10 characters, matching the server", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(10);
    expect(isPasswordLongEnough("123456789")).toBe(false);
    expect(isPasswordLongEnough("1234567890")).toBe(true);
    expect(isPasswordLongEnough("")).toBe(false);
    expect(isPasswordLongEnough(undefined)).toBe(false);
  });

  it("has a friendly message", () => {
    expect(PASSWORD_TOO_SHORT_MESSAGE).toBe(
      "Password must be at least 10 characters.",
    );
  });
});
