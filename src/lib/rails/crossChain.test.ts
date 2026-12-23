import { describe, it, expect } from "vitest";
import type * as sparkSdk from "@breeztech/breez-sdk-spark/web";
import {
  formatCrossChainNetworkLabel,
  formatCrossChainAssetLabel,
  filterStablecoinRoutes,
  decimalToBaseUnits,
  formatBaseUnits,
  looksLikeCrossChainAddress,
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
