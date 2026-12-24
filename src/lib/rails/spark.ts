import * as sparkSdk from "@breeztech/breez-sdk-spark/web";
import init from "@breeztech/breez-sdk-spark/web";
import { sdkLogger } from "$lib/logger";
import type { RailAdapter, RailBalance, RailEvent, RailPayment } from "./types";
import type { RailPaymentStatus, RailPaymentMethod } from "./types";
import { parseSparkTokenBalances, type SparkTokenBalance } from "./sparkTokens";
import { USDB_STABLE_LABEL, USDB_TOKEN_IDENTIFIER } from "./balances";
import {
  extractConversionSummary,
  extractSparkTokenInfo,
} from "./paymentFormat";

let sdk: sparkSdk.BreezSdk | null = null;
let wasmReady = false;
let wasmInitPromise: Promise<void> | null = null;
/**
 * Which user the live `sdk` belongs to.
 *
 * Spark derives its wallet from the seed, so a session left open across an
 * account switch is not merely stale — it is a different person's money. The
 * Liquid side has tracked this since before the migration (walletService's
 * `currentUserId`); Spark did not, and `connect()` returned early whenever an
 * SDK existed, ignoring the mnemonic it was handed.
 */
let currentUserId: string | null = null;
let connectPromise: Promise<void> | null = null;

const STORAGE_DIR = "./spark_data";

async function initWasm(): Promise<void> {
  if (wasmReady) return;
  if (!wasmInitPromise) {
    wasmInitPromise = init()
      .then(() => {
        wasmReady = true;
        sdkLogger.info("[rails/spark] wasm initialised");
      })
      .catch((err) => {
        wasmInitPromise = null;
        throw err;
      });
  }
  return wasmInitPromise;
}

/** Preload and compile the Spark WASM binary in the background (e.g. during PIN entry). */
export function preloadSparkWasm(): Promise<void> {
  return initWasm();
}

/**
 * The domain Lightning addresses are registered on.
 *
 * Single source of truth for both the SDK config and every screen that
 * displays an address. The UI used to carry its own `"breez.fun"` fallback
 * while the SDK fell back to its own default of `breez.tips`, so with
 * VITE_LNURL_DOMAIN unset a user was shown one domain and registered on
 * another — the displayed address simply did not exist.
 *
 * `breez.tips` is Spark's mainnet default, verified against
 * `defaultConfig("mainnet")`. Set VITE_LNURL_DOMAIN=dgentech.io once Breez
 * has allowlisted the domain and dgentech.io forwards the LNURL paths (see
 * doc/lightning-address-domain.md). Existing addresses then move over on the
 * user's next visit (moveToCurrentDomain).
 */
export const LNURL_DOMAIN: string =
  import.meta.env.VITE_LNURL_DOMAIN || "breez.tips";

/**
 * Close the live session and forget whose it was.
 *
 * Shared by disconnect() and by connect()'s identity-change path so the two
 * cannot drift. `sdk` is nulled regardless of whether disconnect() rejects:
 * leaving it set would keep isConnected() reporting true for a torn-down
 * session, and connect()'s guard would then no-op forever.
 */
async function closeSdk(): Promise<void> {
  if (!sdk) {
    currentUserId = null;
    return;
  }
  try {
    await sdk.disconnect();
  } catch (error) {
    sdkLogger.warn("[rails/spark] disconnect failed:", error);
  } finally {
    sdk = null;
    currentUserId = null;
  }
  sdkLogger.info("[rails/spark] disconnected");
}

function buildConfig(): sparkSdk.Config {
  const config = sparkSdk.defaultConfig("mainnet");

  const apiKey =
    import.meta.env.VITE_SPARK_API_KEY || import.meta.env.VITE_BREEZ_API_KEY;
  if (!apiKey) {
    throw new Error("Spark API key not found in environment variables");
  }
  config.apiKey = apiKey;

  // Always set it, even when it equals the SDK's own default, so the value
  // the UI displays and the value the SDK registers on cannot drift apart.
  config.lnurlDomain = LNURL_DOMAIN;

  // Deposits are claimed automatically up to this ceiling. The SDK default
  // is 1 sat/vbyte (~99 sats), below any provider spread, which would leave
  // deposits unclaimed whenever fees rise (spec 7). Use the recommended
  // rate at claim time instead; anything above it goes to manual claim.
  config.maxDepositClaimFee = {
    onchain: { type: "networkRecommended", leewaySatPerVbyte: 2 },
  };

  // Opt-in USD Stable Balance (USDB): omit defaultActiveLabel so new wallets
  // stay in Bitcoin by default and nothing auto-converts unless the user
  // turns USD Stable Balance on in Settings.
  config.stableBalanceConfig = {
    tokens: [
      {
        label: USDB_STABLE_LABEL,
        tokenIdentifier: USDB_TOKEN_IDENTIFIER,
      },
    ],
    maxSlippageBps: 50,
  };

  // Cross-chain USDT and USDC send/receive support.
  config.crossChainConfig = {
    defaultSlippageBps: 50,
  };

  return config;
}

/**
 * The www host, deliberately, not the apex.
 *
 * The SDK's own `getSparkStatus()` requests `https://spark.money/api/v1/status`,
 * which answers 301 to this host. That redirect is served by a plain CDN rule
 * and carries no `access-control-allow-origin`, and a browser applies the CORS
 * check to EVERY hop of a redirect chain — so the request dies on the 301 as an
 * opaque "TypeError: Failed to fetch". Verified on the deployed app: the apex
 * 301 has no ACAO header, the www response has `access-control-allow-origin: *`,
 * and curl succeeds on both because it does not enforce CORS. The banner
 * therefore told every user the network was unreachable while Spark itself was
 * reporting "operational".
 *
 * Requesting www directly skips the redirect entirely. Revisit if the SDK stops
 * hardcoding the apex.
 */
const SPARK_STATUS_URL = "https://www.spark.money/api/v1/status";

/**
 * Spark network health. Breez's production checklist requires surfacing this.
 *
 * Fetched directly rather than through the SDK, for the CORS reason above. A
 * side benefit: this no longer needs the wasm module, so the status banner can
 * resolve immediately on page load instead of waiting on `init()`.
 */
export async function getSparkNetworkStatus(): Promise<sparkSdk.ServiceStatus> {
  try {
    const response = await fetch(SPARK_STATUS_URL);
    if (!response.ok) {
      throw new Error(`status endpoint returned ${response.status}`);
    }
    const body = (await response.json()) as { status?: string };
    return (body.status ?? "unknown") as sparkSdk.ServiceStatus;
  } catch (error) {
    sdkLogger.warn("[rails/spark] status check failed:", error);
    return "unknown";
  }
}

function mapStatus(status: unknown): RailPaymentStatus {
  switch (status) {
    case "completed":
      return "complete";
    case "failed":
      return "failed";
    default:
      // pending and anything unrecognised. Never drop a payment.
      return "pending";
  }
}

function mapMethod(method: unknown): RailPaymentMethod {
  switch (method) {
    case "deposit":
    case "withdraw":
      return "onchain";
    case "spark":
      return "spark";
    case "token":
      return "token";
    default:
      return "lightning";
  }
}

/**
 * Exported for tests. Maps a Spark SDK payment into the shared shape.
 *
 * Spark returns bigint amounts; they convert to number here and nowhere
 * else. Max possible sats (2.1e15) is well inside Number.MAX_SAFE_INTEGER
 * (9.0e15), so this is lossless for any real balance.
 */
export function toRailPayment(payment: unknown): RailPayment {
  const p = payment as Record<string, any>;
  const method = mapMethod(p.method);

  // Spark reuses one `amount` field for every method, but a token payment's
  // amount is in the token's own units, not sats. Keep amountSat at 0 and
  // attach structured tokenInfo + conversionSummary so the UI renders the
  // true token amount (for example USDB) accurately.
  const isToken = method === "token";
  const tokenInfo = isToken ? extractSparkTokenInfo(payment) : undefined;
  const conversionSummary = extractConversionSummary(payment);

  return {
    id: String(p.id ?? ""),
    rail: "spark",
    direction: p.paymentType === "send" ? "send" : "receive",
    status: mapStatus(p.status),
    amountSat: isToken ? 0 : Number(p.amount ?? 0),
    feeSat: isToken ? 0 : Number(p.fees ?? 0),
    timestamp: Number(p.timestamp ?? 0),
    method,
    ...(tokenInfo ? { tokenInfo } : {}),
    ...(conversionSummary ? { conversionSummary } : {}),
    raw: payment,
  };
}

async function readSparkBalance(ensureSynced: boolean): Promise<RailBalance> {
  if (!sdk) return { rail: "spark", balanceSat: 0 };
  const info = await sdk.getInfo(ensureSynced ? { ensureSynced: true } : {});
  // Token balances ride along on the same getInfo() call. A parsing
  // problem must never hide the Bitcoin balance, so fall back to none.
  let tokens: SparkTokenBalance[] = [];
  try {
    tokens = parseSparkTokenBalances(
      (info as { tokenBalances?: unknown }).tokenBalances,
    );
  } catch (error) {
    sdkLogger.warn("[rails/spark] token balance parse failed:", error);
  }
  const recoverableFundsSats = Number(
    (info as { recoverableFundsSats?: number }).recoverableFundsSats ?? 0,
  );
  return {
    rail: "spark",
    balanceSat: Number(info.balanceSats ?? 0),
    tokens,
    recoverableFundsSats:
      Number.isFinite(recoverableFundsSats) && recoverableFundsSats > 0
        ? recoverableFundsSats
        : 0,
  };
}

/** Eagerly fetch Spark balance after ensuring an initial sync has completed. */
export async function getSyncedSparkBalance(): Promise<RailBalance> {
  return readSparkBalance(true);
}

export const sparkAdapter: RailAdapter = {
  rail: "spark",

  async connect(mnemonic: string, userId?: string): Promise<void> {
    const identity = userId ?? null;

    // Already connected as this user: nothing to do.
    if (sdk && currentUserId === identity && !connectPromise) return;

    // Connected as SOMEBODY ELSE. Tear the old session down rather than
    // returning early — the previous guard (`if (connecting || sdk) return`)
    // meant that after an in-app account switch user B kept operating on user
    // A's Spark wallet: A's balance on screen, A's funds on every send.
    if (sdk && currentUserId !== identity) {
      sdkLogger.info("[rails/spark] identity changed, reconnecting");
      await closeSdk();
    }

    // Concurrent callers await the attempt in flight. Returning immediately
    // instead handed the caller a connection that did not exist yet, so its
    // isConnected() check marked a healthy rail "unavailable" and no event
    // listener was ever attached.
    if (connectPromise) return connectPromise;

    connectPromise = (async () => {
      try {
        await initWasm();
        sdk = await sparkSdk.connect({
          config: buildConfig(),
          seed: { type: "mnemonic", mnemonic },
          storageDir: STORAGE_DIR,
        });
        currentUserId = identity;
        sdkLogger.info("[rails/spark] connected");
      } catch (error) {
        sdk = null;
        currentUserId = null;
        sdkLogger.error("[rails/spark] connection failed:", error);
        throw error;
      }
    })();

    try {
      await connectPromise;
    } finally {
      connectPromise = null;
    }
  },

  async disconnect(): Promise<void> {
    await closeSdk();
  },

  isConnected(): boolean {
    return sdk !== null;
  },

  async getBalance(): Promise<RailBalance> {
    return readSparkBalance(false);
  },

  async listPayments(limit = 100): Promise<RailPayment[]> {
    if (!sdk) return [];
    const response = await sdk.listPayments({ limit });
    return (response.payments ?? []).map(toRailPayment);
  },

  async onEvent(handler: (event: RailEvent) => void): Promise<string> {
    if (!sdk) throw new Error("Spark SDK not connected");
    return await sdk.addEventListener({
      onEvent: (event: sparkSdk.SdkEvent) => {
        switch (event.type) {
          case "synced":
            handler({ type: "synced", rail: "spark" });
            break;
          case "paymentSucceeded":
            handler({
              type: "paymentSucceeded",
              rail: "spark",
              payment: toRailPayment(event.payment),
            });
            break;
          case "paymentPending":
            handler({
              type: "paymentPending",
              rail: "spark",
              payment: toRailPayment(event.payment),
            });
            break;
          case "paymentFailed":
            handler({
              type: "paymentFailed",
              rail: "spark",
              payment: toRailPayment(event.payment),
            });
            break;
          case "paymentMetadataUpdated":
            handler({
              type: "paymentUpdated",
              rail: "spark",
              payment: toRailPayment(event.payment),
            });
            break;
          case "stableBalanceConversionFailed":
            sdkLogger.warn(
              `[rails/spark] stable balance conversion failed (${event.conversion}): ${event.error}`,
            );
            handler({
              type: "stableBalanceConversionFailed",
              rail: "spark",
              conversion: event.conversion,
              error: event.error,
              retryInSecs: event.retryInSecs,
            });
            break;
          case "unclaimedDeposits":
            handler({
              type: "depositsNeedClaim",
              rail: "spark",
              count: event.unclaimedDeposits?.length ?? 0,
            });
            break;
          case "recoverableFunds":
          case "claimedDeposits":
          case "newDeposits":
            break;
          default:
            sdkLogger.debug(`[rails/spark] unmapped event: ${event.type}`);
        }
        handler({ type: "balanceChanged", rail: "spark" });
      },
    });
  },

  async offEvent(id: string): Promise<void> {
    if (!sdk || !id) return;
    await sdk.removeEventListener(id);
  },
};

/** Internal accessor for sibling modules in this directory. */
export function getSparkSdk(): sparkSdk.BreezSdk | null {
  return sdk;
}

/**
 * Start a payment provider purchase that lands directly in the Spark balance.
 * Returns the provider checkout URL. `lockedAmountSat` pre-fills and locks the
 * amount on the provider page; `redirectUrl` is where the provider sends the user back.
 */
export async function buyBitcoinWithProvider(
  lockedAmountSat?: number,
  redirectUrl?: string,
): Promise<string> {
  if (!sdk)
    throw new Error("Wallet is still connecting. Try again in a moment.");
  const res = await sdk.buyBitcoin({
    type: "moonpay",
    delivery: {
      type: "bitcoin",
      ...(lockedAmountSat ? { amountSat: lockedAmountSat } : {}),
    },
    ...(redirectUrl ? { redirectUrl } : {}),
  });
  if (!res?.url)
    throw new Error("The payment provider did not return a checkout link");
  return res.url;
}

/**
 * A registered Lightning address, shaped for this app's existing consumers.
 *
 * Spark returns `lnurl` as `{ url, bech32 }`, but `lnAddressStore.setSuccess`
 * and the profile POST both expect a string, so it is flattened here rather
 * than at every call site. `bip353Address` has no Spark equivalent — the old
 * breez.fun flow supplied it — so it is always undefined; the store already
 * coerces that to null, and PaymentDetails reads its own copy off historical
 * payment details, not from here.
 */
export interface SparkLightningAddress {
  username: string;
  lightningAddress: string;
  description: string;
  /** bech32 form, falling back to the raw URL. */
  lnurl: string;
  bip353Address?: undefined;
}

function toAddressResult(info: unknown): SparkLightningAddress {
  const i = info as {
    username?: string;
    lightningAddress?: string;
    description?: string;
    lnurl?: { url?: string; bech32?: string };
  };
  return {
    username: i.username ?? "",
    lightningAddress: i.lightningAddress ?? "",
    description: i.description ?? "",
    lnurl: i.lnurl?.bech32 || i.lnurl?.url || "",
    bip353Address: undefined,
  };
}

export async function checkLightningAddressAvailable(
  username: string,
): Promise<boolean> {
  const sdk = getSparkSdk();
  if (!sdk) throw new Error("Spark rail unavailable");
  return await sdk.checkLightningAddressAvailable({ username });
}

export async function registerLightningAddress(
  username: string,
  description?: string,
): Promise<SparkLightningAddress> {
  const sdk = getSparkSdk();
  if (!sdk) throw new Error("Spark rail unavailable");
  const info = await sdk.registerLightningAddress({ username, description });
  return toAddressResult(info);
}

export async function getLightningAddress(): Promise<SparkLightningAddress | null> {
  const sdk = getSparkSdk();
  if (!sdk) return null;
  const info = await sdk.getLightningAddress();
  if (!info) return null;
  const current = toAddressResult(info);
  return await moveToCurrentDomain(current);
}

/** Usernames already moved (or tried) this session, so it happens once. */
const domainMoveTried = new Set<string>();

/**
 * Move an address registered on an older domain (for example
 * name@breez.tips) to the current LNURL_DOMAIN (for example name@dgentech.io),
 * keeping the same username. If the move fails (name taken, network), the old
 * address is kept and still works, so nobody is left without an address.
 */
export async function moveToCurrentDomain(
  current: SparkLightningAddress,
  register: typeof registerLightningAddress = registerLightningAddress,
): Promise<SparkLightningAddress> {
  const domain = current.lightningAddress.split("@")[1]?.toLowerCase();
  if (!domain || !current.username || domain === LNURL_DOMAIN.toLowerCase())
    return current;
  if (domainMoveTried.has(current.username)) return current;
  domainMoveTried.add(current.username);
  try {
    const moved = await register(
      current.username,
      current.description || undefined,
    );
    if (
      moved.lightningAddress
        .toLowerCase()
        .endsWith(`@${LNURL_DOMAIN.toLowerCase()}`)
    ) {
      sdkLogger.info(
        `[rails/spark] Lightning address moved to ${LNURL_DOMAIN}`,
      );
      return moved;
    }
  } catch (e) {
    sdkLogger.warn(
      `[rails/spark] could not move Lightning address to ${LNURL_DOMAIN}: ${(e as Error)?.message}`,
    );
  }
  return current;
}

/** Tests only. */
export const _resetDomainMove = () => domainMoveTried.clear();

export async function deleteLightningAddress(): Promise<void> {
  const sdk = getSparkSdk();
  if (!sdk) throw new Error("Spark rail unavailable");
  await sdk.deleteLightningAddress();
}

/**
 * A deposit the automatic ceiling would not cover.
 *
 * `requiredFeeSats` comes from the SDK's own claim error and is the exact
 * fee needed. Never invent a ceiling from the deposit amount — that would
 * permit a fee up to 100% of the deposit.
 */
export interface UnclaimedDeposit {
  txid: string;
  vout: number;
  amountSats: number;
  isMature: boolean;
  requiredFeeSats?: number;
}

export async function listUnclaimedDeposits(): Promise<UnclaimedDeposit[]> {
  const sdk = getSparkSdk();
  if (!sdk) return [];
  const response = await sdk.listUnclaimedDeposits({});
  return (response.deposits ?? []).map((d) => {
    const error = d.claimError as
      | { type: string; requiredFeeSats?: number }
      | undefined;
    return {
      txid: d.txid,
      vout: d.vout,
      amountSats: Number(d.amountSats ?? 0),
      isMature: Boolean(d.isMature),
      requiredFeeSats:
        error?.type === "maxDepositClaimFeeExceeded"
          ? Number(error.requiredFeeSats ?? 0)
          : undefined,
    };
  });
}

/**
 * Claim a deposit the automatic ceiling would not cover.
 *
 * `maxFeeSat` must be at least the SDK's quoted fee, or the call returns
 * MaxDepositClaimFeeExceeded and the deposit waits for maturity instead.
 * Pass the deposit's `requiredFeeSats` — nothing larger.
 *
 * Note: the docs describe `fetchClaimDepositQuote`, which does NOT exist in
 * pinned 0.23.0 (the docs track main). The claim error carries the fee
 * instead. Revisit on the next SDK bump.
 */
export async function claimDeposit(
  txid: string,
  vout: number,
  maxFeeSat: number,
): Promise<void> {
  const sdk = getSparkSdk();
  if (!sdk) throw new Error("Spark rail unavailable");
  await sdk.claimDeposit({
    txid,
    vout,
    maxFee: { onchain: { type: "fixed", amount: maxFeeSat } },
  });
}

export interface StableBalanceSettingsState {
  enabled: boolean;
  activeLabel: string | null;
}

/**
 * Read whether opt-in USD Stable Balance (USDB) is currently turned on.
 */
export async function getStableBalanceSettings(): Promise<StableBalanceSettingsState> {
  const live = getSparkSdk();
  if (!live) return { enabled: false, activeLabel: null };
  const settings = await live.getUserSettings();
  const activeLabel = settings.stableBalanceActiveLabel ?? null;
  return {
    enabled: Boolean(activeLabel),
    activeLabel,
  };
}

/**
 * Turn opt-in USD Stable Balance (USDB) on or off via Spark's user settings.
 */
export async function setStableBalanceEnabled(
  enabled: boolean,
): Promise<StableBalanceSettingsState> {
  const live = getSparkSdk();
  if (!live) throw new Error("Spark wallet is still connecting");
  await live.updateUserSettings({
    stableBalanceActiveLabel: enabled
      ? { type: "set", label: USDB_STABLE_LABEL }
      : { type: "unset" },
  });
  return {
    enabled,
    activeLabel: enabled ? USDB_STABLE_LABEL : null,
  };
}

export interface UsdbConversionLimits {
  minFromSats?: number;
  minToUsdbUnits?: bigint;
}

/**
 * Fetch live minimum conversion limits for BTC -> USDB from Spark.
 */
export async function fetchUsdbConversionLimits(): Promise<UsdbConversionLimits> {
  const live = getSparkSdk();
  if (!live) return {};
  try {
    const res = await live.fetchConversionLimits({
      conversionType: { type: "fromBitcoin" },
      tokenIdentifier: USDB_TOKEN_IDENTIFIER,
    });
    return {
      minFromSats:
        res.minFromAmount !== undefined ? Number(res.minFromAmount) : undefined,
      minToUsdbUnits: res.minToAmount,
    };
  } catch (error) {
    sdkLogger.warn("[rails/spark] fetchConversionLimits failed:", error);
    return {};
  }
}

/**
 * Attempt to refund any pending or stuck Spark/cross-chain conversions.
 */
export async function refundPendingConversions(): Promise<{
  refunded: number;
  skipped: number;
  failed: number;
}> {
  const live = getSparkSdk();
  if (!live) throw new Error("Spark wallet is still connecting");
  return await live.refundPendingConversions();
}
