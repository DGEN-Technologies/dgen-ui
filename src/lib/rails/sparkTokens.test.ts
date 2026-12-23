import { describe, it, expect } from "vitest";
import { formatTokenAmount, parseSparkTokenBalances } from "./sparkTokens";

const USDB = "btkn1xgrvjwey5ngcagvap2dzzvsy4uk8ua9x69k82dwvt5e7ef9drm9qztux87";
const OTHER = "btkn1otherxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";

const usdb = (balance: unknown) => ({
  balance,
  tokenMetadata: {
    identifier: USDB,
    issuerPublicKey: "02abc",
    name: "USDB",
    ticker: "USDB",
    decimals: 6,
    maxSupply: 0n,
    isFreezable: false,
  },
});

describe("parseSparkTokenBalances", () => {
  it("returns an empty list for missing token balances", () => {
    expect(parseSparkTokenBalances(undefined)).toEqual([]);
    expect(parseSparkTokenBalances(null)).toEqual([]);
  });

  it("returns an empty list for an empty Map", () => {
    expect(parseSparkTokenBalances(new Map())).toEqual([]);
  });

  it("returns an empty list for an empty plain object", () => {
    expect(parseSparkTokenBalances({})).toEqual([]);
  });

  it("ignores zero balances so no notice is shown", () => {
    const map = new Map([[USDB, usdb(0n)]]);
    expect(parseSparkTokenBalances(map)).toEqual([]);
  });

  it("parses a non-zero USDB balance from the SDK Map shape", () => {
    const map = new Map([[USDB, usdb(12_500_000n)]]);
    expect(parseSparkTokenBalances(map)).toEqual([
      {
        identifier: USDB,
        ticker: "USDB",
        name: "USDB",
        decimals: 6,
        rawBalance: "12500000",
        formattedBalance: "12.5",
      },
    ]);
  });

  it("parses a non-zero USDB balance from a plain object shape", () => {
    const result = parseSparkTokenBalances({ [USDB]: usdb(1_000_000n) });
    expect(result).toHaveLength(1);
    expect(result[0].identifier).toBe(USDB);
    expect(result[0].formattedBalance).toBe("1");
  });

  it("parses an array of [identifier, balance] entries", () => {
    const result = parseSparkTokenBalances([[USDB, usdb(250_000n)]]);
    expect(result).toHaveLength(1);
    expect(result[0].formattedBalance).toBe("0.25");
  });

  it("accepts string and number raw balances", () => {
    expect(
      parseSparkTokenBalances(new Map([[USDB, usdb("2000000")]]))[0]
        .formattedBalance,
    ).toBe("2");
    expect(
      parseSparkTokenBalances(new Map([[USDB, usdb(3000000)]]))[0]
        .formattedBalance,
    ).toBe("3");
  });

  it("scales by the token decimals, including zero decimals", () => {
    const zeroDecimals = {
      balance: 42n,
      tokenMetadata: { identifier: OTHER, ticker: "PTS", decimals: 0 },
    };
    const eightDecimals = {
      balance: 123_456_789n,
      tokenMetadata: { identifier: OTHER, ticker: "EIGHT", decimals: 8 },
    };
    expect(parseSparkTokenBalances([zeroDecimals])[0].formattedBalance).toBe(
      "42",
    );
    expect(parseSparkTokenBalances([eightDecimals])[0].formattedBalance).toBe(
      "1.23456789",
    );
  });

  it("lists several tokens sorted by ticker", () => {
    const map = new Map<string, unknown>([
      [USDB, usdb(5_000_000n)],
      [
        OTHER,
        {
          balance: 7n,
          tokenMetadata: { identifier: OTHER, ticker: "ABC", decimals: 0 },
        },
      ],
    ]);
    expect(parseSparkTokenBalances(map).map((t) => t.ticker)).toEqual([
      "ABC",
      "USDB",
    ]);
  });

  it("falls back to the map key when metadata has no identifier", () => {
    const result = parseSparkTokenBalances(
      new Map([[USDB, { balance: 1n, tokenMetadata: { decimals: 0 } }]]),
    );
    expect(result[0].identifier).toBe(USDB);
    expect(result[0].ticker).toBe("Token");
  });

  it("skips malformed entries instead of throwing", () => {
    const map = new Map<string, unknown>([
      ["a", null],
      ["b", "nonsense"],
      ["c", { balance: "not a number" }],
      [USDB, usdb(1n)],
    ]);
    const result = parseSparkTokenBalances(map);
    expect(result).toHaveLength(1);
    expect(result[0].rawBalance).toBe("1");
  });

  it("keeps very large raw balances exact", () => {
    const result = parseSparkTokenBalances(
      new Map([[USDB, usdb(123_456_789_012_345_678_901n)]]),
    );
    expect(result[0].rawBalance).toBe("123456789012345678901");
    expect(result[0].formattedBalance).toBe("123456789012345.678901");
  });
});

describe("formatTokenAmount", () => {
  it("drops trailing zeros", () => {
    expect(formatTokenAmount(12_500_000n, 6)).toBe("12.5");
    expect(formatTokenAmount(12_000_000n, 6)).toBe("12");
  });

  it("pads amounts smaller than one whole token", () => {
    expect(formatTokenAmount(1n, 6)).toBe("0.000001");
    expect(formatTokenAmount(500n, 6)).toBe("0.0005");
  });

  it("handles zero decimals", () => {
    expect(formatTokenAmount(99n, 0)).toBe("99");
  });
});
