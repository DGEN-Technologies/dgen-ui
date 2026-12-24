/**
 * Per-user cached display balance snapshot.
 *
 * Stores ONLY non-sensitive numeric display amounts and a timestamp keyed per
 * user id in localStorage so returning users see their last-known balance
 * immediately after PIN unlock instead of a $0.00 flash while Spark syncs.
 * Never stores addresses, keys, or personal data, and is cleared on logout.
 */

export interface CachedBalanceSnapshot {
  balanceSat: number;
  updatedAt: number;
}

const PREFIX = "dgen_last_balance_";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function keyFor(userId: string): string {
  return `${PREFIX}${String(userId).trim()}`;
}

export function readCachedBalance(
  userId: string | undefined | null,
  storage?: Storage,
): CachedBalanceSnapshot | null {
  if (!userId) return null;
  const store =
    storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (!store) return null;
  try {
    const raw = store.getItem(keyFor(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.balanceSat !== "number" ||
      !Number.isFinite(parsed.balanceSat) ||
      parsed.balanceSat < 0 ||
      typeof parsed.updatedAt !== "number" ||
      !Number.isFinite(parsed.updatedAt)
    ) {
      return null;
    }
    if (Date.now() - parsed.updatedAt > MAX_AGE_MS) {
      store.removeItem(keyFor(userId));
      return null;
    }
    return {
      balanceSat: Math.floor(parsed.balanceSat),
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

export function writeCachedBalance(
  userId: string | undefined | null,
  balanceSat: number,
  storage?: Storage,
): void {
  if (!userId || !Number.isFinite(balanceSat) || balanceSat < 0) return;
  const store =
    storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (!store) return;
  try {
    const snapshot: CachedBalanceSnapshot = {
      balanceSat: Math.floor(balanceSat),
      updatedAt: Date.now(),
    };
    store.setItem(keyFor(userId), JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota or private mode errors.
  }
}

export function clearCachedBalance(
  userId?: string | null,
  storage?: Storage,
): void {
  const store =
    storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (!store) return;
  try {
    if (userId) {
      store.removeItem(keyFor(userId));
      return;
    }
    const toRemove: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith(PREFIX)) toRemove.push(k);
    }
    for (const k of toRemove) store.removeItem(k);
  } catch {
    // Ignore storage errors.
  }
}
