import { describe, expect, it } from "vitest";
import { onchainSendErrorMessage } from "./onchainSendError";

describe("onchainSendErrorMessage", () => {
  it("explains a too-small amount and keeps the real message", () => {
    const msg = onchainSendErrorMessage(
      new Error("Amount is below the minimum"),
      1000,
    );
    expect(msg).toMatch(/1,000 sats is too small/);
    expect(msg).toContain("Amount is below the minimum");
  });

  it("explains a balance problem", () => {
    expect(onchainSendErrorMessage("Insufficient funds")).toMatch(
      /not have enough bitcoin/,
    );
  });

  it("passes other errors through unchanged", () => {
    expect(onchainSendErrorMessage("Network exploded")).toBe(
      "Network exploded",
    );
    expect(onchainSendErrorMessage(undefined)).toBe("Payment failed");
  });
});
