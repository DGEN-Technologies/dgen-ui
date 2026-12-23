import { ASSET_IDS } from "$lib/assets";
import type { SparkTokenBalance } from "./sparkTokens";

/**
 * Mainnet USDB token identifier on Spark (Brale regulated USD stablecoin).
 */
// Public mainnet Spark asset identifier (not a secret).
export const USDB_TOKEN_IDENTIFIER =
  "btkn1xgrvjwey5ngcagvap2dzzvsy4uk8ua9x69k82dwvt5e7ef9drm9qztux87"; // gitleaks:allow

/**
 * Active label registered in Spark's stableBalanceConfig for USDB.
 */
export const USDB_STABLE_LABEL = "USD";

export interface LiquidAssetEntry {
  assetId: string;
  balanceSat: number;
  name?: string;
  ticker?: string;
  /** Optional decimal balance fallback if balanceSat is 0 on a non-BTC Liquid asset. */
  balance?: number;
}

export interface MultiRailBalanceInput {
  sparkSats: number;
  sparkTokens?: SparkTokenBalance[];
  liquidAssets?: LiquidAssetEntry[];
  /** Current BTC price in the user's fiat currency (e.g. USD per 1 BTC). */
  btcFiatRate?: number;
  unclaimedDepositsCount?: number;
  recoverableFundsSats?: number;
}

export interface UsdbBalanceSummary {
  identifier: string;
  ticker: string;
  name: string;
  rawBalance: string;
  formattedBalance: string;
  /** Numeric USD value (1 USDB = 1 USD). */
  amountUsd: number;
}

export interface LiquidAssetSummary {
  assetId: string;
  ticker: string;
  name: string;
  networkLabel: string;
  balanceSat: number;
  formattedAmount: string;
}

export interface MultiRailBalanceSummary {
  btcSats: number;
  btcFiatValue: number;
  usdb: UsdbBalanceSummary | null;
  otherSparkTokens: SparkTokenBalance[];
  liquidLbtcSats: number;
  liquidUsdtUnits: number;
  liquidUsdtUsd: number;
  otherLiquidAssets: LiquidAssetSummary[];
  /** Combined Spark balance in USD/fiat: BTC (in fiat) + USDB (1:1 USD). */
  combinedSparkFiat: number;
  /** True when any rail holds non-zero funds, tokens, or unclaimed/recoverable BTC. */
  hasAnyBalance: boolean;
  /** True when the user holds any asset besides plain Spark BTC (triggers the breakdown list). */
  hasMultiAssetBreakdown: boolean;
  unclaimedDepositsCount: number;
  recoverableFundsSats: number;
}

const SATS_PER_BTC = 100_000_000;

export function isUsdbToken(token: SparkTokenBalance): boolean {
  if (!token) return false;
  if (
    token.identifier &&
    token.identifier.toLowerCase() === USDB_TOKEN_IDENTIFIER.toLowerCase()
  ) {
    return true;
  }
  return token.ticker?.trim().toUpperCase() === "USDB";
}

function parsePositiveNumber(value: string | number | undefined): number {
  const n = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Build a complete, lossless summary of every balance across Bitcoin/Spark,
 * USDB, other Spark tokens, Liquid L-BTC, USDT on Liquid, other Liquid assets,
 * unclaimed Bitcoin deposits, and recoverable funds.
 */
export function summarizeMultiRailBalances(
  input: MultiRailBalanceInput,
): MultiRailBalanceSummary {
  const btcSats = Math.max(0, Math.floor(Number(input.sparkSats || 0)));
  const rate =
    Number.isFinite(input.btcFiatRate) && (input.btcFiatRate ?? 0) > 0
      ? (input.btcFiatRate as number)
      : 0;
  const btcFiatValue = rate > 0 ? (btcSats / SATS_PER_BTC) * rate : 0;

  let usdb: UsdbBalanceSummary | null = null;
  const otherSparkTokens: SparkTokenBalance[] = [];

  for (const token of input.sparkTokens ?? []) {
    if (!token) continue;
    const numeric = parsePositiveNumber(token.formattedBalance);
    if (numeric <= 0 && (!token.rawBalance || token.rawBalance === "0")) {
      continue;
    }
    if (isUsdbToken(token)) {
      const amountUsd = parsePositiveNumber(token.formattedBalance);
      usdb = {
        identifier: token.identifier || USDB_TOKEN_IDENTIFIER,
        ticker: "USDB",
        name: "USD balance (USDB)",
        rawBalance: token.rawBalance,
        formattedBalance: token.formattedBalance,
        amountUsd,
      };
    } else {
      otherSparkTokens.push(token);
    }
  }

  let liquidLbtcSats = 0;
  let liquidUsdtUnits = 0;
  const otherLiquidAssets: LiquidAssetSummary[] = [];

  for (const asset of input.liquidAssets ?? []) {
    if (!asset || !asset.assetId) continue;
    const units = Math.max(0, Math.floor(Number(asset.balanceSat || 0)));
    const decimalFallback = parsePositiveNumber(asset.balance);
    if (units <= 0 && decimalFallback <= 0) continue;

    if (asset.assetId === ASSET_IDS.LBTC) {
      liquidLbtcSats += units;
    } else if (asset.assetId === ASSET_IDS.USDT) {
      liquidUsdtUnits += units;
    } else {
      const ticker =
        asset.ticker?.trim() ||
        asset.name?.trim() ||
        asset.assetId.slice(0, 8).toUpperCase();
      const name = asset.name?.trim() || ticker;
      const formattedAmount =
        decimalFallback > 0
          ? decimalFallback.toString()
          : (units / SATS_PER_BTC).toFixed(8).replace(/\.?0+$/, "");
      otherLiquidAssets.push({
        assetId: asset.assetId,
        ticker,
        name,
        networkLabel: `${name} on Liquid`,
        balanceSat: units,
        formattedAmount,
      });
    }
  }

  const liquidUsdtUsd = liquidUsdtUnits / SATS_PER_BTC;
  const usdbUsd = usdb?.amountUsd ?? 0;
  const combinedSparkFiat = btcFiatValue + usdbUsd;

  const unclaimedDepositsCount = Math.max(
    0,
    Math.floor(Number(input.unclaimedDepositsCount || 0)),
  );
  const recoverableFundsSats = Math.max(
    0,
    Math.floor(Number(input.recoverableFundsSats || 0)),
  );

  const hasMultiAssetBreakdown =
    usdb !== null ||
    otherSparkTokens.length > 0 ||
    liquidLbtcSats > 0 ||
    liquidUsdtUnits > 0 ||
    otherLiquidAssets.length > 0;

  const hasAnyBalance =
    btcSats > 0 ||
    hasMultiAssetBreakdown ||
    unclaimedDepositsCount > 0 ||
    recoverableFundsSats > 0;

  return {
    btcSats,
    btcFiatValue,
    usdb,
    otherSparkTokens,
    liquidLbtcSats,
    liquidUsdtUnits,
    liquidUsdtUsd,
    otherLiquidAssets,
    combinedSparkFiat,
    hasAnyBalance,
    hasMultiAssetBreakdown,
    unclaimedDepositsCount,
    recoverableFundsSats,
  };
}
