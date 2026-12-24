import { writable, derived, get } from "svelte/store";
import {
  adapters,
  listUnclaimedDeposits,
  getStableBalanceSettings,
} from "$lib/rails";
import type {
  Rail,
  RailBalance,
  RailConnectionState,
  SparkTokenBalance,
} from "$lib/rails/types";
import { sdkLogger } from "$lib/logger";
import { readCachedBalance, writeCachedBalance } from "$lib/perf/balanceCache";

interface RailSlice {
  state: RailConnectionState;
  balanceSat: number;
  /** Reuses RailBalance's element type so the two cannot drift. */
  assets: NonNullable<RailBalance["assets"]>;
  /** Spark only: non-zero Spark token balances (USDB and any other tokens). */
  tokens: SparkTokenBalance[];
  /** Spark only: recoverable funds reported by getInfo(). */
  recoverableFundsSats: number;
}

interface RailsState {
  spark: RailSlice;
  liquid: RailSlice;
  unclaimedDeposits: number;
  /** Opt-in USD Stable Balance (USDB) state; null while not yet read. */
  stableBalanceEnabled: boolean | null;
  /** Latest stable balance conversion error message, if any. */
  stableBalanceConversionError: string | null;
  /** True once Spark has delivered a live synced balance for this session. */
  sparkBalanceSynced: boolean;
  /** True while displaying a cached last-known balance awaiting live sync. */
  showingCachedBalance: boolean;
}

const makeInitial = (): RailsState => ({
  spark: {
    state: "connecting",
    balanceSat: 0,
    assets: [],
    tokens: [],
    recoverableFundsSats: 0,
  },
  liquid: {
    state: "connecting",
    balanceSat: 0,
    assets: [],
    tokens: [],
    recoverableFundsSats: 0,
  },
  unclaimedDeposits: 0,
  stableBalanceEnabled: null,
  stableBalanceConversionError: null,
  sparkBalanceSynced: false,
  showingCachedBalance: false,
});

export const railState = writable<RailsState>(makeInitial());

let activeCacheUserId: string | null = null;

export function setRailState(rail: Rail, state: RailConnectionState): void {
  railState.update((s) => ({ ...s, [rail]: { ...s[rail], state } }));
}

/**
 * Hydrate the user's last-known balance immediately after PIN unlock so Home
 * paints a real balance instead of $0.00 while Spark completes its first sync.
 */
export function hydrateCachedBalance(
  userId: string | undefined | null,
): boolean {
  if (!userId) return false;
  activeCacheUserId = String(userId);
  const cached = readCachedBalance(activeCacheUserId);
  if (!cached) return false;
  railState.update((s) => {
    if (s.sparkBalanceSynced) return s;
    return {
      ...s,
      spark: {
        ...s.spark,
        balanceSat: cached.balanceSat,
      },
      showingCachedBalance: true,
    };
  });
  return true;
}

/**
 * Mark Spark balance as synced for the current session and persist it.
 */
export function markSparkSynced(userId?: string | null): void {
  if (userId) activeCacheUserId = String(userId);
  const current = get(railState);
  railState.update((s) => ({
    ...s,
    sparkBalanceSynced: true,
    showingCachedBalance: false,
  }));
  if (activeCacheUserId) {
    writeCachedBalance(activeCacheUserId, current.spark.balanceSat);
  }
}

/**
 * Reset in-memory rail state when the wallet session is locked.
 */
export function resetRailState(): void {
  activeCacheUserId = null;
  railState.set(makeInitial());
}

/**
 * Adopt a balance broadcast by the primary tab.
 */
export function adoptBroadcastBalance(balanceSat: number): void {
  railState.update((s) => ({
    ...s,
    spark: { ...s.spark, state: "connected", balanceSat },
    sparkBalanceSynced: true,
    showingCachedBalance: false,
  }));
}

export function setUnclaimedDeposits(count: number): void {
  railState.update((s) => ({ ...s, unclaimedDeposits: count }));
}

export function setStableBalanceEnabledStore(enabled: boolean): void {
  railState.update((s) => ({
    ...s,
    stableBalanceEnabled: enabled,
    stableBalanceConversionError: enabled
      ? s.stableBalanceConversionError
      : null,
  }));
}

export function setStableBalanceConversionError(error: string | null): void {
  railState.update((s) => ({ ...s, stableBalanceConversionError: error }));
}

/** Refresh opt-in USDB setting from Spark user settings. */
export async function refreshStableBalanceSetting(): Promise<boolean> {
  if (!adapters.spark.isConnected()) return false;
  try {
    const settings = await getStableBalanceSettings();
    railState.update((s) => ({
      ...s,
      stableBalanceEnabled: settings.enabled,
    }));
    return settings.enabled;
  } catch (error) {
    sdkLogger.warn("[rails] failed to read stable balance setting:", error);
    return false;
  }
}

export interface RefreshBalancesOptions {
  ensureSynced?: boolean;
  userId?: string | null;
}

/**
 * Refresh balances across ALL rails (Spark BTC, Spark tokens including USDB,
 * unclaimed Bitcoin deposits, recoverable funds, and Liquid L-BTC / USDT /
 * other Liquid assets). A failing rail leaves its last known value intact.
 */
export async function refreshBalances(
  options: RefreshBalancesOptions = {},
): Promise<void> {
  if (options.userId) activeCacheUserId = String(options.userId);

  const refreshOne = async (rail: Rail) => {
    const adapter = adapters[rail];
    if (!adapter.isConnected()) return;
    try {
      let balance: RailBalance;
      if (rail === "spark" && options.ensureSynced) {
        const sparkMod = await import("$lib/rails/spark");
        balance =
          typeof sparkMod.getSyncedSparkBalance === "function"
            ? await sparkMod.getSyncedSparkBalance()
            : await adapter.getBalance();
      } else {
        balance = await adapter.getBalance();
      }
      railState.update((s) => {
        if (rail === "spark") {
          const isSyncedNow =
            s.sparkBalanceSynced ||
            Boolean(options.ensureSynced) ||
            balance.balanceSat > 0 ||
            (balance.tokens?.length ?? 0) > 0;
          // While awaiting initial sync, never overwrite a positive cached
          // balance with an unsynced 0 from getInfo({}).
          const keepCached =
            !isSyncedNow &&
            s.showingCachedBalance &&
            balance.balanceSat === 0 &&
            s.spark.balanceSat > 0;
          return {
            ...s,
            spark: {
              ...s.spark,
              state: "connected",
              balanceSat: keepCached ? s.spark.balanceSat : balance.balanceSat,
              assets: balance.assets ?? [],
              tokens: balance.tokens ?? [],
              recoverableFundsSats: balance.recoverableFundsSats ?? 0,
            },
            sparkBalanceSynced: isSyncedNow,
            showingCachedBalance: isSyncedNow ? false : s.showingCachedBalance,
          };
        }
        return {
          ...s,
          [rail]: {
            ...s[rail],
            state: "connected",
            balanceSat: balance.balanceSat,
            assets: balance.assets ?? [],
            tokens: balance.tokens ?? [],
            recoverableFundsSats: balance.recoverableFundsSats ?? 0,
          },
        };
      });
      if (rail === "spark" && activeCacheUserId) {
        const latest = get(railState);
        if (latest.sparkBalanceSynced) {
          writeCachedBalance(activeCacheUserId, latest.spark.balanceSat);
        }
      }
    } catch (error) {
      sdkLogger.warn(`[rails] balance refresh failed for ${rail}:`, error);
    }
  };

  await Promise.all([refreshOne("spark"), refreshOne("liquid")]);

  // Check unclaimed Bitcoin deposits and USDB setting on Spark in parallel so
  // restored phrases surface pending deposits quickly without redundant calls.
  if (adapters.spark.isConnected()) {
    const tasks: Promise<void>[] = [];
    try {
      if (typeof listUnclaimedDeposits === "function") {
        tasks.push(
          listUnclaimedDeposits()
            .then((deposits) => setUnclaimedDeposits(deposits.length))
            .catch((error) => {
              sdkLogger.warn("[rails] unclaimed deposits check failed:", error);
            }),
        );
      }
    } catch (error) {
      sdkLogger.warn("[rails] unclaimed deposits check failed:", error);
    }
    try {
      if (
        typeof getStableBalanceSettings === "function" &&
        get(railState).stableBalanceEnabled === null
      ) {
        tasks.push(
          getStableBalanceSettings()
            .then((settings) => {
              railState.update((s) => ({
                ...s,
                stableBalanceEnabled: settings.enabled,
              }));
            })
            .catch((error) => {
              sdkLogger.warn(
                "[rails] stable balance setting check failed:",
                error,
              );
            }),
        );
      }
    } catch (error) {
      sdkLogger.warn("[rails] stable balance setting check failed:", error);
    }
    await Promise.all(tasks);
  }
}

export const sparkBalance = derived(railState, ($s) => $s.spark.balanceSat);
export const liquidBalance = derived(railState, ($s) => $s.liquid.balanceSat);
export const liquidAssets = derived(railState, ($s) => $s.liquid.assets);
export const sparkTokenBalances = derived(railState, ($s) => $s.spark.tokens);
export const sparkRecoverableFundsSats = derived(
  railState,
  ($s) => $s.spark.recoverableFundsSats,
);
export const sparkAvailable = derived(
  railState,
  ($s) => $s.spark.state === "connected",
);
export const liquidAvailable = derived(
  railState,
  ($s) => $s.liquid.state === "connected",
);
export const unclaimedDepositCount = derived(
  railState,
  ($s) => $s.unclaimedDeposits,
);
export const stableBalanceEnabled = derived(
  railState,
  ($s) => $s.stableBalanceEnabled,
);
export const stableBalanceConversionError = derived(
  railState,
  ($s) => $s.stableBalanceConversionError,
);
export const sparkBalanceSynced = derived(
  railState,
  ($s) => $s.sparkBalanceSynced,
);
export const showingCachedBalance = derived(
  railState,
  ($s) => $s.showingCachedBalance,
);
