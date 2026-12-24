import { decimalToBaseUnits } from "$lib/rails/crossChain";

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Parse a BIP-21 or user-entered Liquid amount into positive integer base units
 * using BigInt decimal arithmetic (no IEEE-754 floating-point drift).
 */
export function parseLiquidBaseUnits(
  raw: string | number | bigint | null | undefined,
  decimals: number = 8,
): number {
  if (raw === null || raw === undefined) {
    throw new Error("Amount is required");
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) {
      throw new Error("Enter a valid positive amount");
    }
    // Format fixed-decimal string without scientific notation
    const str = raw.toFixed(Math.min(Math.max(decimals, 0), 18));
    const units = decimalToBaseUnits(str, decimals);
    if (units <= 0n || units > MAX_SAFE_BIGINT) {
      throw new Error("Amount is out of range");
    }
    return Number(units);
  }
  if (typeof raw === "bigint") {
    if (raw <= 0n || raw > MAX_SAFE_BIGINT) {
      throw new Error("Amount is out of range");
    }
    return Number(raw);
  }
  const trimmed = String(raw).trim();
  const units = decimalToBaseUnits(trimmed, decimals);
  if (units <= 0n || units > MAX_SAFE_BIGINT) {
    throw new Error("Amount is out of range");
  }
  return Number(units);
}

/**
 * Strictly parse an integer base-unit string (e.g. URL route param) without
 * accepting NaN, Infinity, <= 0, or trailing garbage.
 */
export function parsePositiveIntBaseUnits(
  raw: string | number | null | undefined,
): number {
  const s = String(raw ?? "").trim();
  if (!/^\d+$/.test(s)) {
    throw new Error("Invalid payment amount");
  }
  const units = BigInt(s);
  if (units <= 0n || units > MAX_SAFE_BIGINT) {
    throw new Error("Payment amount out of range");
  }
  return Number(units);
}

/**
 * Format integer base units as a fixed-decimal string using BigInt division
 * instead of floating-point division.
 */
export function formatBaseUnitsDecimal(
  raw: string | number | bigint,
  decimals: number = 8,
  displayDecimals: number = 2,
): string {
  const units =
    typeof raw === "bigint" ? raw : BigInt(parsePositiveIntBaseUnits(raw));
  const scale = 10n ** BigInt(decimals);
  const whole = units / scale;
  const rem = units % scale;
  const fracFull = rem.toString().padStart(decimals, "0");
  const frac = fracFull.slice(0, displayDecimals).padEnd(displayDecimals, "0");
  return displayDecimals > 0 ? `${whole}.${frac}` : whole.toString();
}
