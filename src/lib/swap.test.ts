import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$lib/utils", () => ({ get: vi.fn(), post: vi.fn() }));

import * as utils from "$lib/utils";
import {
  addressOk,
  bestOutQuote,
  quoteWithLimits,
  createSwap,
  getCardAddress,
  getHistory,
  isOpenSwapStatus,
  pollDelayMs,
  refreshOpenHistory,
  shouldListSwap,
  preciseBtcToSats,
  formatSwapLimit,
  saveHistory,
  normalizeCurrency,
  normalizeNetworkName,
  searchCurrencies,
  setCardAddress,
  sortCurrencies,
  STOP_POLLING,
  supportsPrivate,
  updateHistoryStatus,
  usable,
  type SwapCurrency,
  type SwapQuote,
} from "./swap";

const coin = (
  code: string,
  network: string,
  extra: Partial<SwapCurrency> = {},
): SwapCurrency => ({
  code,
  network,
  name: code,
  networkName: network,
  hasExtraId: false,
  extraIdName: "",
  validationRegexp: "",
  deposit: true,
  withdrawal: true,
  popular: false,
  routingTypes: ["public"],
  ...extra,
});

const q = (over: Partial<SwapQuote>): SwapQuote => ({
  partner: "p",
  fixed: false,
  fromAmount: 0.001,
  toAmount: 10,
  min: 0.0001,
  max: 1,
  duration: "5",
  rateId: "",
  needsRefund: false,
  routingType: "public",
  ...over,
});

beforeEach(() => {
  localStorage.clear();
  vi.mocked(utils.get).mockReset();
  vi.mocked(utils.post).mockReset();
});

describe("preciseBtcToSats", () => {
  it("converts exact decimal strings without float error", () => {
    expect(preciseBtcToSats("0.00100000")).toBe(100000);
    expect(preciseBtcToSats("0.29")).toBe(29000000);
    expect(preciseBtcToSats("1")).toBe(100000000);
  });
  it("rounds sub-sat amounts up so a swap is never underpaid", () => {
    expect(preciseBtcToSats("0.000000011")).toBe(2);
  });
  it("falls back for plain numbers", () => {
    expect(preciseBtcToSats(0.0005)).toBe(50000);
  });
});

describe("addressOk", () => {
  const sol = { validationRegexp: "^[1-9A-HJ-NP-Za-km-z]{32,44}$" };
  it("uses the coin's pattern", () => {
    expect(addressOk("7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV", sol)).toBe(
      true,
    );
    expect(addressOk("0x0000000000000000000000000000000000000000", sol)).toBe(
      false,
    );
  });
  it("blocks empty and spaced input even without a pattern", () => {
    expect(addressOk("", {})).toBe(false);
    expect(addressOk("a b", {})).toBe(false);
  });
});

describe("quotes", () => {
  it("usable keeps only amounts inside min and max (0 means no max)", () => {
    const list = [
      q({ min: 0.01 }),
      q({ max: 0, partner: "x" }),
      q({ max: 0.0005 }),
    ];
    expect(usable(list, 0.001).map((x) => x.partner)).toEqual(["x"]);
  });

  it("prefers Lightning without a refund requirement, else on-chain", async () => {
    vi.mocked(utils.get).mockImplementation(async (url: string) => {
      if (url.includes("fromNetwork=ln"))
        return [
          q({ partner: "needs", needsRefund: true }),
          q({ partner: "ln-ok" }),
        ];
      return [q({ partner: "chain" })];
    });
    const res = await bestOutQuote({ code: "usdc", network: "sol" }, 0.001);
    expect(res.via).toBe("ln");
    expect(res.quotes.map((x) => x.partner)).toEqual(["ln-ok"]);
  });

  it("falls back to on-chain when Lightning has nothing usable", async () => {
    vi.mocked(utils.get).mockImplementation(async (url: string) => {
      if (url.includes("fromNetwork=ln"))
        return [q({ partner: "small", max: 0.0001 })];
      return [q({ partner: "chain" })];
    });
    const res = await bestOutQuote(
      { code: "usdc", network: "sol" },
      0.001,
      "private",
    );
    expect(res.via).toBe("btc");
    expect(
      vi
        .mocked(utils.get)
        .mock.calls.every(([u]) => String(u).includes("routingType=private")),
    ).toBe(true);
  });
  it("bestOutQuote probes partner minimum when small amount returns no quotes", async () => {
    vi.mocked(utils.get).mockImplementation(async (url: string) => {
      if (url.includes("amount=0.00005")) return [];
      return [q({ min: 0.0005, max: 1.5 })];
    });
    const res = await bestOutQuote(
      { code: "usdt", network: "trx" },
      0.00005,
      "private",
    );
    expect(res.quotes).toEqual([]);
    expect(res.limits).toEqual({ min: 0.0005, max: 1.5 });
  });

  it("quoteWithLimits probes partner minimum when coin-to-BTC small amount returns empty", async () => {
    vi.mocked(utils.get).mockImplementation(async (url: string) => {
      if (url.includes("amount=1&")) return [];
      return [q({ min: 25, max: 50000 })];
    });
    const res = await quoteWithLimits(
      { code: "usdc", network: "sol" },
      { code: "btc", network: "btc" },
      1,
      "public",
    );
    expect(res.quotes).toEqual([]);
    expect(res.limits).toEqual({ min: 25, max: 50000 });
  });
});

describe("createSwap", () => {
  it("adds the browser's own details the provider asks for", async () => {
    vi.mocked(utils.post).mockResolvedValue({ id: "abc" });
    await createSwap({
      partner: "p",
      fromCurrency: "btc",
      fromNetwork: "ln",
      toCurrency: "usdc",
      toNetwork: "sol",
      amount: 0.001,
      fixed: false,
      rateId: "",
      address: "x",
    });
    const body = vi.mocked(utils.post).mock.calls[0][1] as any;
    expect(body.userTimezone).toBeTruthy();
    expect(typeof body.userAgent).toBe("string");
  });
  it("shows the server's message on failure", async () => {
    vi.mocked(utils.post).mockRejectedValue(
      new Error(
        '{"message":"Swaps are busy right now. Try again in a minute."}',
      ),
    );
    await expect(
      createSwap({
        partner: "p",
        fromCurrency: "btc",
        fromNetwork: "ln",
        toCurrency: "usdc",
        toNetwork: "sol",
        amount: 1,
        fixed: false,
        rateId: "",
        address: "x",
      }),
    ).rejects.toThrow("busy");
  });
});

describe("coin list", () => {
  it("puts USDC on Solana (DGEN Card) first and searches name and network", () => {
    const list = sortCurrencies([
      coin("zzz", "zzz"),
      coin("usdc", "eth"),
      coin("usdc", "sol"),
    ]);
    expect(list[0].network).toBe("sol");
    expect(searchCurrencies(list, "sol").map((c) => c.network)).toEqual([
      "sol",
    ]);
  });
  it("knows which coins have a private route", () => {
    expect(
      supportsPrivate(
        coin("btc", "ln", { routingTypes: ["public", "private"] }),
      ),
    ).toBe(true);
    expect(supportsPrivate(coin("x", "y"))).toBe(false);
  });
});

describe("saved on this device", () => {
  it("remembers and forgets the DGEN Card address per user", () => {
    setCardAddress("alice", " addr1 ");
    expect(getCardAddress("alice")).toBe("addr1");
    expect(getCardAddress("bob")).toBe("");
    setCardAddress("alice", null);
    expect(getCardAddress("alice")).toBe("");
  });
  it("keeps swap history newest first and updates status", () => {
    const item = {
      id: "1",
      mode: "card" as const,
      from: "BTC",
      to: "USDC",
      fromAmount: 1,
      toAmount: 2,
      destination: "d",
      status: "waiting",
      createdAt: "",
    };
    saveHistory("alice", item);
    saveHistory("alice", { ...item, id: "2" });
    updateHistoryStatus("alice", "1", "finished");
    const h = getHistory("alice");
    expect(h.map((x) => x.id)).toEqual(["2", "1"]);
    expect(h[1].status).toBe("finished");
  });
  it("stops polling on the documented end states", () => {
    expect(
      ["finished", "refunded", "expired", "failed"].every((s) =>
        STOP_POLLING.has(s),
      ),
    ).toBe(true);
    expect(STOP_POLLING.has("waiting")).toBe(false);
  });
});

describe("formatSwapLimit", () => {
  it("rounds a BTC minimum up to 6 decimals and shows sats", () => {
    expect(formatSwapLimit(0.00004528399534221762, "btc")).toBe(
      "0.000046 BTC (about 4,600 sats)",
    );
    expect(formatSwapLimit(0.000046, "BTC")).toBe(
      "0.000046 BTC (about 4,600 sats)",
    );
    expect(formatSwapLimit(0.00004528399534221762, "lbtc")).toBe(
      "0.000046 LBTC (about 4,600 sats)",
    );
  });

  it("rounds a stablecoin minimum up to 2 decimals", () => {
    expect(formatSwapLimit(2.1006491005720767, "usdc")).toBe("2.11 USDC");
    expect(formatSwapLimit(2.1, "usdt")).toBe("2.10 USDT");
    expect(formatSwapLimit(5, "dai")).toBe("5.00 DAI");
  });

  it("rounds other coins up by size and strips trailing zeros", () => {
    expect(formatSwapLimit(12.341, "eth")).toBe("12.35 ETH");
    expect(formatSwapLimit(0.12341, "sol")).toBe("0.1235 SOL");
    expect(formatSwapLimit(0.0012341, "xrp")).toBe("0.001235 XRP");
    expect(formatSwapLimit(15, "eth")).toBe("15 ETH");
  });

  it("rounds a maximum down so the shown number is never above the limit", () => {
    expect(formatSwapLimit(1.2345678, "btc", "down")).toBe(
      "1.234567 BTC (about 123,456,700 sats)",
    );
    expect(formatSwapLimit(2.109, "usdc", "down")).toBe("2.10 USDC");
  });
});

describe("swap status refresh and recent list", () => {
  const item = (id: string, status: string) => ({
    id,
    mode: "out" as const,
    from: "BTC",
    to: "USDC",
    fromAmount: 1,
    toAmount: 2,
    destination: "d",
    status,
    createdAt: "",
  });

  it("polls every 3.5 seconds for the first 2 minutes, then every 9 seconds", () => {
    expect(pollDelayMs(0)).toBe(3_500);
    expect(pollDelayMs(119_999)).toBe(3_500);
    expect(pollDelayMs(120_000)).toBe(9_000);
    expect(pollDelayMs(600_000)).toBe(9_000);
  });

  it("lists in-wallet swaps only after payment, and deposit swaps right away", () => {
    expect(shouldListSwap("out", false)).toBe(false);
    expect(shouldListSwap("out", true)).toBe(true);
    expect(shouldListSwap("in", false)).toBe(true);
    expect(shouldListSwap("any", false)).toBe(true);
  });

  it("knows which saved swaps can still change", () => {
    expect(isOpenSwapStatus("waiting")).toBe(true);
    expect(isOpenSwapStatus("sending")).toBe(true);
    expect(isOpenSwapStatus("finished")).toBe(false);
    expect(isOpenSwapStatus("expired")).toBe(false);
  });

  it("refreshes and stores the status of unfinished saved swaps only", async () => {
    saveHistory("carol", item("done", "finished"));
    saveHistory("carol", item("open", "waiting"));
    vi.mocked(utils.get).mockImplementation(async (url: string) => {
      expect(url).toContain("/swap/exchange/open");
      return { id: "open", status: "finished" };
    });
    const list = await refreshOpenHistory("carol");
    expect(vi.mocked(utils.get)).toHaveBeenCalledTimes(1);
    expect(list.find((x) => x.id === "open")?.status).toBe("finished");
    expect(getHistory("carol").find((x) => x.id === "open")?.status).toBe(
      "finished",
    );
  });

  it("keeps the last known status when a refresh fails", async () => {
    saveHistory("dave", item("open", "confirming"));
    vi.mocked(utils.get).mockRejectedValue(new Error("offline"));
    const list = await refreshOpenHistory("dave");
    expect(list[0].status).toBe("confirming");
  });
});

describe("normalizeNetworkName", () => {
  it("formats Tron20 as Tron (TRC20) and keeps other network names", () => {
    expect(normalizeNetworkName("trx", "Tron20")).toBe("Tron (TRC20)");
    expect(normalizeNetworkName("trx", "tron20")).toBe("Tron (TRC20)");
    expect(normalizeNetworkName("sol", "Solana")).toBe("Solana");
  });

  it("makes normalized Tron (TRC20) searchable by both trc20 and tron", () => {
    const list = [
      coin("usdt", "trx", { name: "Tether", networkName: "Tron20" }),
    ].map(normalizeCurrency);
    expect(list[0].networkName).toBe("Tron (TRC20)");
    expect(searchCurrencies(list, "trc20")).toHaveLength(1);
    expect(searchCurrencies(list, "tron")).toHaveLength(1);
  });
});
