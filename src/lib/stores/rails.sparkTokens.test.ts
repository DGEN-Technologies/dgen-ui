import { describe, it, expect, vi, beforeEach } from "vitest";
import { get } from "svelte/store";

const USDB = "btkn1xgrvjwey5ngcagvap2dzzvsy4uk8ua9x69k82dwvt5e7ef9drm9qztux87";

const { sparkGetBalance } = vi.hoisted(() => ({ sparkGetBalance: vi.fn() }));

vi.mock("$lib/rails", async () => {
  const { parseSparkTokenBalances } = await import("$lib/rails/sparkTokens");
  return {
    adapters: {
      spark: {
        rail: "spark",
        isConnected: () => true,
        getBalance: sparkGetBalance,
      },
      liquid: {
        rail: "liquid",
        isConnected: () => true,
        getBalance: async () => ({
          rail: "liquid",
          balanceSat: 0,
          assets: [],
        }),
      },
    },
    parseSparkTokenBalances,
  };
});

const { refreshBalances, sparkTokenBalances, sparkBalance } = await import(
  "./rails"
);

describe("sparkTokenBalances store", () => {
  beforeEach(() => sparkGetBalance.mockReset());

  it("stays empty when Spark reports no token balances", async () => {
    sparkGetBalance.mockResolvedValue({
      rail: "spark",
      balanceSat: 1000,
      tokens: [],
    });
    await refreshBalances();
    expect(get(sparkTokenBalances)).toEqual([]);
    expect(get(sparkBalance)).toBe(1000);
  });

  it("exposes a non-zero USDB balance after a refresh", async () => {
    const { parseSparkTokenBalances } = await import("$lib/rails/sparkTokens");
    const tokens = parseSparkTokenBalances(
      new Map([
        [
          USDB,
          {
            balance: 4_200_000n,
            tokenMetadata: {
              identifier: USDB,
              name: "USDB",
              ticker: "USDB",
              decimals: 6,
            },
          },
        ],
      ]),
    );
    sparkGetBalance.mockResolvedValue({
      rail: "spark",
      balanceSat: 0,
      tokens,
    });
    await refreshBalances();
    expect(get(sparkTokenBalances)).toHaveLength(1);
    expect(get(sparkTokenBalances)[0].formattedBalance).toBe("4.2");
    expect(get(sparkTokenBalances)[0].ticker).toBe("USDB");
  });

  it("clears the tokens once they are gone", async () => {
    sparkGetBalance.mockResolvedValue({ rail: "spark", balanceSat: 5 });
    await refreshBalances();
    expect(get(sparkTokenBalances)).toEqual([]);
  });
});
