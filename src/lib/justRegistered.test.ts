import { describe, expect, it, beforeEach } from "vitest";
import {
  JUST_REGISTERED_KEY,
  consumeJustRegistered,
  markJustRegistered,
} from "./justRegistered";

describe("justRegistered flag", () => {
  beforeEach(() => {
    sessionStorage.clear();
    document.cookie = `${JUST_REGISTERED_KEY}=; path=/; max-age=0`;
  });

  it("matches the newly registered username once, then clears", () => {
    markJustRegistered("alice");
    expect(consumeJustRegistered("alice")).toBe(true);
    expect(consumeJustRegistered("alice")).toBe(false);
  });

  it("does not treat a different account as just registered", () => {
    markJustRegistered("alice");
    expect(consumeJustRegistered("bob")).toBe(false);
  });
});
