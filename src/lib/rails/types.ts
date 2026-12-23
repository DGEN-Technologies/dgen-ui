/**
 * The normalized payment vocabulary shared by both SDKs.
 *
 * Only what the UI consumes is normalized. The SDK surface is not
 * abstracted; screens that need rail-specific fields narrow on `rail`
 * and read `raw`.
 */

import type { SparkTokenBalance } from "./sparkTokens";
import type {
  SparkConversionSummary,
  SparkPaymentTokenInfo,
} from "./paymentFormat";

export type { SparkTokenBalance } from "./sparkTokens";
export type {
  SparkConversionSummary,
  SparkPaymentTokenInfo,
} from "./paymentFormat";

export type Rail = "spark" | "liquid";

export type RailPaymentStatus = "pending" | "complete" | "failed";

export type RailPaymentMethod =
  | "lightning"
  | "onchain"
  | "spark"
  | "liquid"
  | "usdt"
  | "token";

export interface RailPayment {
  /** Stable id. Spark: `payment.id`. Liquid: `txId`, falling back to a synthetic key. */
  id: string;
  rail: Rail;
  direction: "send" | "receive";
  status: RailPaymentStatus;
  /** Integer sats. Always positive; use `direction` for sign. Zero for Spark token payments. */
  amountSat: number;
  feeSat: number;
  /** Unix seconds. */
  timestamp: number;
  method: RailPaymentMethod;
  /** Liquid only. Present for L-BTC and L-USDT. */
  assetId?: string;
  /** Spark token payments (for example USDB): human-readable token metadata and amount. */
  tokenInfo?: SparkPaymentTokenInfo;
  /** Spark 0.32 stable balance or cross-chain conversion summary, when present. */
  conversionSummary?: SparkConversionSummary;
  /** The source SDK payment, for rail-specific detail screens. */
  raw: unknown;
}

export type RailConnectionState = "connecting" | "connected" | "unavailable";

export interface RailBalance {
  rail: Rail;
  /** Integer sats. For Liquid this is the L-BTC balance. */
  balanceSat: number;
  /**
   * Spark only: non-zero Spark token balances (for example USDB) found in
   * getInfo().tokenBalances, so a restored phrase that holds tokens shows
   * them instead of looking empty.
   */
  tokens?: SparkTokenBalance[];
  /** Spark only: recoverable funds reported by getInfo().recoverableFundsSats. */
  recoverableFundsSats?: number;
  /** Liquid only: per-asset balances, including USDT and any other Liquid assets. */
  assets?: Array<{
    assetId: string;
    /**
     * The sats figure. The SDK's AssetBalance also has an optional `balance`
     * field that is NOT sats; keep both so non-BTC assets are never dropped.
     */
    balanceSat: number;
    name?: string;
    ticker?: string;
    balance?: number;
  }>;
}

export type RailEvent =
  | { type: "synced"; rail: Rail }
  | { type: "paymentPending"; rail: Rail; payment: RailPayment }
  | { type: "paymentSucceeded"; rail: Rail; payment: RailPayment }
  | { type: "paymentFailed"; rail: Rail; payment: RailPayment }
  | { type: "paymentUpdated"; rail: Rail; payment: RailPayment }
  | { type: "balanceChanged"; rail: Rail }
  /** Spark only: on-chain deposits needing manual claim. */
  | { type: "depositsNeedClaim"; rail: "spark"; count: number }
  /** Spark only: stable balance auto-conversion failed. */
  | {
      type: "stableBalanceConversionFailed";
      rail: "spark";
      conversion: string;
      error: string;
      retryInSecs?: number;
    };

export interface RailAdapter {
  readonly rail: Rail;
  /** `userId` lets the Liquid SDK detect account switches; Spark uses it for identity isolation. */
  connect(mnemonic: string, userId?: string): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  getBalance(): Promise<RailBalance>;
  listPayments(limit?: number): Promise<RailPayment[]>;
  onEvent(handler: (event: RailEvent) => void): Promise<string>;
  offEvent(listenerId: string): Promise<void>;
}
