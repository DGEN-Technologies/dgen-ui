/**
 * Server-assisted wallet unlock (security review finding H1).
 *
 * The key that encrypts the recovery phrase on this device is derived from a
 * random 32-byte secret that the DGEN server releases only after the right
 * PIN (POST /wallet/unlock). The server counts wrong PINs per account and
 * locks the account for longer and longer after 5 wrong tries, so a copy of
 * this device's storage cannot be brute forced offline.
 *
 * The secret is kept in memory for this page session only. It is never
 * written to storage, cookies or logs.
 */

export const PIN_PATTERN = /^\d{6}$/;

export class WalletLockedError extends Error {
  code = "WALLET_LOCKED";
  constructor(message = "Enter your PIN to open your wallet first.") {
    super(message);
    this.name = "WalletLockedError";
  }
}

export type UnlockFailure =
  | { kind: "invalid"; message: string; attemptsLeft: number | null }
  | { kind: "locked"; message: string; retryAfter: number }
  | { kind: "no-pin"; message: string }
  | { kind: "offline"; message: string }
  | { kind: "server"; message: string };

export class UnlockError extends Error {
  failure: UnlockFailure;
  constructor(failure: UnlockFailure) {
    super(failure.message);
    this.name = "UnlockError";
    this.failure = failure;
  }
}

let session: { userId: string; secret: string } | null = null;
const listeners = new Set<(userId: string | null) => void>();

const notify = () => {
  for (const l of listeners) {
    try {
      l(session?.userId ?? null);
    } catch {
      // ignore listener errors
    }
  }
};

/** Called with the unlocked user id (or null) whenever it changes. */
export const onUnlockChange = (fn: (userId: string | null) => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const isUnlocked = (userId: string) =>
  !!session && session.userId === userId;

/** Forget the unlock secret (logout, user switch). */
export const lockSession = () => {
  session = null;
  notify();
};

/**
 * Key material for the recovery phrase record. Throws WalletLockedError when
 * this session has not been unlocked with the PIN for `userId`.
 */
export const unlockKeyMaterial = (userId: string): string => {
  if (!session || session.userId !== userId) throw new WalletLockedError();
  return `dgen-unlock-v1:${session.secret}`;
};

/** For tests only. */
export const _setSessionForTests = (userId: string, secret: string) => {
  session = { userId, secret };
  notify();
};

type FetchFn = typeof fetch;

const readBody = async (r: Response): Promise<any> => {
  const text = await r.text().catch(() => "");
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
};

const isNetworkError = (e: unknown) =>
  e instanceof TypeError ||
  (typeof navigator !== "undefined" && navigator.onLine === false);

const offline = (): UnlockFailure => ({
  kind: "offline",
  message:
    "Could not reach DGEN to check your PIN. Check your internet connection and try again.",
});

const toFailure = (status: number, body: any): UnlockFailure => {
  if (status === 429) {
    const retryAfter = Math.max(1, Number(body?.retryAfter) || 60);
    return {
      kind: "locked",
      retryAfter,
      message: body?.message || "Too many wrong PINs. Wait and try again.",
    };
  }
  if (status === 403) {
    const left =
      typeof body?.attemptsLeft === "number" ? body.attemptsLeft : null;
    return {
      kind: "invalid",
      attemptsLeft: left,
      message:
        left !== null && left <= 3
          ? `Wrong PIN. ${left} ${left === 1 ? "try" : "tries"} left before a short wait.`
          : "Wrong PIN. Try again.",
    };
  }
  if (status === 409 && body?.code === "PIN_NOT_SET") {
    return { kind: "no-pin", message: "Set a PIN first." };
  }
  if (status === 401) {
    return { kind: "server", message: "Your login expired. Log in again." };
  }
  return {
    kind: "server",
    message: "DGEN could not check your PIN right now. Try again in a moment.",
  };
};

const postJson = async (
  path: string,
  body: object,
  fetchFn: FetchFn,
): Promise<{ status: number; body: any }> => {
  let r: Response;
  try {
    r = await fetchFn(`/api/backend${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "same-origin",
    });
  } catch (e) {
    if (isNetworkError(e)) throw new UnlockError(offline());
    throw new UnlockError(offline());
  }
  return { status: r.status, body: await readBody(r) };
};

/**
 * Check the PIN with the server and keep the unlock secret for this session.
 * Throws UnlockError with a user-facing message on failure.
 */
export const unlockWithPin = async (
  userId: string,
  pin: string,
  fetchFn: FetchFn = fetch,
): Promise<void> => {
  if (!PIN_PATTERN.test(pin)) {
    throw new UnlockError({
      kind: "invalid",
      attemptsLeft: null,
      message: "Your PIN is 6 digits.",
    });
  }
  const { status, body } = await postJson("/wallet/unlock", { pin }, fetchFn);
  if (status === 200) {
    const secret = String(body?.secret || "");
    if (!/^[0-9a-f]{64}$/.test(secret)) {
      throw new UnlockError({
        kind: "server",
        message:
          "DGEN sent an unexpected answer. Your wallet was not changed. Try again.",
      });
    }
    session = { userId, secret };
    notify();
    return;
  }
  throw new UnlockError(toFailure(status, body));
};

/** Set the first PIN for an account that has none. */
export const createPin = async (
  newpin: string,
  fetchFn: FetchFn = fetch,
): Promise<void> => {
  if (!PIN_PATTERN.test(newpin)) {
    throw new UnlockError({
      kind: "invalid",
      attemptsLeft: null,
      message: "Choose 6 digits.",
    });
  }
  const { status, body } = await postJson("/pin/set", { newpin }, fetchFn);
  if (status === 200) return;
  if (status === 409) {
    throw new UnlockError({
      kind: "server",
      message: "This account already has a PIN. Enter it instead.",
    });
  }
  throw new UnlockError(toFailure(status, body));
};

/**
 * Forgot PIN: confirm the account with its password (and 2FA code when on),
 * then set a new PIN. The wallet key does not change.
 */
export const resetPin = async (
  params: { password: string; token?: string; newpin: string },
  fetchFn: FetchFn = fetch,
): Promise<void> => {
  if (!PIN_PATTERN.test(params.newpin)) {
    throw new UnlockError({
      kind: "invalid",
      attemptsLeft: null,
      message: "Choose 6 digits.",
    });
  }
  const { status, body } = await postJson("/pin/reset", params, fetchFn);
  if (status === 200) return;
  if (status === 403) {
    throw new UnlockError({
      kind: "invalid",
      attemptsLeft: null,
      message: body?.message || "Password or 2FA code is incorrect.",
    });
  }
  if (status === 429) {
    throw new UnlockError({
      kind: "locked",
      retryAfter: 60,
      message: "Too many tries. Wait a minute and try again.",
    });
  }
  if (status === 400) {
    throw new UnlockError({
      kind: "server",
      message: body?.message || "Could not reset your PIN.",
    });
  }
  throw new UnlockError(toFailure(status, body));
};
