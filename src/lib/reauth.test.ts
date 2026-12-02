import { describe, it, expect, vi, afterEach } from "vitest";
import { createAttemptLimiter, reauthMethod, verifyReauth } from "./reauth";
import { copySensitive } from "./clipboard";

describe("reauth", () => {
  it("uses the PIN when the account has one, otherwise the password", () => {
    expect(reauthMethod({ haspin: true })).toBe("pin");
    expect(reauthMethod({ haspin: false })).toBe("password");
    expect(reauthMethod(null)).toBe("password");
  });

  it("succeeds only when the server answers exactly true", async () => {
    const post = vi.fn();
    post.mockResolvedValueOnce(true);
    expect(await verifyReauth("password", "pw", post)).toBe(true);
    expect(post).toHaveBeenLastCalledWith("/password", { password: "pw" });

    // The server answers false (HTTP 200) for a wrong password.
    post.mockResolvedValueOnce(false);
    expect(await verifyReauth("password", "pw", post)).toBe(false);

    post.mockResolvedValueOnce({ ok: true });
    expect(await verifyReauth("password", "pw", post)).toBe(false);

    post.mockRejectedValueOnce(new Error("network"));
    expect(await verifyReauth("password", "pw", post)).toBe(false);
  });

  it("checks a 6-digit PIN with /pin and rejects malformed PINs without asking", async () => {
    const post = vi.fn().mockResolvedValue(true);
    expect(await verifyReauth("pin", "123456", post)).toBe(true);
    expect(post).toHaveBeenLastCalledWith("/pin", { pin: "123456" });
    post.mockClear();
    expect(await verifyReauth("pin", "12345", post)).toBe(false);
    expect(await verifyReauth("pin", "", post)).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });

  it("locks for a while after too many wrong attempts", () => {
    let t = 1_000;
    const limiter = createAttemptLimiter(3, 60_000, () => t);
    limiter.recordFailure();
    limiter.recordFailure();
    expect(limiter.lockedForMs()).toBe(0);
    limiter.recordFailure();
    expect(limiter.lockedForMs()).toBe(60_000);
    t += 60_001;
    expect(limiter.lockedForMs()).toBe(0);
  });
});

describe("copySensitive", () => {
  afterEach(() => vi.useRealTimers());

  const fakeClipboard = () => {
    let value = "";
    return {
      get value() {
        return value;
      },
      writeText: vi.fn(async (v: string) => {
        value = v;
      }),
      readText: vi.fn(async () => value),
    };
  };

  it("clears the clipboard later if it still holds the secret", async () => {
    vi.useFakeTimers();
    const cb = fakeClipboard();
    await copySensitive("secret words", 45_000, cb);
    expect(cb.value).toBe("secret words");
    await vi.advanceTimersByTimeAsync(45_000);
    expect(cb.value).toBe("");
  });

  it("leaves the clipboard alone if the user copied something else", async () => {
    vi.useFakeTimers();
    const cb = fakeClipboard();
    await copySensitive("secret words", 45_000, cb);
    await cb.writeText("something else");
    await vi.advanceTimersByTimeAsync(45_000);
    expect(cb.value).toBe("something else");
  });

  it("clears anyway when the clipboard cannot be read back", async () => {
    vi.useFakeTimers();
    const cb = fakeClipboard();
    cb.readText.mockRejectedValue(new Error("denied"));
    await copySensitive("secret words", 45_000, cb);
    await vi.advanceTimersByTimeAsync(45_000);
    expect(cb.value).toBe("");
  });
});
