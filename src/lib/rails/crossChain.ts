import type * as sparkSdk from "@breeztech/breez-sdk-spark/web";
import { getSparkSdk } from "./spark";
import { formatTokenAmount } from "./sparkTokens";
import { USDB_TOKEN_IDENTIFIER } from "./balances";

export const DEFAULT_CROSS_CHAIN_SLIPPAGE_BPS = 50; // 0.5%

const NETWORK_LABELS: Record<string, string> = {
  tron: "Tron (TRC20)",
  trc20: "Tron (TRC20)",
  solana: "Solana",
  sol: "Solana",
  base: "Base",
  arbitrum: "Arbitrum",
  arb: "Arbitrum",
  ethereum: "Ethereum (ERC20)",
  eth: "Ethereum (ERC20)",
  erc20: "Ethereum (ERC20)",
  polygon: "Polygon",
  matic: "Polygon",
  optimism: "Optimism",
  op: "Optimism",
  bsc: "BNB Smart Chain",
  bnb: "BNB Smart Chain",
  avalanche: "Avalanche",
  avax: "Avalanche",
};

const NETWORK_PRIORITY: Record<string, number> = {
  tron: 1,
  solana: 2,
  base: 3,
  arbitrum: 4,
  ethereum: 5,
  polygon: 6,
  optimism: 7,
  bsc: 8,
};

const SUPPORTED_STABLECOINS = new Set(["USDT", "USDC"]);

/**
 * Format an external network name into a plain, distinct user-facing label.
 * Always kept clearly separate from Liquid ("USDT on Liquid") and USDB
 * ("USD balance (USDB)").
 */
export function formatCrossChainNetworkLabel(chain: string): string {
  const key = (chain ?? "").trim().toLowerCase();
  if (!key) return "External Network";
  if (NETWORK_LABELS[key]) return NETWORK_LABELS[key];
  return key
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/**
 * Format an asset + network pair with unambiguous wording, for example:
 * "USDT on Tron (TRC20)", "USDC on Solana", "USDC on Base".
 */
export function formatCrossChainAssetLabel(
  asset: string,
  chain: string,
): string {
  const ticker = (asset ?? "").trim().toUpperCase() || "TOKEN";
  const network = formatCrossChainNetworkLabel(chain);
  return `${ticker} on ${network}`;
}

export function routeKey(route: sparkSdk.CrossChainRoutePair): string {
  return [
    route.provider,
    route.chain.toLowerCase(),
    route.chainId ?? "",
    route.asset.toUpperCase(),
    route.contractAddress ?? "",
  ].join(":");
}

/**
 * Keep only USDT and USDC routes from the SDK and order major networks first
 * (Tron, Solana, Base, Arbitrum, Ethereum, Polygon, Optimism).
 */
export function filterStablecoinRoutes(
  routes: sparkSdk.CrossChainRoutePair[],
): sparkSdk.CrossChainRoutePair[] {
  const seen = new Set<string>();
  const filtered: sparkSdk.CrossChainRoutePair[] = [];

  for (const r of routes ?? []) {
    if (!r || !r.asset || !r.chain) continue;
    const ticker = r.asset.trim().toUpperCase();
    if (!SUPPORTED_STABLECOINS.has(ticker)) continue;
    const key = `${ticker}:${r.chain.toLowerCase()}:${r.chainId ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    filtered.push(r);
  }

  return filtered.sort((a, b) => {
    const pa = NETWORK_PRIORITY[a.chain.toLowerCase()] ?? 99;
    const pb = NETWORK_PRIORITY[b.chain.toLowerCase()] ?? 99;
    if (pa !== pb) return pa - pb;
    if (a.asset.toUpperCase() !== b.asset.toUpperCase()) {
      return a.asset.toUpperCase().localeCompare(b.asset.toUpperCase());
    }
    return a.chain.localeCompare(b.chain);
  });
}

/**
 * Convert a human decimal amount string (e.g. "25.50") into integer base units
 * for the token's decimals without floating-point rounding bugs.
 */
export function decimalToBaseUnits(
  amountStr: string,
  decimals: number,
): bigint {
  const cleaned = (amountStr ?? "").trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error("Enter a valid positive amount");
  }
  const places =
    Number.isInteger(decimals) && decimals >= 0 ? Math.min(decimals, 18) : 6;
  const [wholePart, fracPart = ""] = cleaned.split(".");
  if (fracPart.length > places) {
    throw new Error(`Use at most ${places} decimal places`);
  }
  const paddedFrac = fracPart.padEnd(places, "0");
  const combined = (wholePart + paddedFrac).replace(/^0+(?=\d)/, "");
  const value = BigInt(combined || "0");
  if (value <= 0n) {
    throw new Error("Amount must be greater than 0");
  }
  return value;
}

export function formatBaseUnits(
  amount: bigint | number | string | undefined,
  decimals: number,
): string {
  if (amount === undefined || amount === null) return "0";
  const raw = typeof amount === "bigint" ? amount : BigInt(String(amount));
  return formatTokenAmount(raw, decimals);
}

/**
 * Fast syntactic check used by /send before calling sdk.parse(), so pasting
 * an EVM (0x...), Tron (T...), or Solana address immediately offers the
 * cross-chain USDT/USDC send flow.
 */
export function looksLikeCrossChainAddress(
  input: string,
): "evm" | "tron" | "solana" | null {
  const trimmed = (input ?? "").trim();
  if (!trimmed || trimmed.includes(" ") || trimmed.includes("@")) return null;
  if (/^0x[a-fA-F0-9]{40}$/.test(trimmed)) return "evm";
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trimmed)) return "tron";
  // Solana base58 public key (32-44 chars), excluding Bitcoin/Liquid prefixes
  if (
    /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed) &&
    !/^(1|3|2|G|H|Q|V|C|T|bc1|tb1|lq1|ex1|lnbc|lntb)/i.test(trimmed)
  ) {
    return "solana";
  }
  return null;
}

export interface CrossChainLimitCheck {
  ok: boolean;
  error?: string;
  minUsd?: number;
  maxUsd?: number;
}

/**
 * Check an amount against a route's advertised USD/base-unit limits upfront.
 */
export function validateCrossChainAmount(
  amountStr: string,
  route: sparkSdk.CrossChainRoutePair,
): CrossChainLimitCheck {
  let baseUnits: bigint;
  try {
    baseUnits = decimalToBaseUnits(amountStr, route.decimals);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }

  const limits = route.acceptedAssets?.[0]?.limits;
  if (!limits) return { ok: true };

  const minUsd =
    typeof limits.minUsdCents === "number"
      ? limits.minUsdCents / 100
      : undefined;
  const maxUsd =
    typeof limits.maxUsdCents === "number"
      ? limits.maxUsdCents / 100
      : undefined;

  const numericUsd = Number(amountStr.trim().replace(/,/g, ""));
  if (minUsd !== undefined && numericUsd < minUsd) {
    return {
      ok: false,
      minUsd,
      maxUsd,
      error: `Minimum for ${formatCrossChainAssetLabel(route.asset, route.chain)} is $${minUsd.toFixed(2)}`,
    };
  }
  if (maxUsd !== undefined && numericUsd > maxUsd) {
    return {
      ok: false,
      minUsd,
      maxUsd,
      error: `Maximum for ${formatCrossChainAssetLabel(route.asset, route.chain)} is $${maxUsd.toFixed(2)}`,
    };
  }
  if (limits.minAmount !== undefined && baseUnits < limits.minAmount) {
    return {
      ok: false,
      minUsd,
      maxUsd,
      error: `Minimum amount is ${formatBaseUnits(limits.minAmount, route.decimals)} ${route.asset.toUpperCase()}`,
    };
  }
  if (limits.maxAmount !== undefined && baseUnits > limits.maxAmount) {
    return {
      ok: false,
      minUsd,
      maxUsd,
      error: `Maximum amount is ${formatBaseUnits(limits.maxAmount, route.decimals)} ${route.asset.toUpperCase()}`,
    };
  }

  return { ok: true, minUsd, maxUsd };
}

export async function listCrossChainReceiveRoutes(): Promise<
  sparkSdk.CrossChainRoutePair[]
> {
  const sdk = getSparkSdk();
  if (!sdk) throw new Error("Spark wallet is still connecting");
  const routes = await sdk.getCrossChainRoutes({ type: "receive" });
  return filterStablecoinRoutes(routes);
}

export interface CrossChainReceiveQuote {
  route: sparkSdk.CrossChainRoutePair;
  assetLabel: string;
  networkLabel: string;
  depositAddress: string;
  depositAmountFormatted: string;
  expectedReceivedFormatted: string;
  destinationAsset: string;
  serviceFeeFormatted: string;
  slippagePercent: string;
  expiresAt: number;
  quoteId: string;
}

export async function createCrossChainReceiveQuote(options: {
  route: sparkSdk.CrossChainRoutePair;
  amountStr: string;
  destination?: "bitcoin" | "usdb";
  maxSlippageBps?: number;
}): Promise<CrossChainReceiveQuote> {
  const sdk = getSparkSdk();
  if (!sdk) throw new Error("Spark wallet is still connecting");

  const slippageBps =
    options.maxSlippageBps ?? DEFAULT_CROSS_CHAIN_SLIPPAGE_BPS;
  const amount = decimalToBaseUnits(options.amountStr, options.route.decimals);
  const destination: sparkSdk.SparkAsset =
    options.destination === "usdb"
      ? { type: "token", tokenIdentifier: USDB_TOKEN_IDENTIFIER }
      : { type: "bitcoin" };

  const res = await sdk.receivePayment({
    paymentMethod: {
      type: "crossChain",
      route: options.route,
      amount,
      destination,
      feeMode: "feesExcluded",
      maxSlippageBps: slippageBps,
    },
  });

  const info = res.crossChainInfo;
  if (!info) {
    throw new Error("Could not create cross-chain deposit details");
  }

  const serviceFeeAsset =
    info.serviceFeeAsset || options.route.asset.toUpperCase();
  const serviceFeeDecimals =
    info.serviceFeeAssetDecimals ?? options.route.decimals;
  const expectedReceivedFormatted =
    info.destinationAsset?.toUpperCase() === "USDB" ||
    options.destination === "usdb"
      ? `${formatBaseUnits(info.expectedReceivedAmount, 6)} USDB`
      : `${Number(info.expectedReceivedAmount).toLocaleString("en-US")} sats`;

  return {
    route: options.route,
    assetLabel: formatCrossChainAssetLabel(
      options.route.asset,
      options.route.chain,
    ),
    networkLabel: formatCrossChainNetworkLabel(options.route.chain),
    depositAddress: info.depositAddress || res.paymentRequest,
    depositAmountFormatted: `${formatBaseUnits(info.depositAmount, options.route.decimals)} ${options.route.asset.toUpperCase()}`,
    expectedReceivedFormatted,
    destinationAsset:
      options.destination === "usdb" ? "USD balance (USDB)" : "Bitcoin (sats)",
    serviceFeeFormatted: `${formatBaseUnits(info.serviceFeeAmount, serviceFeeDecimals)} ${serviceFeeAsset}`,
    slippagePercent: `${(slippageBps / 100).toFixed(2)}%`,
    expiresAt: info.expiresAt,
    quoteId: info.quoteId,
  };
}

export async function parseCrossChainSendAddress(
  address: string,
): Promise<sparkSdk.CrossChainAddressDetails> {
  const sdk = getSparkSdk();
  if (!sdk) throw new Error("Spark wallet is still connecting");
  const parsed = await sdk.parse(address.trim());
  if (parsed.type !== "crossChainAddress") {
    throw new Error(
      "That address is not a supported external USDT/USDC network address",
    );
  }
  return parsed;
}

export async function listCrossChainSendRoutes(
  addressDetails: sparkSdk.CrossChainAddressDetails,
): Promise<sparkSdk.CrossChainRoutePair[]> {
  const sdk = getSparkSdk();
  if (!sdk) throw new Error("Spark wallet is still connecting");
  const routes = await sdk.getCrossChainRoutes({
    type: "send",
    addressDetails,
  });
  return filterStablecoinRoutes(routes);
}

export interface PreparedCrossChainSend {
  route: sparkSdk.CrossChainRoutePair;
  assetLabel: string;
  networkLabel: string;
  recipientAddress: string;
  youSendFormatted: string;
  recipientReceivesFormatted: string;
  feeFormatted: string;
  sourceTransferFeeSats: number;
  slippagePercent: string;
  /** Max slippage used for this quote, in basis points (50 = 0.5%). */
  slippageBps: number;
  /** Lowest amount the recipient should receive after max slippage. */
  minimumReceivedFormatted: string;
  /** Quote expiry as ISO string or epoch value from the SDK. */
  expiresAt: string;
  /** Quote expiry in milliseconds since epoch, or null if it cannot be read. */
  expiresAtMs: number | null;
  raw: sparkSdk.PrepareSendPaymentResponse;
}

/**
 * Shared risk wording for USDB.
 */
export const USDB_RISK_DISCLOSURE =
  "USDB is a US dollar stablecoin issued by a third party on Spark. It is not cash or a bank deposit, it is not CDIC or FDIC insured, and it can lose value.";

/**
 * Show the USDB risk disclosure under the USDB receive option whenever the
 * opt-in USD Stable Balance is off (or not yet known).
 */
export function shouldShowUsdbReceiveDisclosure(
  stableBalanceEnabled: boolean | null | undefined,
): boolean {
  return stableBalanceEnabled !== true;
}

/**
 * Read a quote expiry (ISO string, epoch seconds, or epoch milliseconds)
 * into milliseconds since epoch. Returns null when it cannot be read.
 */
export function parseQuoteExpiryMs(
  expiresAt: string | number | null | undefined,
): number | null {
  if (expiresAt === null || expiresAt === undefined) return null;
  if (typeof expiresAt === "number") {
    if (!Number.isFinite(expiresAt) || expiresAt <= 0) return null;
    return expiresAt < 1e12
      ? Math.round(expiresAt * 1000)
      : Math.round(expiresAt);
  }
  const text = String(expiresAt).trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) return parseQuoteExpiryMs(Number(text));
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isQuoteExpired(
  expiresAtMs: number | null,
  nowMs: number,
): boolean {
  return expiresAtMs !== null && nowMs >= expiresAtMs;
}

/**
 * "Quote expires: 3:05:09 PM" (local time), or "Quote expires: unknown" when
 * the SDK did not return a readable expiry.
 */
export function formatQuoteExpiry(expiresAtMs: number | null): string {
  if (expiresAtMs === null) return "Quote expires: unknown";
  return "Quote expires: " + new Date(expiresAtMs).toLocaleTimeString();
}

/**
 * Countdown text such as "Expires in 1:05", "Expires in 0:09", or "Expired".
 */
export function formatQuoteCountdown(
  expiresAtMs: number | null,
  nowMs: number,
): string {
  if (expiresAtMs === null) return "";
  const remaining = Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
  if (remaining <= 0) return "Expired";
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  return "Expires in " + minutes + ":" + String(seconds).padStart(2, "0");
}

/**
 * Minimum the recipient should receive: estimatedOut reduced by the max
 * slippage, rounded down in the asset's base units.
 */
export function minimumReceivedBaseUnits(
  estimatedOut: bigint,
  slippageBps: number,
): bigint {
  const bps = Number.isFinite(slippageBps)
    ? Math.min(10000, Math.max(0, Math.round(slippageBps)))
    : 0;
  if (estimatedOut <= 0n) return 0n;
  return (estimatedOut * BigInt(10000 - bps)) / 10000n;
}

export async function prepareCrossChainSend(options: {
  address: string;
  route: sparkSdk.CrossChainRoutePair;
  amountStr: string;
  maxSlippageBps?: number;
}): Promise<PreparedCrossChainSend> {
  const sdk = getSparkSdk();
  if (!sdk) throw new Error("Spark wallet is still connecting");

  const slippageBps =
    options.maxSlippageBps ?? DEFAULT_CROSS_CHAIN_SLIPPAGE_BPS;
  const amount = decimalToBaseUnits(options.amountStr, options.route.decimals);

  const prepareResponse = await sdk.prepareSendPayment({
    paymentRequest: {
      type: "crossChain",
      address: options.address.trim(),
      route: options.route,
      maxSlippageBps: slippageBps,
    },
    amount,
  });

  if (prepareResponse.paymentMethod.type !== "crossChainAddress") {
    throw new Error("Unexpected payment method returned for cross-chain quote");
  }

  const m = prepareResponse.paymentMethod;
  const ticker = options.route.asset.toUpperCase();
  const isTokenSource = Boolean(prepareResponse.tokenIdentifier);
  const youSendFormatted = isTokenSource
    ? `${formatBaseUnits(m.amountIn, 6)} USDB`
    : `${Number(m.amountIn).toLocaleString("en-US")} sats`;

  const serviceFeeAsset = m.serviceFeeAsset || ticker;
  const serviceFeeDecimals =
    m.serviceFeeAssetDecimals ?? options.route.decimals;
  const providerSlippage =
    m.providerContext && m.providerContext.type === "boltz"
      ? m.providerContext.maxSlippageBps
      : undefined;
  const effectiveSlippageBps =
    typeof providerSlippage === "number" && Number.isFinite(providerSlippage)
      ? providerSlippage
      : slippageBps;
  const expiresAtMs = parseQuoteExpiryMs(m.expiresAt);
  const feeFormatted =
    m.serviceFeeAmount > 0n
      ? `${formatBaseUnits(m.serviceFeeAmount, serviceFeeDecimals)} ${serviceFeeAsset}`
      : `${formatBaseUnits(m.feeAmount, options.route.decimals)} ${ticker}`;

  return {
    route: options.route,
    assetLabel: formatCrossChainAssetLabel(
      options.route.asset,
      options.route.chain,
    ),
    networkLabel: formatCrossChainNetworkLabel(options.route.chain),
    recipientAddress: m.recipientAddress,
    youSendFormatted,
    recipientReceivesFormatted: `${formatBaseUnits(m.estimatedOut, options.route.decimals)} ${ticker}`,
    feeFormatted,
    sourceTransferFeeSats: m.sourceTransferFeeSats ?? 0,
    slippagePercent: `${(effectiveSlippageBps / 100).toFixed(2)}%`,
    slippageBps: effectiveSlippageBps,
    minimumReceivedFormatted: `${formatBaseUnits(
      minimumReceivedBaseUnits(m.estimatedOut, effectiveSlippageBps),
      options.route.decimals,
    )} ${ticker}`,
    expiresAt: m.expiresAt,
    expiresAtMs,
    raw: prepareResponse,
  };
}

export async function executeCrossChainSend(
  prepared: PreparedCrossChainSend,
): Promise<sparkSdk.Payment> {
  const sdk = getSparkSdk();
  if (!sdk) throw new Error("Spark wallet is still connecting");
  const response = await sdk.sendPayment({
    prepareResponse: prepared.raw,
  });
  return response.payment;
}
