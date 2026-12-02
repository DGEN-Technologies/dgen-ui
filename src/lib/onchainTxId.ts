const TXID_RE = /^[0-9a-fA-F]{64}$/;

/**
 * The Bitcoin txid on a Spark on-chain send (withdraw) or receive (deposit).
 *
 * In the Spark SDK (0.29.0) this lives on Payment.details:
 *   { type: "withdraw"; txId; vout; destinationAddress }
 *   { type: "deposit";  txId; vout }
 * There is no top-level txId on the Payment itself. Accepts either the raw
 * SDK payment or the legacy-shaped one the details page already uses
 * (details copied up from raw.details). Returns undefined when the txid is
 * missing or not a 64-character hex string, so the page can stay quiet until
 * Spark reports it.
 */
export function sparkOnchainTxId(payment: unknown): string | undefined {
  const p = (payment ?? {}) as Record<string, any>;
  const details = p.details ?? p.raw?.details;
  if (details?.type !== "withdraw" && details?.type !== "deposit") {
    return undefined;
  }
  const txId = details.txId ?? details.tx_id ?? details.txid;
  if (typeof txId === "string" && TXID_RE.test(txId)) return txId;
  return undefined;
}

/** Short, copyable form of a 64-character txid: first 8 and last 8. */
export function shortOnchainTxId(txid: string): string {
  if (txid.length <= 16) return txid;
  return `${txid.slice(0, 8)}…${txid.slice(-8)}`;
}

export function mempoolTxUrl(txid: string): string {
  return `https://mempool.space/tx/${txid}`;
}
