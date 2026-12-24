/**
 * DGEN Swap: client side.
 *
 * Every call goes to dgen-server's /swap/* routes through the wallet's own
 * backend proxy. The swap provider's API key never reaches the browser.
 *
 * Three ways to use it:
 * - "out":  pay from the DGEN balance (Lightning first, on-chain fallback) and
 *           deliver another coin to any address. A Private Send is this mode
 *           with someone else's address. Send to DGEN Card is this mode with
 *           USDC on Solana to the user's saved card address.
 * - "in":   send any coin from another wallet, receive BTC in the DGEN wallet.
 * - "any":  any coin to any coin, both sides outside the wallet.
 */
import { get as httpGet, post as httpPost } from "$lib/utils";
import { swapAddressOk } from "$lib/swapAddress";

export {
  destinationNoun,
  isLightningAddress,
  isLightningCoin,
  isLightningInvoice,
  isLiquidAddress,
} from "$lib/swapAddress";

export type SwapMode = "out" | "in" | "any";

export interface SwapCurrency {
  code: string;
  network: string;
  name: string;
  networkName: string;
  hasExtraId: boolean;
  extraIdName: string;
  validationRegexp: string;
  deposit: boolean;
  withdrawal: boolean;
  popular: boolean;
  routingTypes: string[];
}

export type Routing = "public" | "private";

export interface SwapQuote {
  partner: string;
  fixed: boolean;
  fromAmount: number;
  toAmount: number;
  min: number;
  max: number;
  duration: string;
  rateId: string;
  needsRefund: boolean;
  routingType: Routing;
}

interface SwapSide {
  code: string;
  network: string;
  amount: number;
  /** Exact decimal string. Always pay this, not the rounded number. */
  preciseAmount: string;
  address: string;
  extraId: string;
  transactionHash: string;
}

export interface SwapExchange {
  id: string;
  status: string;
  final: boolean;
  fixed: boolean;
  routingType: Routing;
  rate: number;
  from: SwapSide;
  to: SwapSide;
  createdAt: string;
  expiresAt: string;
  warnings: { from: string; to: string };
  explorer: { fromTx: string; toTx: string };
}

export const BTC_ONCHAIN = { code: "btc", network: "btc" } as const;
export const BTC_LIGHTNING = { code: "btc", network: "ln" } as const;
export const DGEN_CARD_ASSET = { code: "usdc", network: "sol" } as const;

/** Coins shown first in the picker. */
export const POPULAR = [
  "usdc:sol",
  "usdt:trx",
  "usdt:eth",
  "usdc:eth",
  "eth:eth",
  "sol:sol",
  "usdt:sol",
  "xmr:xmr",
  "usdc:base",
  "ltc:ltc",
  "bnb:bnb",
  "doge:doge",
];

export const STATUS_TEXT: Record<string, string> = {
  waiting: "Waiting for your payment",
  confirming: "Payment received, confirming",
  exchanging: "Swapping",
  sending: "Sending to the destination",
  finished: "Done",
  failed: "Failed",
  refunded: "Refunded",
  verifying: "Being checked by the exchange partner",
  expired: "Expired, no payment arrived in time",
};

/**
 * Polling stops on these. finished and refunded never change; expired and
 * failed can still turn into refunded for 12 hours, which the history list
 * picks up when the swap is opened again.
 */
export const STOP_POLLING = new Set([
  "finished",
  "refunded",
  "expired",
  "failed",
]);

/** Provider refreshes statuses about once a minute. */
export const POLL_MS = 30_000;

/** Status screen refresh: every 3.5 seconds for the first 2 minutes while
 * the swap is active, then every 9 seconds. */
export const POLL_FAST_MS = 3_500;
export const POLL_SLOW_MS = 9_000;
export const POLL_FAST_WINDOW_MS = 120_000;

export const pollDelayMs = (elapsedMs: number) =>
  elapsedMs < POLL_FAST_WINDOW_MS ? POLL_FAST_MS : POLL_SLOW_MS;

/** A swap that can still change status. */
export const isOpenSwapStatus = (status: string) => !STOP_POLLING.has(status);

/** Sats from an exact decimal BTC string, without float rounding. */
export function preciseBtcToSats(amount: string | number): number {
  const s = String(amount).trim();
  if (!/^[0-9]+(\.[0-9]+)?$/.test(s)) return btcToSats(Number(s) || 0);
  const [whole, frac = ""] = s.split(".");
  const f = (frac + "00000000").slice(0, 8);
  const rest = frac.slice(8);
  let sats = Number(whole) * 1e8 + Number(f);
  // Never round down: paying a sat short can leave a swap unpaid.
  if (/[1-9]/.test(rest)) sats += 1;
  return sats;
}

const STABLECOINS = new Set([
  "usdc",
  "usdt",
  "dai",
  "usde",
  "fdusd",
  "pyusd",
  "eurc",
  "busd",
  "tusd",
  "usdp",
]);

const isBtcCode = (code: string) => {
  const c = code.toLowerCase().replace(/[^a-z]/g, "");
  return c === "btc" || c === "lbtc";
};

/**
 * Round a limit to the given decimals, up or down. Works on the decimal text
 * so float noise (for example 2.1 * 100 = 209.99999) never moves the result
 * by a whole step.
 */
function roundToDecimals(
  value: number,
  decimals: number,
  direction: "up" | "down",
): string {
  const text = value.toFixed(12);
  const [whole, frac = ""] = text.split(".");
  const kept = frac.slice(0, decimals);
  const rest = frac.slice(decimals);
  const hasRest = /[1-9]/.test(rest);
  let units = BigInt(whole + kept || "0");
  if (direction === "up" && hasRest) units += 1n;
  if (direction === "down" && units === 0n && hasRest) {
    // Smaller than the smallest step: keep the real value readable.
    return trimZeros(text);
  }
  const digits = units.toString().padStart(decimals + 1, "0");
  const intPart = digits.slice(0, digits.length - decimals) || "0";
  const fracPart = decimals ? digits.slice(digits.length - decimals) : "";
  return trimZeros(fracPart ? intPart + "." + fracPart : intPart);
}

const trimZeros = (s: string) =>
  s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;

const decimalsForOther = (value: number) =>
  value >= 10 ? 2 : value >= 0.01 ? 4 : 6;

/**
 * Clean, beginner-friendly swap limit text. Minimums round up, so typing the
 * shown number is always at or above the partner minimum. Maximums round down
 * so the shown number is never above the partner maximum. BTC also shows the
 * amount in sats, for example "0.000046 BTC (about 4,600 sats)".
 */
export function formatSwapLimit(
  value: number,
  code: string,
  direction: "up" | "down" = "up",
): string {
  const label = code.toUpperCase();
  if (!Number.isFinite(value) || value <= 0) return "0 " + label;
  if (isBtcCode(code)) {
    const btcText = roundToDecimals(value, 6, direction);
    const sats = preciseBtcToSats(btcText);
    return (
      btcText +
      " " +
      label +
      " (about " +
      sats.toLocaleString("en-US") +
      " sats)"
    );
  }
  if (STABLECOINS.has(code.toLowerCase())) {
    const text = roundToDecimals(value, 2, direction);
    const [w, f = ""] = text.split(".");
    return w + "." + (f + "00").slice(0, 2) + " " + label;
  }
  return (
    roundToDecimals(value, decimalsForOther(value), direction) + " " + label
  );
}

export const supportsPrivate = (c?: { routingTypes?: string[] } | null) =>
  !!c?.routingTypes?.includes("private");

export const label = (c: {
  code: string;
  network: string;
  networkName?: string;
}) =>
  `${c.code.toUpperCase()}${c.networkName ? ` (${c.networkName})` : ` (${c.network})`}`;

export const keyOf = (c: { code: string; network: string }) =>
  `${c.code}:${c.network}`;

/** Round a BTC amount to whole sats. */
export const btcToSats = (btc: number) => Math.round(btc * 1e8);
export const satsToBtc = (sats: number) => Number((sats / 1e8).toFixed(8));

/** Same check the server does, so mistakes show before a round trip. */
export function addressOk(
  address: string,
  c?: Pick<SwapCurrency, "validationRegexp" | "code" | "network">,
) {
  return swapAddressOk(address, c);
}

export function normalizeNetworkName(
  network: string,
  networkName: string,
): string {
  const raw = (networkName || "").trim();
  if (
    /^tron20$/i.test(raw) ||
    (network?.toLowerCase() === "trx" && /^tron20$/i.test(raw))
  ) {
    return "Tron (TRC20)";
  }
  return raw;
}

export function normalizeCurrency(c: SwapCurrency): SwapCurrency {
  const networkName = normalizeNetworkName(c.network, c.networkName);
  return networkName === c.networkName ? c : { ...c, networkName };
}

export function sortCurrencies(list: SwapCurrency[]): SwapCurrency[] {
  const rank = (c: SwapCurrency) => {
    const i = POPULAR.indexOf(keyOf(c));
    if (i >= 0) return i;
    return c.popular ? 100 : 1000;
  };
  return [...list].sort(
    (a, b) => rank(a) - rank(b) || a.code.localeCompare(b.code),
  );
}

export function searchCurrencies(list: SwapCurrency[], q: string, limit = 60) {
  const s = q.trim().toLowerCase();
  if (!s) return list.slice(0, limit);
  return list
    .filter(
      (c) =>
        c.code.includes(s) ||
        c.name.toLowerCase().includes(s) ||
        c.networkName.toLowerCase().includes(s),
    )
    .slice(0, limit);
}

const CURRENCY_CACHE_KEY = "dgen_swap_currencies_v1";
const CURRENCY_CACHE_TTL_MS = 10 * 60 * 1000;

function readSessionCurrencies(): SwapCurrency[] | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(CURRENCY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.at !== "number" ||
      Date.now() - parsed.at > CURRENCY_CACHE_TTL_MS ||
      !Array.isArray(parsed.list)
    ) {
      return null;
    }
    return parsed.list;
  } catch {
    return null;
  }
}

function writeSessionCurrencies(list: SwapCurrency[]): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(
      CURRENCY_CACHE_KEY,
      JSON.stringify({ at: Date.now(), list }),
    );
  } catch {
    // Ignore storage quota errors.
  }
}

let currencyPromise: Promise<SwapCurrency[]> | null = null;
export function loadCurrencies(): Promise<SwapCurrency[]> {
  if (!currencyPromise) {
    const cached = readSessionCurrencies();
    if (cached && cached.length > 0) {
      currencyPromise = Promise.resolve(cached);
      return currencyPromise;
    }
    currencyPromise = httpGet("/swap/currencies")
      .then((list) => {
        if (!Array.isArray(list)) throw new Error(readError(list));
        const sorted = sortCurrencies(list.map(normalizeCurrency));
        writeSessionCurrencies(sorted);
        return sorted;
      })
      .catch((e) => {
        currencyPromise = null;
        throw e;
      });
  }
  return currencyPromise;
}

export function readError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed?.message === "string") return parsed.message;
  } catch {}
  return raw && raw.length < 200 ? raw : "Something went wrong. Try again.";
}

export async function quote(
  from: { code: string; network: string },
  to: { code: string; network: string },
  amount: number,
  routingType: Routing = "public",
): Promise<SwapQuote[]> {
  const params = new URLSearchParams({
    fromCurrency: from.code,
    fromNetwork: from.network,
    toCurrency: to.code,
    toNetwork: to.network,
    amount: String(amount),
    routingType,
  });
  const startedAt =
    typeof performance !== "undefined" ? performance.now() : Date.now();
  try {
    const res = await httpGet(`/swap/quote?${params}`);
    const elapsed =
      (typeof performance !== "undefined" ? performance.now() : Date.now()) -
      startedAt;
    if (elapsed > 2500) {
      void import("$lib/perf/rum")
        .then((m) => m.reportRumMetric("swap_quote_slow", elapsed, "/swap"))
        .catch(() => {});
    }
    if (!Array.isArray(res)) throw new Error(readError(res));
    return res;
  } catch (e) {
    throw new Error(readError(e));
  }
}

/** Quotes the amount fits, best first. */
export const usable = (quotes: SwapQuote[], amount: number) =>
  quotes.filter((q) => amount >= q.min && (q.max === 0 || amount <= q.max));

/**
 * Message to show when no quote fits the amount. Returns "" when a quote
 * fits. Below the minimum it names the minimum when the pair limits are
 * known, otherwise it says the amount is below the minimum.
 */
export function quoteProblem(
  quotes: SwapQuote[],
  amount: number,
  limits: { min: number; max: number } | null,
  code: string,
): string {
  if (usable(quotes, amount).length) return "";
  if (limits && limits.min > 0 && amount < limits.min) {
    return `Minimum swap amount is ${formatSwapLimit(limits.min, code, "up")}`;
  }
  if (limits && limits.max > 0 && amount > limits.max) {
    return `Maximum swap amount is ${formatSwapLimit(limits.max, code, "down")}`;
  }
  if (limits && limits.min > 0) {
    const minText = formatSwapLimit(limits.min, code, "up");
    return limits.max
      ? `Amount must be between ${minText} and ${formatSwapLimit(limits.max, code, "down")}`
      : `Amount must be at least ${minText}`;
  }
  if (quotes.length === 0 && !limits) {
    return "No rate available for this pair right now. Try another coin or network, or try again later.";
  }
  return "Amount is below the minimum for this pair. Try a larger amount.";
}

/**
 * Rate line for the chosen quote, for example "1 BTC = 794.31 SOL".
 * The quote already includes the exchange partner fees.
 */
export function rateLine(
  q: Pick<SwapQuote, "fromAmount" | "toAmount"> | null,
  fromCode: string,
  toCode: string,
  amount: number,
): string {
  if (!q || !(q.toAmount > 0)) return "";
  const from = q.fromAmount > 0 ? q.fromAmount : amount;
  if (!(from > 0)) return "";
  const r = q.toAmount / from;
  const digits = r >= 1000 ? 2 : r >= 1 ? 4 : 8;
  const text = Number(r.toFixed(digits)).toLocaleString("en-US", {
    maximumFractionDigits: digits,
  });
  return `Rate: 1 ${fromCode.toUpperCase()} = ${text} ${toCode.toUpperCase()} (fees included)`;
}

/**
 * Pick the deposit route for paying out of the DGEN balance: Lightning when a
 * partner can take it without a refund address (an invoice cannot be refunded
 * to), otherwise on-chain Bitcoin.
 */
const limitsOf = (
  qs: SwapQuote[],
  current: { min: number; max: number } | null = null,
) => {
  let limits = current;
  for (const q of qs) {
    limits = {
      min: limits ? Math.min(limits.min, q.min) : q.min,
      max: limits ? Math.max(limits.max, q.max) : q.max,
    };
  }
  return limits;
};

/**
 * When a small amount returns no quotes because zero-output quotes below a
 * partner minimum are omitted, probe once with a larger reference amount to
 * read the real pair minimum/maximum.
 */
async function probePairLimits(
  from: { code: string; network: string },
  to: { code: string; network: string },
  amount: number,
  routingType: Routing,
): Promise<{ min: number; max: number } | null> {
  const probeAmount =
    from.code === "btc"
      ? Math.max(amount * 20, 0.01)
      : Math.max(amount * 100, 100);
  if (!(probeAmount > amount)) return null;
  try {
    const probed = await quote(from, to, probeAmount, routingType);
    return limitsOf(probed);
  } catch {
    return null;
  }
}

export async function quoteWithLimits(
  from: { code: string; network: string },
  to: { code: string; network: string },
  amount: number,
  routingType: Routing = "public",
): Promise<{
  quotes: SwapQuote[];
  limits: { min: number; max: number } | null;
}> {
  const all = await quote(from, to, amount, routingType);
  let limits = limitsOf(all);
  if (!limits) {
    limits = await probePairLimits(from, to, amount, routingType);
  }
  return { quotes: all, limits };
}

export async function bestOutQuote(
  to: { code: string; network: string },
  amountBtc: number,
  routingType: Routing = "public",
): Promise<{
  via: "ln" | "btc";
  quotes: SwapQuote[];
  limits: { min: number; max: number } | null;
}> {
  let limits: { min: number; max: number } | null = null;
  try {
    const ln = (await quote(BTC_LIGHTNING, to, amountBtc, routingType)).filter(
      (q) => !q.needsRefund,
    );
    limits = limitsOf(ln, limits);
    const ok = usable(ln, amountBtc);
    if (ok.length) return { via: "ln", quotes: ok, limits };
  } catch {
    // Lightning route unavailable for this coin; try on-chain.
  }
  const onchain = await quote(BTC_ONCHAIN, to, amountBtc, routingType);
  limits = limitsOf(onchain, limits);
  if (!limits) {
    limits = await probePairLimits(BTC_ONCHAIN, to, amountBtc, routingType);
  }
  return { via: "btc", quotes: usable(onchain, amountBtc), limits };
}

export async function createSwap(body: {
  partner: string;
  fromCurrency: string;
  fromNetwork: string;
  toCurrency: string;
  toNetwork: string;
  amount: number;
  fixed: boolean;
  rateId: string;
  address: string;
  extraId?: string;
  refund?: string;
  refundExtraId?: string;
  routingType?: Routing;
}): Promise<SwapExchange> {
  try {
    // The provider asks for the person's own browser details with each swap.
    const res = await httpPost("/swap/exchange", {
      ...body,
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
      userTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      userAcceptLanguage:
        typeof navigator !== "undefined"
          ? (navigator.languages || [navigator.language]).join(",")
          : "",
    });
    if (!res?.id) throw new Error(readError(res));
    return res;
  } catch (e) {
    throw new Error(readError(e));
  }
}

export async function swapStatus(id: string): Promise<SwapExchange> {
  try {
    const res = await httpGet(`/swap/exchange/${encodeURIComponent(id)}`);
    if (!res?.id) throw new Error(readError(res));
    return res;
  } catch (e) {
    throw new Error(readError(e));
  }
}

/**
 * Lightning and in-wallet swaps (Send BTC out, Private Send, card) are paid
 * from this wallet, so they are only listed once payment was sent. External
 * deposit swaps are listed once the deposit screen is shown.
 */
export const shouldListSwap = (mode: string, paid: boolean) =>
  mode !== "out" || paid;

/* ---------- Saved on this device only ---------- */

const safeGet = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const safeSet = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {}
};

const cardKey = (user: string) => `dgen.card.usdcSol.${user}`;

export const getCardAddress = (user: string) => safeGet(cardKey(user)) || "";
export const setCardAddress = (user: string, address: string | null) =>
  safeSet(cardKey(user), address ? address.trim() : null);

export interface SwapHistoryItem {
  id: string;
  mode: SwapMode | "card" | "private";
  from: string;
  to: string;
  fromAmount: number;
  toAmount: number;
  destination: string;
  status: string;
  createdAt: string;
}

const historyKey = (user: string) => `dgen.swaps.${user}`;

export function getHistory(user: string): SwapHistoryItem[] {
  try {
    const list = JSON.parse(safeGet(historyKey(user)) || "[]");
    return Array.isArray(list) ? list.slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function saveHistory(user: string, item: SwapHistoryItem) {
  const list = getHistory(user).filter((x) => x.id !== item.id);
  list.unshift(item);
  safeSet(historyKey(user), JSON.stringify(list.slice(0, 50)));
}

export function updateHistoryStatus(user: string, id: string, status: string) {
  const list = getHistory(user);
  const hit = list.find((x) => x.id === id);
  if (!hit || hit.status === status) return;
  hit.status = status;
  safeSet(historyKey(user), JSON.stringify(list));
}

/**
 * Refresh saved swaps that are not finished yet, and store the new statuses,
 * so "Recent swaps on this device" shows Done once a swap completes.
 */
export async function refreshOpenHistory(
  user: string,
): Promise<SwapHistoryItem[]> {
  const open = getHistory(user).filter((x) => isOpenSwapStatus(x.status));
  await Promise.all(
    open.map(async (item) => {
      try {
        const next = await swapStatus(item.id);
        if (next && next.status)
          updateHistoryStatus(user, item.id, next.status);
      } catch {
        // Keep the last known status.
      }
    }),
  );
  return getHistory(user);
}
