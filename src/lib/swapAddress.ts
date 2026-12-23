/**
 * Swap address checks for coins whose swap provider pattern is missing or
 * wrong. Used as a floor on top of the provider pattern.
 */
import { bech32, bech32m } from "bech32";
import * as blech32Lib from "blech32";
import { sha256 } from "@noble/hashes/sha256";
import { base58check } from "@scure/base";

type Coin = {
  code?: string;
  network?: string;
  validationRegexp?: string;
};

const b58check = base58check(sha256);

/** Networks that use ordinary 0x EVM addresses. */
const EVM_NETWORKS = new Set([
  "pls",
  "eth",
  "arb",
  "base",
  "op",
  "pol",
  "bnb",
  "avaxc",
  "linea",
  "zk",
  "scr",
  "blast",
  "mantle",
  "mnt",
  "celo",
  "ftm",
  "gno",
  "unichain",
  "uni",
  "polzk",
  "hyperevm",
  "bera",
  "mode",
  "manta",
  "taiko",
  "scroll",
]);

const EVM_RE = /^0x[0-9a-fA-F]{40}$/;

/**
 * Mainnet BOLT11 invoice. Invoices are bech32, so all lowercase or all
 * uppercase, never mixed. The shortest real invoices are around 150
 * characters; the provider pattern wrongly required 204 or more.
 */
const BOLT11_RE = /^(lnbc|LNBC)[0-9a-zA-Z]{50,2000}$/;

export function isLightningInvoice(address: string): boolean {
  let a = address.trim();
  if (/^lightning:/i.test(a)) a = a.slice("lightning:".length);
  if (!BOLT11_RE.test(a)) return false;
  const lower = a === a.toLowerCase();
  const upper = a === a.toUpperCase();
  if (!lower && !upper) return false;
  // Bech32 data never uses b, i or o. The "1" separator is allowed.
  return !/[bio]/.test(a.slice(4).toLowerCase());
}

export function isLightningAddress(address: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.trim());
}

function blech32Ok(a: string): boolean {
  const lib: any = blech32Lib as any;
  try {
    lib.Blech32Address.fromString(a, lib.BLECH32);
    return true;
  } catch {}
  try {
    lib.Blech32Address.fromString(a, lib.BLECH32M);
    return true;
  } catch {}
  return false;
}

function segwitOk(a: string): boolean {
  try {
    bech32.decode(a, 1023);
    return true;
  } catch {}
  try {
    bech32m.decode(a, 1023);
    return true;
  } catch {}
  return false;
}

/**
 * Liquid mainnet addresses:
 * - confidential blech32: lq1...
 * - unconfidential bech32: ex1...
 * - confidential base58: VJL... (script) or VT... (pubkey)
 * - unconfidential base58: G... or H... (script), Q... (pubkey)
 */
export function isLiquidAddress(address: string): boolean {
  let a = address.trim();
  if (/^liquidnetwork:/i.test(a))
    a = a.slice("liquidnetwork:".length).split("?")[0];
  if (!a || /\s/.test(a)) return false;
  const lower = a.toLowerCase();
  const singleCase = a === lower || a === a.toUpperCase();

  if (lower.startsWith("lq1")) {
    if (!singleCase) return false;
    return lower.length >= 76 && lower.length <= 120 && blech32Ok(lower);
  }
  if (lower.startsWith("ex1")) {
    if (!singleCase) return false;
    return (lower.length === 42 || lower.length === 62) && segwitOk(lower);
  }
  if (/^[GHQ]/.test(a)) {
    if (a.length !== 34) return false;
    try {
      const d = b58check.decode(a);
      if (d.length !== 21) return false;
      if (a[0] === "Q") return d[0] === 57;
      return d[0] === 39;
    } catch {
      return false;
    }
  }
  if (/^(VJL|VT)/.test(a)) {
    try {
      const d = b58check.decode(a);
      if (d.length !== 55 || d[0] !== 12) return false;
      if (a.startsWith("VJL")) return d[1] === 39;
      return d[1] === 57;
    } catch {
      return false;
    }
  }
  return false;
}

export function isEvmAddress(address: string): boolean {
  return EVM_RE.test(address.trim());
}

export const isLightningCoin = (c?: Coin | null) =>
  !!c && c.network?.toLowerCase() === "ln";

/**
 * Validate a swap address. The provider pattern is applied when present,
 * except for Lightning, where the provider pattern rejects valid shorter
 * invoices. Known networks with no usable pattern get a built in check.
 */
export function swapAddressOk(address: string, c?: Coin | null): boolean {
  const a = (address ?? "").trim();
  if (!a || /\s/.test(a)) return false;

  if (isLightningCoin(c)) return a.length <= 2010 && isLightningInvoice(a);
  if (a.length > 600) return false;

  const network = c?.network?.toLowerCase() || "";
  if (network === "liquid") return isLiquidAddress(a);

  const pattern = c?.validationRegexp || "";
  if (pattern) {
    try {
      return new RegExp(pattern).test(a);
    } catch {
      // fall through to built in checks
    }
  }
  if (EVM_NETWORKS.has(network)) return isEvmAddress(a);
  return true;
}

/** Label for the destination field of a coin. */
export function destinationNoun(c?: Coin | null): string {
  return isLightningCoin(c) ? "Lightning invoice (lnbc...)" : "address";
}
