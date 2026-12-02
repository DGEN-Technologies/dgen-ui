/**
 * Lightning address and LNURL-pay helpers for the Spark rail.
 *
 * Spark's prepareSendPayment cannot pay a Lightning address or an LNURL:
 * handing it one fails with "Unsupported payment method". Those go through
 * Spark's dedicated prepareLnurlPay / lnurlPay pair instead, which needs the
 * resolved pay request (callback, limits, metadata) rather than the raw text.
 */

/** What /api/lnurl/resolve returns. Amounts are in millisats. */
export interface ResolvedPayRequest {
  callback: string;
  minSendable: number;
  maxSendable: number;
  metadataStr?: string;
  commentAllowed?: number;
  domain?: string;
  allowsNostr?: boolean;
  nostrPubkey?: string;
  lnAddress?: string;
}

/** Spark's LnurlPayRequestDetails. Amounts are in millisats. */
export interface SparkPayRequest {
  callback: string;
  minSendable: number;
  maxSendable: number;
  metadataStr: string;
  commentAllowed: number;
  domain: string;
  url: string;
  address?: string;
  allowsNostr?: boolean;
  nostrPubkey?: string;
}

/** True when the text is a Lightning address or an LNURL rather than an invoice. */
export function isLnurlDestination(input: string): boolean {
  let text = (input ?? "").trim().toLowerCase();
  if (text.startsWith("lightning:")) text = text.slice("lightning:".length);
  if (!text) return false;
  if (text.startsWith("lnurl")) return true;
  return /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(text);
}

/**
 * Convert the resolver's pay request into the shape Spark expects.
 *
 * The callback stays the same-origin proxy URL the resolver returned, so the
 * invoice request passes the site's connect-src policy for any domain.
 */
export function toSparkPayRequest(
  resolved: ResolvedPayRequest,
  _input?: string,
): SparkPayRequest {
  if (!resolved || !resolved.callback) {
    throw new Error("This Lightning address did not return payment details.");
  }
  const min = Number(resolved.minSendable);
  const max = Number(resolved.maxSendable);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    throw new Error("This Lightning address has invalid payment limits.");
  }
  const address = resolved.lnAddress || undefined;
  // `url` is the LNURL endpoint. For an address that is its well-known URL;
  // otherwise the callback is the only URL to hand, and is a valid one.
  let url = resolved.callback;
  const match = address ? /^([^@\s]+)@([^@\s]+)$/.exec(address) : null;
  if (match) {
    url = `https://${match[2].toLowerCase()}/.well-known/lnurlp/${encodeURIComponent(match[1].toLowerCase())}`;
  }
  return {
    callback: resolved.callback,
    minSendable: min,
    maxSendable: max,
    metadataStr: resolved.metadataStr ?? "",
    commentAllowed: Math.max(0, Number(resolved.commentAllowed ?? 0) || 0),
    domain: resolved.domain ?? "",
    url,
    ...(address ? { address } : {}),
    ...(resolved.allowsNostr !== undefined
      ? { allowsNostr: Boolean(resolved.allowsNostr) }
      : {}),
    ...(resolved.nostrPubkey ? { nostrPubkey: resolved.nostrPubkey } : {}),
  };
}

/** The sendable range in whole sats, rounding inward so both ends are payable. */
export function sendableRangeSat(resolved: {
  minSendable: number;
  maxSendable: number;
}): { minSat: number; maxSat: number } {
  return {
    minSat: Math.ceil(Number(resolved.minSendable) / 1000),
    maxSat: Math.floor(Number(resolved.maxSendable) / 1000),
  };
}
