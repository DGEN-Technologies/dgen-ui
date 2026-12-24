import { describe, it, expect } from "vitest";
import { isChatHiddenPath, isChatHiddenOnAllViewports } from "./chatVisibility";

describe("isChatHiddenPath", () => {
  it("hides the mobile chat launcher on /reset and /reset/*", () => {
    expect(isChatHiddenPath("/reset")).toBe(true);
    expect(isChatHiddenPath("/reset/abc123")).toBe(true);
  });

  it("keeps existing form, auth, docs, send, receive, and settings routes hidden", () => {
    expect(isChatHiddenPath("/login")).toBe(true);
    expect(isChatHiddenPath("/register")).toBe(true);
    expect(isChatHiddenPath("/forgot")).toBe(true);
    expect(isChatHiddenPath("/docs")).toBe(true);
    expect(isChatHiddenPath("/settings/profile")).toBe(true);
    expect(isChatHiddenPath("/send")).toBe(true);
    expect(isChatHiddenPath("/send/stablecoin")).toBe(true);
    expect(isChatHiddenPath("/payments")).toBe(true);
    expect(isChatHiddenPath("/payment/123")).toBe(true);
    expect(isChatHiddenPath("/alice/receive")).toBe(true);
  });

  it("allows the chat launcher on landing and main wallet home", () => {
    expect(isChatHiddenPath("/")).toBe(false);
    expect(isChatHiddenPath("/alice")).toBe(false);
  });
});

describe("isChatHiddenOnAllViewports", () => {
  it("hides the chat launcher on /reset and /reset/* at every viewport", () => {
    expect(isChatHiddenOnAllViewports("/reset")).toBe(true);
    expect(isChatHiddenOnAllViewports("/reset/test-code")).toBe(true);
    expect(isChatHiddenOnAllViewports("/reset/abc123")).toBe(true);
  });

  it("hides the chat launcher on /forgot at every viewport", () => {
    expect(isChatHiddenOnAllViewports("/forgot")).toBe(true);
    expect(isChatHiddenOnAllViewports("/forgot/reset")).toBe(true);
    expect(isChatHiddenPath("/forgot")).toBe(true);
    expect(isChatHiddenOnAllViewports("/forgotfoo")).toBe(false);
  });

  it("does not hide the desktop launcher on other routes", () => {
    expect(isChatHiddenOnAllViewports("/")).toBe(false);
    expect(isChatHiddenOnAllViewports("/login")).toBe(true);
    expect(isChatHiddenOnAllViewports("/docs")).toBe(false);
    expect(isChatHiddenOnAllViewports("/resetfoo")).toBe(false);
    expect(isChatHiddenOnAllViewports("")).toBe(false);
  });
});
