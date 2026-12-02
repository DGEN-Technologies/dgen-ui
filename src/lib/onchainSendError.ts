/**
 * Turns an error from a Spark on-chain send (prepare or send) into plain
 * words. There is no fixed on-chain minimum in this wallet: whatever limit
 * Spark has comes back as an error, and this makes it readable while keeping
 * Spark's own message so the real reason is never hidden.
 */
export function onchainSendErrorMessage(
  raw: unknown,
  amountSat?: number,
): string {
  const message =
    (raw instanceof Error ? raw.message : String(raw ?? "")).trim() ||
    "Payment failed";

  if (/insufficient|not enough|balance/i.test(message)) {
    return `You do not have enough bitcoin to cover this amount plus the network fee. (${message})`;
  }
  if (
    /dust|too small|too low|below|minimum|at least|less than/i.test(message)
  ) {
    const amount =
      amountSat && amountSat > 0
        ? `${amountSat.toLocaleString("en-US")} sats`
        : "This amount";
    return `${amount} is too small to send on-chain right now. Try a larger amount, or pay over Lightning instead. (${message})`;
  }
  return message;
}
