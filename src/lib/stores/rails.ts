import { writable, derived } from "svelte/store";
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
}

const initial: RailsState = {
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
};

export const railState = writable<RailsState>(initial);

export function setRailState(rail: Rail, state: RailConnectionState): void {
  railState.update((s) => ({ ...s, [rail]: { ...s[rail], state } }));
}

/**
 * Adopt a balance broadcast by the primary tab.
 */
export function adoptBroadcastBalance(balanceSat: number): void {
  railState.update((s) => ({
    ...s,
    spark: { ...s.spark, state: "connected", balanceSat },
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

/**
 * Refresh balances across ALL rails (Spark BTC, Spark tokens including USDB,
 * unclaimed Bitcoin deposits, recoverable funds, and Liquid L-BTC / USDT /
 * other Liquid assets). A failing rail leaves its last known value intact.
 */
export async function refreshBalances(): Promise<void> {
  for (const rail of ["spark", "liquid"] as Rail[]) {
    const adapter = adapters[rail];
    if (!adapter.isConnected()) continue;
    try {
      const balance = await adapter.getBalance();
      railState.update((s) => ({
        ...s,
        [rail]: {
          ...s[rail],
          state: "connected",
          balanceSat: balance.balanceSat,
          assets: balance.assets ?? [],
          tokens: balance.tokens ?? [],
          recoverableFundsSats: balance.recoverableFundsSats ?? 0,
        },
      }));
    } catch (error) {
      sdkLogger.warn(`[rails] balance refresh failed for ${rail}:`, error);
    }
  }

  // Always check unclaimed Bitcoin deposits and USDB setting on Spark so a
  // restored 12-word recovery phrase immediately surfaces every pending deposit
  // and stable balance preference without waiting for a live event.
  if (adapters.spark.isConnected()) {
    try {
      if (typeof listUnclaimedDeposits === "function") {
        const deposits = await listUnclaimedDeposits();
        setUnclaimedDeposits(deposits.length);
      }
    } catch (error) {
      sdkLogger.warn("[rails] unclaimed deposits check failed:", error);
    }
    try {
      if (typeof getStableBalanceSettings === "function") {
        const settings = await getStableBalanceSettings();
        railState.update((s) => ({
          ...s,
          stableBalanceEnabled: settings.enabled,
        }));
      }
    } catch (error) {
      sdkLogger.warn("[rails] stable balance setting check failed:", error);
    }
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
