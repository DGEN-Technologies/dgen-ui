/**
 * Re-authentication for recovery phrase actions (security review H2).
 *
 * Showing, copying, restoring over or replacing the recovery phrase asks the
 * user again for their PIN (if they set one) or their account password,
 * checked by the server every time. A cached PIN from earlier in the session
 * does not count.
 */
export type ReauthMethod = "pin" | "password";

export const reauthMethod = (user: { haspin?: unknown } | null | undefined) =>
  (user?.haspin ? "pin" : "password") as ReauthMethod;

type PostFn = (url: string, body: object) => Promise<unknown>;

const defaultPost: PostFn = async (url, body) => {
  const { post } = await import("./utils");
  return post(url, body);
};

/**
 * True only when the server answers exactly `true`. The server's /password
 * route answers `false` (HTTP 200) for a wrong password, so a resolved
 * request alone must never count as success.
 */
export const verifyReauth = async (
  method: ReauthMethod,
  secret: string,
  postFn: PostFn = defaultPost,
): Promise<boolean> => {
  if (!secret) return false;
  if (method === "pin" && !/^\d{6}$/.test(secret)) return false;
  try {
    const result =
      method === "pin"
        ? await postFn("/pin", { pin: secret })
        : await postFn("/password", { password: secret });
    return result === true;
  } catch {
    return false;
  }
};

/** Client-side attempt limit. The server still needs its own (review M2). */
export const createAttemptLimiter = (
  maxAttempts = 5,
  lockMs = 60_000,
  now: () => number = Date.now,
) => {
  let failures = 0;
  let lockedUntil = 0;
  return {
    lockedForMs: () => Math.max(0, lockedUntil - now()),
    recordFailure: () => {
      failures += 1;
      if (failures >= maxAttempts) {
        lockedUntil = now() + lockMs;
        failures = 0;
      }
    },
    reset: () => {
      failures = 0;
      lockedUntil = 0;
    },
  };
};

// One limiter for the whole tab, so closing and reopening the prompt does
// not reset the count.
export const reauthLimiter = createAttemptLimiter();
