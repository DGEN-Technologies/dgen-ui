import { describe, expect, it } from "vitest";
import {
  CHAT_ERROR_MESSAGES,
  chatErrorCodeForStatus,
  chatErrorMessage,
} from "./chatWidgetErrors";

const fromStatus = (status: number) =>
  chatErrorMessage(new Error(chatErrorCodeForStatus(status)));

describe("chat widget errors", () => {
  it("asks the user to wait on 429", () => {
    expect(fromStatus(429)).toBe("Please wait a moment and try again.");
  });

  it("says chat is unavailable on 403", () => {
    expect(fromStatus(403)).toBe(
      "Chat is not available on this site right now.",
    );
  });

  it("treats 401 as an expired session", () => {
    expect(chatErrorCodeForStatus(401)).toBe("AUTH_EXPIRED");
    expect(fromStatus(401)).toBe(CHAT_ERROR_MESSAGES.AUTH_EXPIRED);
  });

  it("keeps the generic 4xx and 5xx messages", () => {
    expect(fromStatus(400)).toBe(CHAT_ERROR_MESSAGES.BAD_REQUEST);
    expect(fromStatus(502)).toBe(CHAT_ERROR_MESSAGES.SERVER);
  });

  it("maps network failures and timeouts", () => {
    expect(chatErrorMessage(new TypeError("Failed to fetch"))).toBe(
      CHAT_ERROR_MESSAGES.NETWORK,
    );
    expect(chatErrorMessage(new Error("TIMEOUT"))).toBe(
      CHAT_ERROR_MESSAGES.TIMEOUT,
    );
    expect(chatErrorMessage("nope")).toBe(CHAT_ERROR_MESSAGES.UNKNOWN);
  });
});
