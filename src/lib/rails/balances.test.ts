import { describe, it, expect } from "vitest";
import { ASSET_IDS } from "$lib/assets";
import {
  USDB_TOKEN_IDENTIFIER,
  isUsdbToken,
  summarizeMultiRailBalances,
} from "./balances";

describe("summarizeMultiRailBalances", () => {
  it("detects empty wallet only when every rail and pending source is zero", () => {
    const res = summarizeMultiRailBalances({
      sparkSats: 0,
      sparkTokens: [],
      liquidAssets: [],
      btcFiatRate: 100_000,
    });
    expect(res.hasAnyBalance).toBe(false);
    expect(res.hasMultiAssetBreakdown).toBe(false);
    expect(res.usdb).toBeNull();
    expect(res.otherSparkTokens).toEqual([]);
    expect(res.otherLiquidAssets).toEqual([]);
  });

  it("combines Spark BTC and USDB into combinedSparkFiat and keeps labels clear", () => {
    const res = summarizeMultiRailBalances({
      sparkSats: 50_000, // 0.0005 BTC = $50 at $100k
      sparkTokens: [
        {
          identifier: USDB_TOKEN_IDENTIFIER,
          ticker: "USDB",
          name: "USDB",
          decimals: 6,
          rawBalance: "25500000",
          formattedBalance: "25.5",
        },
      ],
      btcFiatRate: 100_000,
    });
    expect(res.btcSats).toBe(50_000);
    expect(res.btcFiatValue).toBeCloseTo(50, 5);
    expect(res.usdb?.amountUsd).toBeCloseTo(25.5, 5);
    expect(res.usdb?.name).toBe("USD balance (USDB)");
    expect(res.combinedSparkFiat).toBeCloseTo(75.5, 5);
    expect(res.hasAnyBalance).toBe(true);
    expect(res.hasMultiAssetBreakdown).toBe(true);
    expect(res.otherSparkTokens).toEqual([]);
  });

  it("surfaces other restored Spark tokens alongside USDB without dropping them", () => {
    const res = summarizeMultiRailBalances({
      sparkSats: 0,
      sparkTokens: [
        {
          identifier: USDB_TOKEN_IDENTIFIER,
          ticker: "USDB",
          name: "USDB",
          decimals: 6,
          rawBalance: "10000000",
          formattedBalance: "10",
        },
        {
          identifier: "btkn1other",
          ticker: "TEST",
          name: "Test Token",
          decimals: 8,
          rawBalance: "50000000",
          formattedBalance: "0.5",
        },
      ],
    });
    expect(res.usdb?.formattedBalance).toBe("10");
    expect(res.otherSparkTokens).toHaveLength(1);
    expect(res.otherSparkTokens[0].ticker).toBe("TEST");
    expect(res.hasAnyBalance).toBe(true);
  });

  it("surfaces Liquid L-BTC, USDT on Liquid, and any other restored Liquid assets", () => {
    const res = summarizeMultiRailBalances({
      sparkSats: 0,
      liquidAssets: [
        {
          assetId: ASSET_IDS.LBTC,
          balanceSat: 12_000,
          ticker: "L-BTC",
          name: "Liquid Bitcoin",
        },
        {
          assetId: ASSET_IDS.USDT,
          balanceSat: 15_00000000,
          ticker: "USDT",
          name: "Tether USD",
        },
        {
          assetId: "abcdef1234567890",
          balanceSat: 0,
          balance: 42.5,
          ticker: "EURx",
          name: "Euro Liquid",
        },
      ],
    });
    expect(res.liquidLbtcSats).toBe(12_000);
    expect(res.liquidUsdtUnits).toBe(15_00000000);
    expect(res.liquidUsdtUsd).toBeCloseTo(15, 5);
    expect(res.otherLiquidAssets).toHaveLength(1);
    expect(res.otherLiquidAssets[0]).toMatchObject({
      ticker: "EURx",
      networkLabel: "Euro Liquid on Liquid",
      formattedAmount: "42.5",
    });
    expect(res.hasAnyBalance).toBe(true);
    expect(res.hasMultiAssetBreakdown).toBe(true);
  });

  it("treats unclaimed deposits or recoverable funds as non-empty", () => {
    expect(
      summarizeMultiRailBalances({ sparkSats: 0, unclaimedDepositsCount: 1 })
        .hasAnyBalance,
    ).toBe(true);
    expect(
      summarizeMultiRailBalances({ sparkSats: 0, recoverableFundsSats: 5000 })
        .hasAnyBalance,
    ).toBe(true);
  });

  it("identifies USDB by identifier or ticker", () => {
    expect(
      isUsdbToken({
        identifier: USDB_TOKEN_IDENTIFIER,
        ticker: "USD",
        name: "USD",
        decimals: 6,
        rawBalance: "1000000",
        formattedBalance: "1",
      }),
    ).toBe(true);
    expect(
      isUsdbToken({
        identifier: "btkn1other",
        ticker: "USDB",
        name: "USDB",
        decimals: 6,
        rawBalance: "1000000",
        formattedBalance: "1",
      }),
    ).toBe(true);
  });
});
