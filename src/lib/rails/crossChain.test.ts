import { describe, it, expect } from "vitest";
import type * as sparkSdk from "@breeztech/breez-sdk-spark/web";
import {
  formatCrossChainNetworkLabel,
  formatCrossChainAssetLabel,
  filterStablecoinRoutes,
  decimalToBaseUnits,
  formatBaseUnits,
  looksLikeCrossChainAddress,
  parseQuoteExpiryMs,
  isQuoteExpired,
  formatQuoteExpiry,
  formatQuoteCountdown,
  minimumReceivedBaseUnits,
  shouldShowUsdbReceiveDisclosure,
  USDB_RISK_DISCLOSURE,
  validateCrossChainAmount,
} from "./crossChain";

function makeRoute(
  asset: string,
  chain: string,
  limits?: sparkSdk.CrossChainRouteLimits,
): sparkSdk.CrossChainRoutePair {
  return {
    provider: "orchestra",
    chain,
    asset,
    decimals: 6,
    exactOutEligible: true,
    acceptedAssets: [{ asset: { type: "bitcoin" }, limits }],
    deliveryMethods: ["spark"],
  };
}

describe("crossChain network labels", () => {
  it("formats every supported network distinctly from Liquid USDT and USDB", () => {
    expect(formatCrossChainAssetLabel("USDT", "tron")).toBe(
      "USDT on Tron (TRC20)",
    );
    expect(formatCrossChainAssetLabel("USDC", "solana")).toBe("USDC on Solana");
    expect(formatCrossChainAssetLabel("USDC", "base")).toBe("USDC on Base");
    expect(formatCrossChainAssetLabel("USDC", "arbitrum")).toBe(
      "USDC on Arbitrum",
    );
    expect(formatCrossChainAssetLabel("USDT", "ethereum")).toBe(
      "USDT on Ethereum (ERC20)",
    );
    expect(formatCrossChainNetworkLabel("polygon")).toBe("Polygon");
  });
});

describe("filterStablecoinRoutes", () => {
  it("keeps only USDT/USDC routes and orders major networks first", () => {
    const routes = [
      makeRoute("DAI", "ethereum"),
      makeRoute("USDC", "ethereum"),
      makeRoute("USDT", "tron"),
      makeRoute("USDC", "solana"),
      makeRoute("USDC", "base"),
      makeRoute("USDT", "tron"), // duplicate
    ];
    const filtered = filterStablecoinRoutes(routes);
    expect(
      filtered.map((r) => formatCrossChainAssetLabel(r.asset, r.chain)),
    ).toEqual([
      "USDT on Tron (TRC20)",
      "USDC on Solana",
      "USDC on Base",
      "USDC on Ethereum (ERC20)",
    ]);
  });
});

describe("decimalToBaseUnits and formatBaseUnits", () => {
  it("converts cleanly without floating point drift", () => {
    expect(decimalToBaseUnits("25.5", 6)).toBe(25_500_000n);
    expect(decimalToBaseUnits("0.01", 6)).toBe(10_000n);
    expect(formatBaseUnits(25_500_000n, 6)).toBe("25.5");
  });

  it("rejects invalid or zero amounts", () => {
    expect(() => decimalToBaseUnits("0", 6)).toThrow();
    expect(() => decimalToBaseUnits("-5", 6)).toThrow();
    expect(() => decimalToBaseUnits("1.1234567", 6)).toThrow();
  });
});

describe("looksLikeCrossChainAddress", () => {
  it("detects EVM, Tron, and Solana addresses", () => {
    expect(
      looksLikeCrossChainAddress("0x742d35Cc6634C0532925a3b844Bc454e4438f44e"),
    ).toBe("evm");
    expect(
      looksLikeCrossChainAddress("T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb"),
    ).toBe("tron");
    expect(
      looksLikeCrossChainAddress(
        "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
      ),
    ).toBe("solana");
  });

  it("does not misclassify Bitcoin, Liquid, or Lightning destinations", () => {
    expect(
      looksLikeCrossChainAddress("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"),
    ).toBeNull();
    expect(looksLikeCrossChainAddress("alice@breez.tips")).toBeNull();
    expect(
      looksLikeCrossChainAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"),
    ).toBeNull();
  });
});

describe("validateCrossChainAmount", () => {
  it("enforces route USD limits upfront", () => {
    const route = makeRoute("USDT", "tron", {
      minUsdCents: 1000,
      maxUsdCents: 500000,
    });
    expect(validateCrossChainAmount("5", route).ok).toBe(false);
    expect(validateCrossChainAmount("25", route).ok).toBe(true);
    expect(validateCrossChainAmount("9999", route).ok).toBe(false);
  });
});

describe("cross-chain quote expiry and minimum received", () => {
  it("parses ISO, epoch seconds, and epoch milliseconds expiries", () => {
    expect(parseQuoteExpiryMs("2026-12-23T05:00:00Z")).toBe(
      Date.parse("2026-12-23T05:00:00Z"),
    );
    expect(parseQuoteExpiryMs(1_798_000_000)).toBe(1_798_000_000_000);
    expect(parseQuoteExpiryMs("1798000000")).toBe(1_798_000_000_000);
    expect(parseQuoteExpiryMs(1_798_000_000_000)).toBe(1_798_000_000_000);
    expect(parseQuoteExpiryMs("")).toBeNull();
    expect(parseQuoteExpiryMs(undefined)).toBeNull();
    expect(parseQuoteExpiryMs("not a date")).toBeNull();
  });

  it("marks a quote expired once now reaches the expiry", () => {
    const expiry = 1_000_000;
    expect(isQuoteExpired(expiry, expiry - 1)).toBe(false);
    expect(isQuoteExpired(expiry, expiry)).toBe(true);
    expect(isQuoteExpired(expiry, expiry + 5000)).toBe(true);
    expect(isQuoteExpired(null, expiry + 5000)).toBe(false);
  });

  it("formats the expiry label and countdown", () => {
    expect(formatQuoteExpiry(null)).toBe("Quote expires: unknown");
    expect(formatQuoteExpiry(1_798_000_000_000)).toMatch(/^Quote expires: /);
    const now = 1_000_000;
    expect(formatQuoteCountdown(now + 65_000, now)).toBe("Expires in 1:05");
    expect(formatQuoteCountdown(now + 9_000, now)).toBe("Expires in 0:09");
    expect(formatQuoteCountdown(now, now)).toBe("Expired");
    expect(formatQuoteCountdown(now - 1, now)).toBe("Expired");
  });

  it("computes the minimum recipient receives from estimated output and slippage", () => {
    expect(minimumReceivedBaseUnits(100_000_000n, 50)).toBe(99_500_000n);
    expect(minimumReceivedBaseUnits(1_234_567n, 50)).toBe(1_228_394n);
    expect(minimumReceivedBaseUnits(100_000_000n, 0)).toBe(100_000_000n);
    expect(minimumReceivedBaseUnits(0n, 50)).toBe(0n);
  });
});

describe("USDB receive disclosure", () => {
  it("shows the disclosure while opt-in USD Stable Balance is off or unknown", () => {
    expect(shouldShowUsdbReceiveDisclosure(false)).toBe(true);
    expect(shouldShowUsdbReceiveDisclosure(null)).toBe(true);
    expect(shouldShowUsdbReceiveDisclosure(undefined)).toBe(true);
    expect(shouldShowUsdbReceiveDisclosure(true)).toBe(false);
  });

  it("uses the approved USDB risk wording", () => {
    expect(USDB_RISK_DISCLOSURE).toBe(
      "USDB is a US dollar stablecoin issued by a third party on Spark. It is not cash or a bank deposit, it is not CDIC or FDIC insured, and it can lose value.",
    );
  });
});
