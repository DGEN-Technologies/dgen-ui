import { formatTokenAmount } from "./sparkTokens";
import { formatCrossChainAssetLabel } from "./crossChain";

export interface SparkPaymentTokenInfo {
  identifier: string;
  ticker: string;
  name: string;
  decimals: number;
  rawAmount: string;
  formattedAmount: string;
  txHash?: string;
  txType?: string;
}

export interface SparkConversionSummary {
  status: string;
  provider?: string;
  fromLabel: string;
  toLabel: string;
  summary: string;
  feeLabel?: string;
  needsRefund: boolean;
  externalTxHash?: string;
  refundTxHash?: string;
}

type AnyRec = Record<string, any>;

/**
 * Plain English label for a conversion status. Accepts camelCase, lowercase,
 * snake_case, or spaced variants, and falls back to the raw value.
 */
export function formatConversionStatusLabel(status: unknown): string {
  const raw = String(status ?? "").trim();
  if (!raw) return "Pending";
  const key = raw.toLowerCase().replace(/[\s_-]+/g, "");
  switch (key) {
    case "pending":
      return "Pending";
    case "completed":
    case "complete":
      return "Completed";
    case "failed":
      return "Failed";
    case "refundneeded":
      return "Refund needed";
    case "refunded":
      return "Refunded";
    default:
      return raw;
  }
}

function isRefundNeeded(status: unknown): boolean {
  return (
    String(status ?? "")
      .toLowerCase()
      .replace(/[\s_-]+/g, "") === "refundneeded"
  );
}

function toBigIntSafe(value: unknown): bigint | null {
  try {
    if (typeof value === "bigint") return value;
    if (typeof value === "number" && Number.isFinite(value)) {
      return BigInt(Math.trunc(value));
    }
    if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
      return BigInt(value.trim());
    }
  } catch {
    return null;
  }
  return null;
}

function formatConversionSide(side: AnyRec | undefined): string {
  if (!side || typeof side !== "object") return "";
  const asset = side.asset ?? {};
  const ticker = String(asset.ticker ?? "").trim() || "BTC";
  const decimals = Number.isFinite(Number(asset.decimals))
    ? Math.max(0, Math.trunc(Number(asset.decimals)))
    : ticker.toUpperCase() === "BTC"
      ? 8
      : 6;
  const raw = toBigIntSafe(side.amount);
  const amountText =
    raw !== null
      ? ticker.toUpperCase() === "BTC" || ticker.toUpperCase() === "SATS"
        ? `${raw.toLocaleString("en-US")} sats`
        : `${formatTokenAmount(raw, decimals)} ${ticker}`
      : ticker;

  const chain = side.chain;
  if (chain && chain.type === "external" && chain.name) {
    return `${amountText} (${formatCrossChainAssetLabel(ticker, String(chain.name))})`;
  }
  return amountText;
}

/**
 * Extract structured token metadata from a Spark SDK token payment so the UI
 * renders the true token amount (for example "12.50 USDB") instead of 0 sats.
 */
export function extractSparkTokenInfo(
  payment: unknown,
): SparkPaymentTokenInfo | undefined {
  if (!payment || typeof payment !== "object") return undefined;
  const p = payment as AnyRec;
  const details = p.details as AnyRec | undefined;
  if (p.method !== "token" && details?.type !== "token") return undefined;

  const meta = details?.metadata ?? {};
  const decimalsRaw = Number(meta.decimals ?? 6);
  const decimals = Number.isFinite(decimalsRaw)
    ? Math.max(0, Math.trunc(decimalsRaw))
    : 6;
  const raw = toBigIntSafe(p.amount) ?? 0n;
  const ticker = String(meta.ticker ?? "").trim() || "TOKEN";
  const name = String(meta.name ?? "").trim() || ticker;
  const identifier = String(meta.identifier ?? "");

  return {
    identifier,
    ticker,
    name,
    decimals,
    rawAmount: raw.toString(),
    formattedAmount: formatTokenAmount(raw, decimals),
    txHash: typeof details?.txHash === "string" ? details.txHash : undefined,
    txType: typeof details?.txType === "string" ? details.txType : undefined,
  };
}

/**
 * Extract human-readable conversion details from either top-level
 * payment.conversionDetails (Spark 0.32) or details.conversionInfo.
 */
export function extractConversionSummary(
  payment: unknown,
): SparkConversionSummary | undefined {
  if (!payment || typeof payment !== "object") return undefined;
  const p = payment as AnyRec;

  const cd = p.conversionDetails as AnyRec | undefined;
  if (cd && typeof cd === "object") {
    const first = Array.isArray(cd.conversions) ? cd.conversions[0] : undefined;
    const status = formatConversionStatusLabel(
      cd.status ?? first?.status ?? "pending",
    );
    const fromLabel = formatConversionSide(first?.from);
    const toLabel = formatConversionSide(first?.to);
    const summary =
      fromLabel && toLabel
        ? `Converted ${fromLabel} to ${toLabel}`
        : `Conversion (${status})`;

    let feeLabel: string | undefined;
    const fromFee = toBigIntSafe(first?.from?.fee);
    if (fromFee && fromFee > 0n && first?.from?.asset) {
      const fTicker = String(first.from.asset.ticker ?? "").trim();
      const fDecimals = Number(first.from.asset.decimals ?? 0);
      feeLabel =
        fTicker.toUpperCase() === "BTC" || fTicker.toUpperCase() === "SATS"
          ? `${fromFee.toLocaleString("en-US")} sats`
          : `${formatTokenAmount(fromFee, fDecimals)} ${fTicker}`.trim();
    }

    return {
      status,
      provider:
        typeof first?.provider === "string" ? first.provider : undefined,
      fromLabel,
      toLabel,
      summary,
      feeLabel,
      needsRefund: isRefundNeeded(status),
    };
  }

  const info = p.details?.conversionInfo as AnyRec | undefined;
  if (info && typeof info === "object") {
    const status = formatConversionStatusLabel(info.status ?? "pending");
    const provider = typeof info.type === "string" ? info.type : undefined;
    if (info.type === "orchestra" || info.type === "boltz") {
      const asset = String(info.asset ?? "Stablecoin").toUpperCase();
      const chain = String(info.chain ?? "");
      const label = chain ? formatCrossChainAssetLabel(asset, chain) : asset;
      const decimals = Number.isFinite(Number(info.assetDecimals))
        ? Math.max(0, Math.trunc(Number(info.assetDecimals)))
        : 6;
      const outRaw = toBigIntSafe(info.deliveredAmount ?? info.estimatedOut);
      const outText =
        outRaw !== null
          ? `${formatTokenAmount(outRaw, decimals)} ${asset}`
          : asset;
      return {
        status,
        provider,
        fromLabel: "Spark",
        toLabel: `${outText} (${label})`,
        summary: `Cross-chain ${label}: ${outText}`,
        needsRefund: isRefundNeeded(status),
        externalTxHash:
          typeof info.externalTxHash === "string"
            ? info.externalTxHash
            : undefined,
        refundTxHash:
          typeof info.refundTxHash === "string" ? info.refundTxHash : undefined,
      };
    }

    return {
      status,
      provider,
      fromLabel: "BTC",
      toLabel: "USDB",
      summary: `Stable balance conversion (${status})`,
      needsRefund: isRefundNeeded(status),
    };
  }

  return undefined;
}

export interface StableBalanceHistoryEntry {
  id: string;
  timestamp: number;
  summary: string;
  status: string;
  feeLabel?: string;
  needsRefund: boolean;
}

/**
 * Pick USD Stable Balance (Bitcoin to USDB or USDB to Bitcoin) conversions
 * from Spark payments for the conversion history in USDB settings.
 * Cross-chain USDT or USDC conversions are left out.
 */
export function selectStableBalanceHistory(
  payments: Array<{
    id: string;
    timestamp: number;
    conversionSummary?: SparkConversionSummary;
  }>,
  limit = 10,
): StableBalanceHistoryEntry[] {
  const out: StableBalanceHistoryEntry[] = [];
  for (const p of payments ?? []) {
    const c = p?.conversionSummary;
    if (!c) continue;
    const provider = String(c.provider ?? "").toLowerCase();
    if (provider === "orchestra" || provider === "boltz") continue;
    const text = (
      c.summary +
      " " +
      c.fromLabel +
      " " +
      c.toLabel
    ).toLowerCase();
    const isStable =
      provider === "amm" ||
      text.includes("stable balance") ||
      text.includes("usdb");
    if (!isStable) continue;
    out.push({
      id: p.id,
      timestamp: p.timestamp,
      summary: c.summary,
      status: c.status,
      feeLabel: c.feeLabel,
      needsRefund: c.needsRefund,
    });
  }
  out.sort((a, b) => b.timestamp - a.timestamp);
  return out.slice(0, Math.max(0, limit));
}

/** Format a Unix seconds timestamp for the conversion history list. */
export function formatHistoryTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  return new Date(timestamp * 1000).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
