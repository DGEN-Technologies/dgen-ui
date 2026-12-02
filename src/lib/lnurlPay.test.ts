import { describe, it, expect } from "vitest";
import {
  isLnurlDestination,
  sendableRangeSat,
  toSparkPayRequest,
} from "./lnurlPay";

const resolved = {
  callback:
    "https://wallet.dgentech.io/api/lnurl/callback?url=https%3A%2F%2Fbreez.tips%2Fcb",
  minSendable: 1000,
  maxSendable: 4_000_000_000,
  metadataStr: '[["text/plain","Pay uitest"]]',
  commentAllowed: 255,
  domain: "breez.tips",
  allowsNostr: false,
  lnAddress: "uitest29nov26@breez.tips",
};

describe("isLnurlDestination", () => {
  it("recognises Lightning addresses and LNURLs", () => {
    expect(isLnurlDestination("uitest29nov26@breez.tips")).toBe(true);
    expect(isLnurlDestination(" lightning:Name@Example.com ")).toBe(true);
    expect(isLnurlDestination("LNURL1DP68GURN8GHJ7")).toBe(true);
  });

  it("does not treat invoices or addresses as LNURL", () => {
    expect(isLnurlDestination("lnbc10u1pxyz")).toBe(false);
    expect(isLnurlDestination("bc1qxyz")).toBe(false);
    expect(isLnurlDestination("")).toBe(false);
  });
});

describe("toSparkPayRequest", () => {
  it("builds the Spark pay request with the same-origin callback", () => {
    const req = toSparkPayRequest(resolved, " uitest29nov26@breez.tips ");
    expect(req).toEqual({
      callback: resolved.callback,
      minSendable: 1000,
      maxSendable: 4_000_000_000,
      metadataStr: resolved.metadataStr,
      commentAllowed: 255,
      domain: "breez.tips",
      url: "https://breez.tips/.well-known/lnurlp/uitest29nov26",
      address: "uitest29nov26@breez.tips",
      allowsNostr: false,
    });
  });

  it("uses the callback as the url for a bare LNURL", () => {
    const req = toSparkPayRequest(
      { ...resolved, lnAddress: undefined },
      "lnurl1dp68",
    );
    expect(req.url).toBe(resolved.callback);
    expect(req.address).toBeUndefined();
  });

  it("rejects a pay request without a callback", () => {
    expect(() =>
      toSparkPayRequest({ ...resolved, callback: "" }, "a@b.co"),
    ).toThrow(/payment details/);
  });

  it("rejects inverted limits", () => {
    expect(() =>
      toSparkPayRequest(
        { ...resolved, minSendable: 5000, maxSendable: 1000 },
        "a@b.co",
      ),
    ).toThrow(/limits/);
  });
});

describe("sendableRangeSat", () => {
  it("rounds inward so both ends are payable", () => {
    expect(sendableRangeSat({ minSendable: 1500, maxSendable: 9999 })).toEqual({
      minSat: 2,
      maxSat: 9,
    });
  });
});
