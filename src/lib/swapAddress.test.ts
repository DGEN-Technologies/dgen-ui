import { describe, expect, it, vi } from "vitest";
vi.mock("$lib/utils", () => ({ get: vi.fn(), post: vi.fn() }));
import { addressOk, quoteProblem, rateLine, type SwapQuote } from "./swap";
import {
  isLightningAddress,
  isLightningInvoice,
  isLiquidAddress,
} from "./swapAddress";

const ln = {
  code: "btc",
  network: "ln",
  validationRegexp: "^lnbc[a-z0-9]{200,500}$",
};
const liquidBtc = { code: "btc", network: "liquid", validationRegexp: "" };
const liquidUsdt = { code: "usdt", network: "liquid", validationRegexp: "" };
const pls = { code: "pls", network: "pls", validationRegexp: "" };

// 201 character mainnet invoice (shorter than the provider pattern allows).
const shortInvoice =
  "lnbc10u1p3pj2570pp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpuaztrnwngzn3kdzw5hydlzf03qdgm2hdq27cqv3agm2awhz5se903vruatfhq77w3ls4evs3ch9zw97j25emudupq63nyw24cg27h8z";

describe("Lightning swap destination", () => {
  it("accepts a valid invoice shorter than 204 characters", () => {
    expect(shortInvoice.length).toBe(201);
    expect(addressOk(shortInvoice, ln)).toBe(true);
  });
  it("accepts uppercase invoices and the lightning: prefix", () => {
    expect(addressOk(shortInvoice.toUpperCase(), ln)).toBe(true);
    expect(addressOk("lightning:" + shortInvoice, ln)).toBe(true);
  });
  it("accepts a standard longer invoice", () => {
    const long = shortInvoice + "q".repeat(80);
    expect(addressOk(long, ln)).toBe(true);
  });
  it("rejects Lightning Addresses, because the payout needs an invoice", () => {
    expect(isLightningAddress("user@breez.tips")).toBe(true);
    expect(addressOk("user@breez.tips", ln)).toBe(false);
    expect(addressOk("uitestd08dec26b@breez.tips", ln)).toBe(false);
  });
  it("rejects invalid strings and mixed case", () => {
    expect(addressOk("not-a-valid-ln-invoice", ln)).toBe(false);
    expect(addressOk("lnbc1", ln)).toBe(false);
    expect(isLightningInvoice("LNBC10u1" + "q".repeat(120))).toBe(false);
    expect(addressOk("lnbc" + "b".repeat(150), ln)).toBe(false);
  });
});

describe("Liquid swap addresses", () => {
  const valid = [
    "lq1qq0uusq6t3p6hrv0ernfk249hmz30e0nn284yfrjw8men0c9tq0kaddsc028rvnzdv5em4sncxpvymk96hcz4wvevpcajrvguj",
    "ex1q0apadwlagnz98su7uuzhy7j9cfxelv9ldt7w4m",
    "ex1paeckprfq3sm0tt837702mgqd5z978mcuxrftjg0qzqgke58m3x8sm2xwsh",
    "VJLADneRf3qkoRFmaJKgV53rdDaE4ASrQXpTTPsexW92Cn9rAeo8rKg1GBXAhJbBRfvZnmx1bsqzXggh",
    "VTpxheTD72xwoAyQvoMAyKFqhRkB4hkkZRWsFZAuZApQqB5iqBM3zPPyefZuF5gHKPwZErNVPF8n8MPK",
    "GjaQUNDaSs5X7yxBa7XALoQESSGJmWZqYg",
    "H4BPAtFT57ak9weqDWaCWSbHrXW4pHVBh1",
    "QLFdUboUPJnUzvsXKu83hUtrQ1DuxyggRg",
  ];
  it("accepts confidential and unconfidential Liquid mainnet addresses", () => {
    for (const a of valid) {
      expect(isLiquidAddress(a), a).toBe(true);
      expect(addressOk(a, liquidBtc), a).toBe(true);
      expect(addressOk(a, liquidUsdt), a).toBe(true);
    }
  });
  it("rejects garbage even though the provider pattern is empty", () => {
    for (const a of [
      "not-an-address",
      "12345",
      "not-a-valid-liquid-addr",
      "lq1qqshort",
      // Looks like a confidential address but fails the checksum.
      "lq1qq2xvpcvfup5j8zscjq05u2wxxjcyewk7979f3mmz5l7uw5pqmx6xf5xy50hsn6vhkm5euwt72x878eq6zxx2z58hd7zrsg9qn",
      "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
      "GjaQUNDaSs5X7yxBa7XALoQESSGJmWZqYh",
    ]) {
      expect(addressOk(a, liquidBtc), a).toBe(false);
    }
  });
});

describe("PulseChain and EVM swap addresses", () => {
  it("accepts 0x plus 40 hex characters", () => {
    expect(addressOk("0xd1dE450DE86B156719a0fCEe1A0f6A12cFE14C61", pls)).toBe(
      true,
    );
  });
  it("rejects invalid PulseChain addresses", () => {
    for (const a of [
      "not-a-valid-pls-addr",
      "0x1234",
      "d1dE450DE86B156719a0fCEe1A0f6A12cFE14C61",
      "0xd1dE450DE86B156719a0fCEe1A0f6A12cFE14C6Z",
    ]) {
      expect(addressOk(a, pls), a).toBe(false);
    }
  });
  it("keeps accepting unknown coins with no pattern", () => {
    expect(addressOk("whatever123", { validationRegexp: "" })).toBe(true);
  });
});

describe("quoteProblem and rateLine", () => {
  const q = (over: Partial<SwapQuote> = {}): SwapQuote => ({
    partner: "p",
    fixed: false,
    fromAmount: 0.005,
    toAmount: 3.97,
    min: 0.0000175,
    max: 0,
    duration: "5",
    rateId: "",
    needsRefund: false,
    routingType: "public",
    ...over,
  });
  it("names the minimum when the amount is below it", () => {
    const msg = quoteProblem([], 0.00001, { min: 0.0000175, max: 0 }, "btc");
    expect(msg).toMatch(/^Minimum swap amount is 0\.0000/);
  });
  it("says below minimum when no limits are known but quotes exist", () => {
    expect(quoteProblem([q({ min: 0.01 })], 0.001, null, "btc")).toBe(
      "Amount is below the minimum for this pair. Try a larger amount.",
    );
  });
  it("explains when the pair has no rate at all", () => {
    expect(quoteProblem([], 0.02, null, "btc")).toMatch(
      /^No rate available for this pair right now/,
    );
  });
  it("returns nothing when a quote fits", () => {
    expect(quoteProblem([q()], 0.005, { min: 0.0000175, max: 0 }, "btc")).toBe(
      "",
    );
  });
  it("builds a rate line", () => {
    expect(rateLine(q(), "btc", "sol", 0.005)).toBe(
      "Rate: 1 BTC = 794 SOL (fees included)",
    );
    expect(rateLine(null, "btc", "sol", 0.005)).toBe("");
  });
});
