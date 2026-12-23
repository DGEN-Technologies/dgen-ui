import { describe, it, expect } from "vitest";
import {
  extractConversionSummary,
  extractSparkTokenInfo,
} from "./paymentFormat";
import { USDB_TOKEN_IDENTIFIER } from "./balances";

describe("extractSparkTokenInfo", () => {
  it("formats Spark USDB token payment metadata accurately", () => {
    const info = extractSparkTokenInfo({
      method: "token",
      amount: 12_500_000n,
      details: {
        type: "token",
        txHash: "abc123",
        txType: "transfer",
        metadata: {
          identifier: USDB_TOKEN_IDENTIFIER,
          ticker: "USDB",
          name: "USDB",
          decimals: 6,
        },
      },
    });
    expect(info).toEqual({
      identifier: USDB_TOKEN_IDENTIFIER,
      ticker: "USDB",
      name: "USDB",
      decimals: 6,
      rawAmount: "12500000",
      formattedAmount: "12.5",
      txHash: "abc123",
      txType: "transfer",
    });
  });

  it("returns undefined for non-token payments", () => {
    expect(
      extractSparkTokenInfo({ method: "lightning", amount: 1000n }),
    ).toBeUndefined();
  });
});

describe("extractConversionSummary", () => {
  it("formats top-level conversionDetails for BTC to USDB", () => {
    const summary = extractConversionSummary({
      conversionDetails: {
        status: "completed",
        conversions: [
          {
            provider: "amm",
            status: "completed",
            from: {
              chain: { type: "spark" },
              asset: { ticker: "BTC", decimals: 8 },
              amount: 10_000n,
              fee: 25n,
            },
            to: {
              chain: { type: "spark" },
              asset: { ticker: "USDB", decimals: 6 },
              amount: 9_850_000n,
              fee: 0n,
            },
          },
        ],
      },
    });
    expect(summary?.status).toBe("completed");
    expect(summary?.summary).toBe("Converted 10,000 sats to 9.85 USDB");
    expect(summary?.feeLabel).toBe("25 sats");
    expect(summary?.needsRefund).toBe(false);
  });

  it("formats Orchestra cross-chain conversionInfo with distinct network label", () => {
    const summary = extractConversionSummary({
      details: {
        type: "spark",
        conversionInfo: {
          type: "orchestra",
          chain: "tron",
          asset: "USDT",
          assetDecimals: 6,
          estimatedOut: 50_000_000n,
          status: "refundNeeded",
          recipientAddress: "T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb",
          orderId: "ord_1",
          quoteId: "q_1",
        },
      },
    });
    expect(summary?.summary).toContain("USDT on Tron (TRC20)");
    expect(summary?.summary).toContain("50 USDT");
    expect(summary?.needsRefund).toBe(true);
  });
});
