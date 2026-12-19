import { describe, expect, it } from "vitest";
import { bareHostPath, safeSameSitePath } from "./safeRedirect";

describe("bare host links stay on this wallet (security review M6)", () => {
  it("rejects the double slash bypass dev.dgentech.io//evil.example", () => {
    expect(bareHostPath("/evil.example")).toBe("/");
  });

  it("rejects the backslash bypass dev.dgentech.io/\\evil.example", () => {
    expect(bareHostPath("\\evil.example")).toBe("/");
  });

  it("rejects mixed slash and backslash", () => {
    expect(bareHostPath("\\/evil.example")).toBe("/");
    expect(bareHostPath("/\\evil.example")).toBe("/");
  });

  it("keeps a normal path on this wallet", () => {
    expect(bareHostPath("send")).toBe("/send");
    expect(bareHostPath("alice/receive")).toBe("/alice/receive");
    expect(bareHostPath("")).toBe("/");
  });
});

describe("same site paths", () => {
  it("allows a single leading slash", () => {
    expect(safeSameSitePath("/receive?x=1")).toBe("/receive?x=1");
  });

  it("rejects protocol relative and backslash paths", () => {
    expect(safeSameSitePath("//evil.example")).toBe("/");
    expect(safeSameSitePath("/\\evil.example")).toBe("/");
    expect(safeSameSitePath("/send\\..\\x")).toBe("/");
    expect(safeSameSitePath("https://evil.example")).toBe("/");
  });
});
