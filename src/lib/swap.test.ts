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
  preciseBtcToSats,
  saveHistory,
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
