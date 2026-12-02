/**
 * Why a send amount cannot go ahead, in words the user can act on.
 *
 * The send screens used to disable "Prepare Payment" without saying why, so
 * an amount above the balance (easy to type by accident in BTC mode, where
 * "1" means a whole bitcoin) looked like a broken button.
 */
export interface SendAmountCheck {
  amountSat: number;
  /** Spendable balance in sats. Unknown balances skip the funds check. */
  balanceSat?: number | null;
  minSat?: number;
  maxSat?: number;
}

const fmt = (n: number) => new Intl.NumberFormat("en-US").format(n);

export function sendAmountProblem({
  amountSat,
  balanceSat,
  minSat = 1,
  maxSat = Infinity,
}: SendAmountCheck): string | null {
  const amount = Math.trunc(Number(amountSat) || 0);
  if (amount <= 0) return "Enter an amount to send.";

  const balance = Number(balanceSat);
  if (balanceSat !== null && balanceSat !== undefined && isFinite(balance)) {
    if (amount > balance) {
      return `Not enough funds. You have ${fmt(Math.max(0, Math.trunc(balance)))} sats, and this payment needs ${fmt(amount)} sats plus a small network fee.`;
    }
  }

  if (amount < minSat) {
    return `The minimum for this payment is ${fmt(minSat)} sats.`;
  }
  if (amount > maxSat) {
    return `The most this recipient accepts is ${fmt(maxSat)} sats.`;
  }
  return null;
}

/** True when a prepare or send error means the wallet ran out of money. */
export function isInsufficientFundsError(message: string): boolean {
  return /insufficient|not enough (funds|balance)|exceeds (the )?balance/i.test(
    message || "",
  );
}
