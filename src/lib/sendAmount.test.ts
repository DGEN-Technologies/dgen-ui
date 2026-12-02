import { describe, it, expect } from "vitest";
import { sendAmountProblem, isInsufficientFundsError } from "./sendAmount";

describe("sendAmountProblem", () => {
  it("accepts an amount within balance and limits", () => {
    expect(
      sendAmountProblem({ amountSat: 500, balanceSat: 9986, minSat: 1 }),
    ).toBeNull();
  });

  it("says Not enough funds when the amount is above the balance", () => {
    const msg = sendAmountProblem({ amountSat: 100_000_000, balanceSat: 9986 });
    expect(msg).toMatch(/^Not enough funds\./);
    expect(msg).toContain("9,986 sats");
  });

  it("checks funds before the recipient maximum", () => {
    expect(
      sendAmountProblem({ amountSat: 50_000, balanceSat: 100, maxSat: 1000 }),
    ).toMatch(/^Not enough funds/);
  });

  it("skips the funds check when the balance is unknown", () => {
    expect(sendAmountProblem({ amountSat: 5000, balanceSat: null })).toBeNull();
  });

  it("explains the minimum and maximum", () => {
    expect(sendAmountProblem({ amountSat: 5, minSat: 10 })).toMatch(
      /minimum.*10 sats/,
    );
    expect(sendAmountProblem({ amountSat: 2000, maxSat: 1000 })).toMatch(
      /most.*1,000 sats/,
    );
  });

  it("asks for an amount when it is zero", () => {
    expect(sendAmountProblem({ amountSat: 0 })).toMatch(/Enter an amount/);
  });
});

describe("isInsufficientFundsError", () => {
  it("matches SDK insufficient funds wording", () => {
    expect(isInsufficientFundsError("InsufficientFunds")).toBe(true);
    expect(isInsufficientFundsError("Not enough funds")).toBe(true);
    expect(isInsufficientFundsError("Invalid input")).toBe(false);
  });
});
