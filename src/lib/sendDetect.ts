import { looksLikeCrossChainAddress } from "$lib/rails/crossChain";

export type SendInputType =
  | "lightning"
  | "bitcoin"
  | "liquid"
  | "crosschain"
  | "lnurl"
  | null;

/**
 * Label shown under the Send page text box while the user types or pastes.
 * Kept in one plain module so it can be unit tested: it used to live inline
 * in the Send page, where a missing import made typing anything other than a
 * Lightning invoice, Bitcoin or Liquid address throw a ReferenceError.
 */
export function detectSendInputType(
  text: string | null | undefined,
): SendInputType {
  if (!text) return null;

  const lower = text.toLowerCase().trim();

  // Lightning invoice
  if (
    lower.startsWith("lnbc") ||
    lower.startsWith("lntb") ||
    lower.startsWith("lightning:")
  ) {
    return "lightning";
  }
  // Bitcoin address
  if (
    lower.startsWith("bitcoin:") ||
    lower.startsWith("bc1") ||
    lower.startsWith("tb1") ||
    lower.startsWith("bcrt1")
  ) {
    return "bitcoin";
  }
  // Liquid address (Bech32: lq1, ex1, ert1 OR Base58 confidential: V, CT, etc.)
  if (
    lower.startsWith("liquidnetwork:") ||
    lower.startsWith("lq1") ||
    lower.startsWith("ex1") ||
    lower.startsWith("ert1") ||
    /^[VCT][A-Za-z0-9]{50,}$/.test(text.trim()) ||
    /^[2][A-Za-z0-9]{33,}$/.test(text.trim())
  ) {
    return "liquid";
  }
  // Cross-chain USDT/USDC address (EVM, Tron, Solana)
  if (looksLikeCrossChainAddress(text)) {
    return "crosschain";
  }
  // Lightning address (email format)
  if (lower.includes("@") && !lower.includes(" ")) {
    return "lnurl";
  }
  return null;
}
