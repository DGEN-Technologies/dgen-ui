import { describe, it, expect } from "vitest";
import {
  extractConversionSummary,
  extractSparkTokenInfo,
  formatConversionStatusLabel,
  selectStableBalanceHistory,
  formatHistoryTime,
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
    expect(summary?.status).toBe("Completed");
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

describe("formatConversionStatusLabel", () => {
  it("maps raw SDK statuses to plain English", () => {
    expect(formatConversionStatusLabel("refundNeeded")).toBe("Refund needed");
    expect(formatConversionStatusLabel("refund_needed")).toBe("Refund needed");
    expect(formatConversionStatusLabel("REFUNDNEEDED")).toBe("Refund needed");
    expect(formatConversionStatusLabel("refunded")).toBe("Refunded");
    expect(formatConversionStatusLabel("failed")).toBe("Failed");
    expect(formatConversionStatusLabel("pending")).toBe("Pending");
    expect(formatConversionStatusLabel("completed")).toBe("Completed");
    expect(formatConversionStatusLabel("")).toBe("Pending");
  });

  it("shows plain English status in conversion summaries", () => {
    const summary = extractConversionSummary({
      conversionDetails: { status: "refundNeeded", conversions: [] },
    });
    expect(summary?.status).toBe("Refund needed");
    expect(summary?.needsRefund).toBe(true);
  });
});

describe("selectStableBalanceHistory", () => {
  const amm = {
    id: "a",
    timestamp: 200,
    conversionSummary: {
      status: "Completed",
      provider: "amm",
      fromLabel: "1,000 sats",
      toLabel: "0.45 USDB",
      summary: "Converted 1,000 sats to 0.45 USDB",
      feeLabel: "10 sats",
      needsRefund: false,
    },
  };
  const orchestra = {
    id: "b",
    timestamp: 300,
    conversionSummary: {
      status: "Completed",
      provider: "orchestra",
      fromLabel: "Spark",
      toLabel: "25 USDT (USDT on Tron)",
      summary: "Cross-chain USDT on Tron (TRC20): 25 USDT",
      needsRefund: false,
    },
  };
  const plain = { id: "c", timestamp: 400 };

  it("keeps only USDB stable balance conversions, newest first", () => {
    const older = { ...amm, id: "d", timestamp: 100 };
    const out = selectStableBalanceHistory([older, orchestra, plain, amm]);
    expect(out.map((e) => e.id)).toEqual(["a", "d"]);
    expect(out[0].summary).toBe("Converted 1,000 sats to 0.45 USDB");
    expect(out[0].feeLabel).toBe("10 sats");
  });

  it("limits the list and formats times", () => {
    const many = Array.from({ length: 15 }, (_, i) => ({
      ...amm,
      id: "p" + i,
      timestamp: 1000 + i,
    }));
    expect(selectStableBalanceHistory(many, 10)).toHaveLength(10);
    expect(formatHistoryTime(0)).toBe("");
    expect(formatHistoryTime(1_700_000_000)).toMatch(/Nov 1[45]/);
  });
});
