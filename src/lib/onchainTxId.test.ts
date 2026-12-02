import { describe, expect, it } from "vitest";
import {
  mempoolTxUrl,
  shortOnchainTxId,
  sparkOnchainTxId,
} from "./onchainTxId";

const TXID = "ac3ed2f753d523f2298a2ef7fbf33aa99992c4fe353529c6f8337f2c30094e25";

describe("sparkOnchainTxId", () => {
  it("reads the txid from a Spark withdraw (on-chain send)", () => {
    expect(
      sparkOnchainTxId({
        id: "01a23618-013f-7a01-9d9b-ab57ed0bb744",
        method: "withdraw",
        details: {
          type: "withdraw",
          txId: TXID,
          vout: 0,
          destinationAddress: "bc1qexample",
        },
      }),
    ).toBe(TXID);
  });

  it("reads the txid from a Spark deposit (on-chain receive)", () => {
    expect(
      sparkOnchainTxId({
        method: "deposit",
        details: { type: "deposit", txId: TXID, vout: 1 },
      }),
    ).toBe(TXID);
  });

  it("reads details off the raw SDK payment, or off the copied details", () => {
    const raw = {
      method: "withdraw",
      details: { type: "withdraw", txId: TXID, vout: 0 },
    };
    expect(sparkOnchainTxId({ raw, method: "onchain" })).toBe(TXID);
    expect(
      sparkOnchainTxId({
        method: "onchain",
        details: raw.details,
        raw,
      }),
    ).toBe(TXID);
  });

  it("returns nothing when the txid is missing or not a real txid", () => {
    expect(sparkOnchainTxId({ details: { type: "withdraw" } })).toBeUndefined();
    expect(
      sparkOnchainTxId({ details: { type: "deposit", txId: "too-short" } }),
    ).toBeUndefined();
    expect(
      sparkOnchainTxId({ details: { type: "lightning" } }),
    ).toBeUndefined();
    expect(sparkOnchainTxId(undefined)).toBeUndefined();
  });
});

describe("shortOnchainTxId and mempoolTxUrl", () => {
  it("shortens a full txid and builds the mempool.space link", () => {
    expect(shortOnchainTxId(TXID)).toBe("ac3ed2f7…30094e25");
    expect(mempoolTxUrl(TXID)).toBe(`https://mempool.space/tx/${TXID}`);
  });
});
