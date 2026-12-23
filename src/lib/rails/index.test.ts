import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSparkSdk, receivePayment } = vi.hoisted(() => ({
  getSparkSdk: vi.fn(),
  receivePayment: vi.fn(),
}));

vi.mock("./spark", () => ({
  getSparkSdk,
  sparkAdapter: {
    rail: "spark",
    isConnected: () => false,
    connect: vi.fn(),
    disconnect: vi.fn(),
    getBalance: vi.fn(),
    listPayments: vi.fn(),
    onEvent: vi.fn(),
    offEvent: vi.fn(),
  },
  toRailPayment: vi.fn(),
}));

vi.mock("$lib/walletService", () => ({
  prepareReceivePayment: vi.fn(),
  receivePayment: vi.fn(),
  sendPayment: vi.fn(),
}));

const { createReceiveRequest } = await import("./index");

describe("createReceiveRequest", () => {
  beforeEach(() => {
    getSparkSdk.mockReset();
    receivePayment.mockReset();
    getSparkSdk.mockReturnValue({ receivePayment });
    receivePayment.mockResolvedValue({
      paymentRequest: "bc1qtestaddress",
      fee: 0,
    });
  });

  it("asks Spark for a fresh Bitcoin deposit address", async () => {
    const result = await createReceiveRequest("bitcoin");

    expect(receivePayment).toHaveBeenCalledTimes(1);
    expect(receivePayment).toHaveBeenCalledWith({
      paymentMethod: { type: "bitcoinAddress", newAddress: true },
    });
    expect(result).toEqual({
      rail: "spark",
      destination: "bc1qtestaddress",
      feeSat: 0,
    });
  });

  it("uses an empty memo when no Lightning description is given", async () => {
    receivePayment.mockResolvedValue({
      paymentRequest: "lnbc1testinvoice",
      fee: 0,
    });

    await createReceiveRequest("lightning");

    expect(receivePayment).toHaveBeenCalledWith({
      paymentMethod: {
        type: "bolt11Invoice",
        description: { type: "memo", memo: "" },
        amountSats: undefined,
      },
    });
  });

  it("does not rotate Lightning invoices or the Lightning address", async () => {
    receivePayment.mockResolvedValue({
      paymentRequest: "lnbc1testinvoice",
      fee: 0,
    });

    await createReceiveRequest("lightning", {
      amountSat: 1000,
      description: "coffee",
    });

    expect(receivePayment).toHaveBeenCalledWith({
      paymentMethod: {
        type: "bolt11Invoice",
        description: { type: "memo", memo: "coffee" },
        amountSats: 1000,
      },
    });
    const method = receivePayment.mock.calls[0][0].paymentMethod;
    expect(method).not.toHaveProperty("newAddress");
  });
});
