/**
 * Spark token balances (for example USDB) held by a restored wallet.
 *
 * Spark's getInfo() returns the Bitcoin balance in sats plus a separate
 * tokenBalances map. The wallet headline only shows sats, so a phrase
 * restored from another Spark wallet that holds tokens would look empty.
 * These helpers turn that map into a plain list the UI can show. Read only:
 * nothing here converts, sends, or enables stable balance features.
 */

export interface SparkTokenBalance {
  /** Spark token identifier, for example the USDB btkn1... id. */
  identifier: string;
  ticker: string;
  name: string;
  decimals: number;
  /** Raw integer amount in the token's smallest units, as a decimal string. */
  rawBalance: string;
  /** Human readable amount with decimals applied, for example "12.5". */
  formattedBalance: string;
}

type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null;
}

/** Accept bigint, number, or numeric string amounts. Returns null if unusable. */
function toBigInt(value: unknown): bigint | null {
  try {
    if (typeof value === "bigint") return value;
    if (typeof value === "number" && Number.isFinite(value)) {
      return BigInt(Math.trunc(value));
    }
    if (typeof value === "string" && /^-?\d+$/.test(value.trim())) {
      return BigInt(value.trim());
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Format a raw token amount with its decimals, without floating point.
 * Trailing zeros in the fraction are dropped, so 12500000 at 6 decimals
 * reads "12.5".
 */
export function formatTokenAmount(raw: bigint, decimals: number): string {
  const places =
    Number.isInteger(decimals) && decimals > 0 ? Math.min(decimals, 38) : 0;
  const negative = raw < 0n;
  const digits = (negative ? -raw : raw).toString();
  if (places === 0) return (negative ? "-" : "") + digits;
  const padded = digits.padStart(places + 1, "0");
  const whole = padded.slice(0, padded.length - places);
  const fraction = padded.slice(padded.length - places).replace(/0+$/, "");
  return (negative ? "-" : "") + whole + (fraction ? "." + fraction : "");
}

/**
 * Normalise the tokenBalances container. The WASM SDK returns a Map, but a
 * plain object or an array of entries is accepted too so a future binding
 * change cannot silently hide tokens.
 */
function entriesOf(container: unknown): Array<[unknown, unknown]> {
  if (!container) return [];
  if (container instanceof Map) return [...container.entries()];
  if (Array.isArray(container)) {
    return container.map((item, i) =>
      Array.isArray(item) && item.length === 2 ? [item[0], item[1]] : [i, item],
    );
  }
  if (isRecord(container)) return Object.entries(container);
  return [];
}

/**
 * Parse getInfo().tokenBalances into non-zero Spark token balances.
 * Unknown or malformed entries are skipped rather than throwing, so a bad
 * token entry can never break the Bitcoin balance refresh.
 */
export function parseSparkTokenBalances(
  tokenBalances: unknown,
): SparkTokenBalance[] {
  const result: SparkTokenBalance[] = [];
  for (const [key, value] of entriesOf(tokenBalances)) {
    if (!isRecord(value)) continue;
    const meta = isRecord(value.tokenMetadata)
      ? value.tokenMetadata
      : isRecord(value.metadata)
        ? value.metadata
        : {};
    const raw = toBigInt(value.balance);
    if (raw === null || raw === 0n) continue;

    const decimalsValue = Number(meta.decimals ?? value.decimals ?? 0);
    const decimals = Number.isFinite(decimalsValue)
      ? Math.max(0, Math.trunc(decimalsValue))
      : 0;
    const identifier = String(
      meta.identifier ??
        value.identifier ??
        (typeof key === "string" ? key : ""),
    );
    const ticker = String(meta.ticker ?? value.ticker ?? "").trim();
    const name = String(meta.name ?? value.name ?? "").trim();

    result.push({
      identifier,
      ticker: ticker || name || "Token",
      name,
      decimals,
      rawBalance: raw.toString(),
      formattedBalance: formatTokenAmount(raw, decimals),
    });
  }
  return result.sort((a, b) => a.ticker.localeCompare(b.ticker));
}
