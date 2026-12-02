import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  UnlockError,
  WalletLockedError,
  createPin,
  isUnlocked,
  lockSession,
  resetPin,
  unlockKeyMaterial,
  unlockWithPin,
} from "./walletUnlock";

const SECRET = "0f".repeat(32);
const respond = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe("walletUnlock", () => {
  beforeEach(() => lockSession());

  it("is locked until the PIN is checked", () => {
    expect(isUnlocked("u1")).toBe(false);
    expect(() => unlockKeyMaterial("u1")).toThrow(WalletLockedError);
  });

  it("keeps the secret in memory after a correct PIN, for that user only", async () => {
    const f = respond(200, { secret: SECRET });
    await unlockWithPin("u1", "123456", f as any);
    expect(f).toHaveBeenCalledWith(
      "/api/backend/wallet/unlock",
      expect.objectContaining({ method: "POST" }),
    );
    expect(isUnlocked("u1")).toBe(true);
    expect(unlockKeyMaterial("u1")).toContain(SECRET);
    expect(() => unlockKeyMaterial("u2")).toThrow(WalletLockedError);
    expect(JSON.stringify(localStorage)).not.toContain(SECRET);
    expect(document.cookie).not.toContain(SECRET);
  });

  it("forgets the secret on lock", async () => {
    await unlockWithPin(
      "u1",
      "123456",
      respond(200, { secret: SECRET }) as any,
    );
    lockSession();
    expect(isUnlocked("u1")).toBe(false);
  });

  it("reports a wrong PIN with tries left", async () => {
    const e = await unlockWithPin(
      "u1",
      "000000",
      respond(403, { code: "PIN_INVALID", attemptsLeft: 2 }) as any,
    ).catch((x) => x);
    expect(e).toBeInstanceOf(UnlockError);
    expect(e.failure.kind).toBe("invalid");
    expect(e.message).toContain("2 tries left");
  });

  it("reports a lockout with the wait", async () => {
    const e = await unlockWithPin(
      "u1",
      "000000",
      respond(429, { retryAfter: 60, message: "Too many wrong PINs." }) as any,
    ).catch((x) => x);
    expect(e.failure.kind).toBe("locked");
    expect(e.failure.retryAfter).toBe(60);
  });

  it("reports offline when the request cannot be sent", async () => {
    const f = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const e = await unlockWithPin("u1", "123456", f as any).catch((x) => x);
    expect(e.failure.kind).toBe("offline");
    expect(isUnlocked("u1")).toBe(false);
  });

  it("reports a server problem without unlocking", async () => {
    const e = await unlockWithPin(
      "u1",
      "123456",
      respond(500, "boom") as any,
    ).catch((x) => x);
    expect(e.failure.kind).toBe("server");
    expect(isUnlocked("u1")).toBe(false);
  });

  it("rejects a malformed secret", async () => {
    const e = await unlockWithPin(
      "u1",
      "123456",
      respond(200, { secret: "short" }) as any,
    ).catch((x) => x);
    expect(e).toBeInstanceOf(UnlockError);
    expect(isUnlocked("u1")).toBe(false);
  });

  it("does not call the server for a PIN that is not 6 digits", async () => {
    const f = respond(200, { secret: SECRET });
    await expect(unlockWithPin("u1", "12345", f as any)).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });

  it("asks for a PIN to be set when the account has none", async () => {
    const e = await unlockWithPin(
      "u1",
      "123456",
      respond(409, { code: "PIN_NOT_SET" }) as any,
    ).catch((x) => x);
    expect(e.failure.kind).toBe("no-pin");
  });

  it("creates and resets PINs through the server", async () => {
    const f = respond(200, { user: {} });
    await createPin("246810", f as any);
    expect(f).toHaveBeenLastCalledWith(
      "/api/backend/pin/set",
      expect.anything(),
    );
    await resetPin({ password: "pw", newpin: "135790" }, f as any);
    expect(f).toHaveBeenLastCalledWith(
      "/api/backend/pin/reset",
      expect.anything(),
    );
    const bad = await resetPin(
      { password: "x", newpin: "135790" },
      respond(403, { message: "Password is incorrect" }) as any,
    ).catch((x) => x);
    expect(bad.message).toBe("Password is incorrect");
  });
});
