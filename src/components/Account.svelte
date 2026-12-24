<script>
  import { scale, fade, fly } from "svelte/transition";
  import { btc, f, sat, sats } from "$lib/utils";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import BalancePlaceholder from "./BalancePlaceholder.svelte";
  import DepositClaims from "$comp/DepositClaims.svelte";
  import SparkTokenBalances from "$comp/SparkTokenBalances.svelte";
  import {
    sparkAvailable,
    sparkTokenBalances,
    sparkRecoverableFundsSats,
    unclaimedDepositCount,
    stableBalanceConversionError,
    sparkBalanceSynced,
    showingCachedBalance,
  } from "$lib/stores/rails";
  import { summarizeMultiRailBalances } from "$lib/rails/balances";
  import {
    walletBalance,
    walletInfo,
    transactions,
    assetBalances,
    walletStore,
  } from "$lib/stores/wallet";
  import { ASSET_IDS, formatAssetAmount, getAssetTicker } from "$lib/assets";
  import { unitPreference } from "$lib/store";
  import { env } from "$env/dynamic/public";

  let {
    user,
    rate,
    usdRate = undefined,
    account,
    last = false,
    showBuyBitcoin = $bindable(false),
    children,
  } = $props();
  // Show placeholder until we have something real to show.
  //
  // didCompleteInitialSync is set ONLY by the Liquid SDK (its synced event, or
  // getWalletInfo returning a balance). The headline, though, is the SPARK
  // balance. Gating on Liquid alone meant that during a Liquid outage — the
  // case this whole migration exists to survive — a funded Spark wallet showed
  // a loading placeholder forever, over a balance refreshBalances() had
  // already fetched. Same Liquid-gates-Spark mistake fixed in the layout and
  // PaymentsList; this was the third instance.
  let isWalletLoading = $derived(
    !$walletStore?.didCompleteInitialSync &&
      !$sparkAvailable &&
      !$showingCachedBalance,
  );
  let currency = $derived(user?.currency || "USD");
  let unit = $state(currency); // Default to fiat currency display
  let isHovered = $state(false);
  let mounted = $state(false);

  // Get all asset balances
  let balances = $derived($assetBalances || []);
  // Helper to get balance for a given assetId
  function getBalance(assetId) {
    return balances.find((b) => b.assetId === assetId)?.balanceSat || 0;
  }
  let lbtcBalance = $derived(getBalance(ASSET_IDS.LBTC));
  let usdtBalance = $derived(getBalance(ASSET_IDS.USDT));

  // The headline is the Spark balance alone (spec 5). Lightning and on-chain
  // Bitcoin both spend from it, and that is the common path. A blended figure
  // would show money that cannot be spent on the rail being used — a user
  // reads the total, pays a Lightning invoice, and is refused for insufficient
  // funds. Liquid is a labelled section beneath instead.
  //
  // This previously summed the Liquid assets and omitted Spark entirely, so
  // every Lightning and on-chain receive left the headline unchanged.
  let headlineSats = $derived($walletBalance);
  let multiRail = $derived(
    summarizeMultiRailBalances({
      sparkSats: headlineSats,
      sparkTokens: $sparkTokenBalances ?? [],
      liquidAssets: balances,
      btcFiatRate: rate,
      fiatCurrency: currency,
      btcUsdRate: usdRate,
      unclaimedDepositsCount: $unclaimedDepositCount,
      recoverableFundsSats: $sparkRecoverableFundsSats,
    }),
  );
  let usdbBalance = $derived(multiRail.usdb);
  let otherLiquidAssets = $derived(multiRail.otherLiquidAssets);

  // Liquid total, shown inside the Liquid section only — never blended into
  // the headline. USDT is converted through the fiat rate; with no rate it is
  // left out rather than counted as zero, which would quietly understate it.
  let liquidTotalSats = $derived.by(() => {
    let total = lbtcBalance;
    if (usdtBalance > 0 && rate > 0) {
      // USDT carries 8 decimals, so dividing by `sats` yields USD.
      total += Math.floor((usdtBalance / sats / rate) * sats);
    }
    return total;
  });

  onMount(async () => {
    mounted = true;

    // Force fresh balance when page opens
    try {
      await walletStore.refresh();
    } catch (e) {
      console.error(e);
    }
  });

  // A rail that failed to connect reports balanceSat 0, which is
  // indistinguishable from genuinely having no money. Showing a dash instead
  // of "0" is the difference between "we cannot reach the network" and "your
  // funds are gone" — the second is what a user assumes when a wallet that
  // held money shows zero.
  // Keyed on Spark alone now that Spark is the headline: with Spark down and
  // Liquid up we still cannot say what the headline figure is, and rendering
  // "0" there would read as "your funds are gone". The Liquid section below
  // stands on its own and is hidden when it has nothing to show.
  let balanceUnavailable = $derived(
    account?.browserManaged && !$sparkAvailable,
  );

  // A wallet with nothing in it yet: Receive and Buy are the next step, so
  // they stand out. Only when the balance is known (not a failed rail).
  let walletEmpty = $derived(
    account?.browserManaged &&
      !balanceUnavailable &&
      $walletInfo !== null &&
      !multiRail.hasAnyBalance,
  );

  function formatSats(amount) {
    if (unit === "btc") return btc(amount);
    if (unit === "sats") return sat(amount);
    // Convert sats to BTC then multiply by rate for fiat
    return f((amount / sats) * rate, currency);
  }

  let displayBalance = $derived.by(() => {
    if (balanceUnavailable) return "—";
    if (
      unit === currency &&
      usdbBalance &&
      usdbBalance.amountUsd > 0 &&
      multiRail.usdbIncludedInTotal
    ) {
      return f(multiRail.combinedSparkFiat, currency);
    }
    return formatSats(headlineSats);
  });

  let assetIcon = $derived(() => {
    switch (account?.asset) {
      case "bitcoin":
        return "cryptocurrency:btc";
      case "lightning":
        return "tabler:bolt";
      case "liquid":
        return "cryptocurrency:lbtc";
      // case "ecash": // Ecash disabled
      //   return "ph:coins-bold";
      default:
        return "ph:wallet-bold";
    }
  });

  let assetColors = $derived(() => {
    switch (account?.asset) {
      case "bitcoin":
        return {
          gradient: "from-orange-400 to-yellow-500",
          glow: "shadow-orange-500/50",
          border: "border-orange-500/20 hover:border-orange-500/60",
          text: "text-orange-400",
        };
      case "lightning":
        return {
          gradient: "from-dgen-aqua to-dgen-cyan",
          glow: "shadow-dgen-aqua/50",
          border: "border-dgen-aqua/20 hover:border-dgen-aqua/60",
          text: "text-dgen-aqua",
        };
      case "liquid":
        return {
          gradient: "from-blue-400 to-cyan-500",
          glow: "shadow-blue-500/50",
          border: "border-blue-500/20 hover:border-blue-500/60",
          text: "text-blue-400",
        };
      default:
        return {
          gradient: "from-slate-600 to-slate-700",
          glow: "shadow-slate-500/50",
          border: "border-slate-500/20 hover:border-slate-500/60",
          text: "text-slate-400",
        };
    }
  });
</script>

{#if mounted}
  <div
    class="dg-balance-card premium-card group border-2 {assetColors()
      .border} relative !overflow-clip transition-all duration-500"
    onmouseenter={() => (isHovered = true)}
    onmouseleave={() => (isHovered = false)}
    in:fly={{ y: 20, duration: 500, delay: 100 }}
  >
    <!-- Animated gradient background -->
    <div
      class="absolute inset-0 bg-gradient-to-br {assetColors()
        .gradient} opacity-5 group-hover:opacity-10 transition-opacity duration-500"
    ></div>

    <!-- Floating particles on hover -->
    {#if isHovered}
      {#each Array(5) as _, i}
        <div
          class="absolute w-1 h-1 bg-white rounded-full opacity-50 animate-float"
          style="left: {20 + i * 15}%; top: {Math.random() *
            100}%; animation-delay: {i * 0.2}s; animation-duration: {2 +
            Math.random()}s"
          in:fade={{ duration: 300 }}
        ></div>
      {/each}
    {/if}

    <div class="relative z-10">
      <!-- Centered Balance Display -->
      <div class="dg-balance-block text-center mb-8 mt-4" data-install-protect>
        <div class="text-3xl sm:text-4xl lg:text-5xl font-bold mb-2">
          {#if isWalletLoading}
            <!-- Show shimmer placeholder while wallet is loading (misty-breez pattern) -->
            <BalancePlaceholder />
          {:else if isHovered}
            <span class="hover-balance-glow" in:fade={{ duration: 300 }}>
              {displayBalance}
            </span>
          {:else}
            <span class="gradient-text">
              {displayBalance}
            </span>
          {/if}
        </div>

        {#if !isWalletLoading && $showingCachedBalance && !$sparkBalanceSynced}
          <div
            class="text-xs text-white/50 mb-2"
            data-testid="balance-updating"
          >
            Updating...
          </div>
        {/if}

        {#if !isWalletLoading && !balanceUnavailable && usdbBalance && usdbBalance.amountUsd > 0}
          <div
            class="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs sm:text-sm text-white/75 mb-2"
            data-testid="spark-usd-breakdown"
          >
            <span>BTC: {formatSats(headlineSats)}</span>
            <span class="opacity-40">•</span>
            <span class="text-emerald-300 font-semibold">
              USD balance (USDB): ${usdbBalance.amountUsd.toFixed(2)} USD
            </span>
          </div>
        {/if}

        {#if $stableBalanceConversionError}
          <div
            class="mt-2 rounded-xl border border-amber-400/40 bg-amber-500/10 p-2.5 text-left text-xs text-amber-200 flex items-center justify-between gap-2"
            role="status"
          >
            <span>{$stableBalanceConversionError}</span>
            <button
              type="button"
              class="btn btn-xs btn-ghost text-amber-200 underline flex-shrink-0"
              onclick={() => goto("/settings/profile")}
            >
              Settings
            </button>
          </div>
        {/if}

        {#if multiRail.recoverableFundsSats > 0}
          <div
            class="mt-2 rounded-xl border border-info/40 bg-info/10 p-2.5 text-left text-xs text-white/85"
            role="status"
            data-testid="recoverable-funds-notice"
          >
            Recoverable Bitcoin detected: {sat(multiRail.recoverableFundsSats)}.
          </div>
        {/if}

        <!-- Bitcoin deposits awaiting manual claim (fees above the auto ceiling) -->
        <div class="mt-4 text-left"><DepositClaims /></div>

        <!-- Spark tokens (for example USDB) held by a restored phrase.
             Hidden unless the Spark rail reports a non-zero token balance. -->
        <SparkTokenBalances />

        <!-- Beautiful Toggle for Fiat/BTC/Sats (3 options) -->
        <div class="dg-unit-row flex items-center justify-center mt-4">
          <div
            class="relative bg-black/30 backdrop-blur-xl rounded-full p-1.5 border border-white/10"
          >
            <div
              class="absolute top-1.5 bottom-1.5 bg-gradient-to-r {unit ===
              currency
                ? 'from-green-400 to-emerald-500'
                : unit === 'btc'
                  ? 'from-orange-400 to-yellow-500'
                  : 'from-dgen-aqua to-dgen-cyan'} rounded-full transition-all duration-300"
              style="width: calc(33.333% - 4px); left: {unit === currency
                ? '6px'
                : unit === 'btc'
                  ? 'calc(33.333% + 2px)'
                  : 'calc(66.666% - 2px)'};"
            ></div>
            <div class="relative flex gap-1">
              <button
                class="w-14 h-12 sm:px-5 sm:w-auto rounded-full font-semibold transition-all duration-300 relative z-10 {unit ===
                currency
                  ? 'text-white'
                  : 'text-white/60 hover:text-white/80'} flex items-center justify-center"
                onclick={(e) => {
                  e.stopPropagation();
                  unit = currency;
                }}
              >
                <div class="flex items-center justify-center gap-1.5">
                  <span class="text-lg sm:text-xl">$</span>
                  <span class="hidden sm:inline text-sm whitespace-nowrap"
                    >{currency}</span
                  >
                </div>
              </button>
              <button
                class="w-14 h-12 sm:px-5 sm:w-auto rounded-full font-semibold transition-all duration-300 relative z-10 {unit ===
                'btc'
                  ? 'text-white'
                  : 'text-white/60 hover:text-white/80'} flex items-center justify-center"
                onclick={(e) => {
                  e.stopPropagation();
                  unit = "btc";
                }}
              >
                <div class="flex items-center justify-center gap-1.5">
                  <iconify-icon
                    icon="cryptocurrency:btc"
                    class={unit === "btc" ? "text-white" : "text-orange-400"}
                    width="18"
                    height="18"
                    style="min-width: 18px;"
                  ></iconify-icon>
                  <span class="hidden sm:inline text-sm whitespace-nowrap"
                    >BTC</span
                  >
                </div>
              </button>
              <button
                class="w-14 h-12 sm:px-5 sm:w-auto rounded-full font-semibold transition-all duration-300 relative z-10 {unit ===
                'sats'
                  ? 'text-white'
                  : 'text-white/60 hover:text-white/80'} flex items-center justify-center"
                onclick={(e) => {
                  e.stopPropagation();
                  unit = "sats";
                }}
              >
                <div class="flex items-center justify-center gap-1.5">
                  <iconify-icon
                    icon="ph:lightning-fill"
                    class={unit === "sats" ? "text-white" : "text-dgen-aqua"}
                    width="18"
                    height="18"
                    style="min-width: 18px;"
                  ></iconify-icon>
                  <span class="hidden sm:inline text-sm whitespace-nowrap"
                    >sats</span
                  >
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Quick Actions with liquid effect -->
      <div
        class="dg-quick-actions flex justify-center gap-1.5 sm:gap-3 mt-6 pt-6 border-t border-white/10"
        data-install-protect
      >
        <button
          class="glass rounded-xl py-3.5 sm:py-3 px-1 sm:px-2 font-bold hover:bg-white/10 transition-all duration-300 hover:scale-105 border border-white/20 hover:border-white/40 min-w-0 flex-1 max-w-[150px]"
          class:primary-action={walletEmpty}
          data-testid="home-receive"
          onclick={(e) => {
            e.stopPropagation();
            goto(`/${user.username}/receive`);
          }}
        >
          <span
            class="flex flex-col items-center justify-center gap-1.5 sm:gap-1"
          >
            <iconify-icon
              icon="ph:arrow-down-bold"
              width="22"
              class="flex-shrink-0"
            ></iconify-icon>
            <span class="text-[11px] sm:text-xs sm:truncate sm:w-full"
              >Receive</span
            >
          </span>
        </button>
        <button
          class="glass rounded-xl py-3.5 sm:py-3 px-1 sm:px-2 font-bold hover:bg-white/10 transition-all duration-300 hover:scale-105 border border-white/20 hover:border-white/40 min-w-0 flex-1 max-w-[150px]"
          onclick={(e) => {
            e.stopPropagation();
            goto("/send");
          }}
        >
          <span
            class="flex flex-col items-center justify-center gap-1.5 sm:gap-1"
          >
            <iconify-icon
              icon="ph:paper-plane-bold"
              width="22"
              class="flex-shrink-0"
            ></iconify-icon>
            <span class="text-[11px] sm:text-xs sm:truncate sm:w-full"
              >Send</span
            >
          </span>
        </button>
        <button
          class="glass rounded-xl py-3.5 sm:py-3 px-1 sm:px-2 font-bold hover:bg-white/10 transition-all duration-300 hover:scale-105 border border-white/20 hover:border-white/40 min-w-0 flex-1 max-w-[150px]"
          onclick={(e) => {
            e.stopPropagation();
            goto("/swap");
          }}
        >
          <span
            class="flex flex-col items-center justify-center gap-1.5 sm:gap-1"
          >
            <iconify-icon
              icon="ph:arrows-left-right-bold"
              width="22"
              class="flex-shrink-0"
            ></iconify-icon>
            <div class="flex flex-col gap-[1px]">
              <span class="text-[11px] sm:text-xs sm:truncate sm:w-full"
                >Swap</span
              >
            </div>
          </span>
        </button>

        <!-- Buy Bitcoin -->
        <button
          type="button"
          data-testid="home-buy-bitcoin"
          aria-label="Buy Bitcoin"
          class="glass rounded-xl py-3.5 sm:py-3 px-1 sm:px-2 font-bold hover:bg-white/10 transition-all duration-300 hover:scale-105 border border-white/20 hover:border-white/40 min-w-0 flex-1 max-w-[150px]"
          class:primary-action={walletEmpty}
          onclick={(e) => {
            e.stopPropagation();
            showBuyBitcoin = true;
          }}
        >
          <span
            class="flex flex-col items-center justify-center gap-1.5 sm:gap-1"
          >
            <iconify-icon
              icon="cryptocurrency:btc"
              width="22"
              class="flex-shrink-0"
            ></iconify-icon>
            <span class="text-[11px] sm:text-xs sm:truncate sm:w-full">Buy</span
            >
          </span>
        </button>
        <button
          class="glass rounded-xl py-3.5 sm:py-3 px-1 sm:px-2 font-bold hover:bg-white/10 transition-all duration-300 hover:scale-105 border border-white/20 hover:border-white/40 min-w-0 flex-1 max-w-[150px]"
          onclick={(e) => {
            e.stopPropagation();
            goto("/scan");
          }}
        >
          <span
            class="flex flex-col items-center justify-center gap-1.5 sm:gap-1"
          >
            <iconify-icon icon="ph:scan-bold" width="22" class="flex-shrink-0"
            ></iconify-icon>
            <span class="text-[11px] sm:text-xs sm:truncate sm:w-full"
              >Scan</span
            >
          </span>
        </button>
      </div>

      {#if children}
        <div class="dg-account-extra mt-4">
          {@render children()}
        </div>
      {/if}

      <!-- Assets: only shown once you hold something on Liquid. A wallet with
           just Bitcoin ends cleanly after the buttons. When Liquid assets are
           held, Bitcoin is listed first, then each Liquid asset you hold. -->
      {#if multiRail.hasMultiAssetBreakdown}
        <div
          class="mt-6 pt-6 border-t border-white/10"
          data-testid="home-assets"
        >
          <p class="text-xs opacity-60 mb-4 px-1">Your assets</p>
          <div class="space-y-3">
            <div
              class="flex items-center justify-between gap-3 px-1"
              data-testid="asset-row-btc"
            >
              <div class="flex items-center gap-2 min-w-0 flex-shrink">
                <div
                  class="w-8 h-8 rounded-full bg-orange-500/20 flex items-center justify-center flex-shrink-0"
                >
                  <iconify-icon
                    icon="cryptocurrency:btc"
                    class="text-orange-400"
                    width="16"
                  ></iconify-icon>
                </div>
                <div class="min-w-0">
                  <p class="text-sm font-semibold truncate">BTC</p>
                  <p class="text-xs opacity-60 truncate">
                    Bitcoin (Lightning and on-chain)
                  </p>
                </div>
              </div>
              <div class="text-right flex-shrink-0">
                <p class="font-bold text-orange-400 text-sm sm:text-base">
                  {formatSats(headlineSats)}
                </p>
                <p class="text-xs opacity-60 truncate">{sat(headlineSats)}</p>
              </div>
            </div>
            {#if usdbBalance}
              <div
                class="flex items-center justify-between gap-3 px-1"
                data-testid="asset-row-usdb"
              >
                <div class="flex items-center gap-2 min-w-0 flex-shrink">
                  <div
                    class="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center flex-shrink-0"
                  >
                    <iconify-icon
                      icon="ph:currency-dollar-bold"
                      class="text-emerald-400"
                      width="16"
                    ></iconify-icon>
                  </div>
                  <div class="min-w-0">
                    <p class="text-sm font-semibold truncate">
                      USD balance (USDB)
                    </p>
                    <p class="text-xs opacity-60 truncate">
                      US dollar stablecoin on Spark, not a bank deposit
                    </p>
                  </div>
                </div>
                <div class="text-right flex-shrink-0">
                  <p class="font-bold text-emerald-400 text-sm sm:text-base">
                    ${usdbBalance.amountUsd.toFixed(2)}
                  </p>
                  <p class="text-xs opacity-60 truncate">
                    {usdbBalance.formattedBalance} USDB
                  </p>
                </div>
              </div>
            {/if}
            {#if lbtcBalance > 0}
              <div
                class="flex items-center justify-between gap-3 px-1"
                data-testid="asset-row-l-btc"
              >
                <div class="flex items-center gap-2 min-w-0 flex-shrink">
                  <div
                    class="w-8 h-8 rounded-full bg-blue-500/20 flex items-center justify-center flex-shrink-0"
                  >
                    <iconify-icon
                      icon="cryptocurrency:lbtc"
                      class="text-blue-400"
                      width="16"
                    ></iconify-icon>
                  </div>
                  <div class="min-w-0">
                    <p class="text-sm font-semibold truncate">L-BTC</p>
                    <p class="text-xs opacity-60 truncate">Bitcoin on Liquid</p>
                  </div>
                </div>
                <div class="text-right flex-shrink-0">
                  <p class="font-bold text-blue-400 text-sm sm:text-base">
                    {formatSats(lbtcBalance)}
                  </p>
                  <p class="text-xs opacity-60 truncate">{sat(lbtcBalance)}</p>
                </div>
              </div>
            {/if}
            {#if usdtBalance > 0}
              <div
                class="flex items-center justify-between gap-3 px-1"
                data-testid="asset-row-usdt"
              >
                <div class="flex items-center gap-2 min-w-0 flex-shrink">
                  <div
                    class="w-8 h-8 rounded-full bg-green-500/20 flex items-center justify-center flex-shrink-0"
                  >
                    <iconify-icon
                      icon="cryptocurrency:usdt"
                      class="text-green-400"
                      width="16"
                    ></iconify-icon>
                  </div>
                  <div class="min-w-0">
                    <p class="text-sm font-semibold truncate">USDT on Liquid</p>
                    <p class="text-xs opacity-60 truncate">
                      Tether USD (Liquid Network)
                    </p>
                  </div>
                </div>
                <div class="text-right flex-shrink-0">
                  <p class="font-bold text-green-400 text-sm sm:text-base">
                    {"$" + (usdtBalance / 100000000).toFixed(2)}
                  </p>
                  <p class="text-xs opacity-60 truncate">
                    {(usdtBalance / 100000000).toFixed(2) + " USDT"}
                  </p>
                </div>
              </div>
            {/if}
            {#each otherLiquidAssets as asset (asset.assetId)}
              <div
                class="flex items-center justify-between gap-3 px-1"
                data-testid="asset-row-liquid-other"
              >
                <div class="flex items-center gap-2 min-w-0 flex-shrink">
                  <div
                    class="w-8 h-8 rounded-full bg-cyan-500/20 flex items-center justify-center flex-shrink-0"
                  >
                    <iconify-icon
                      icon="ph:coins-bold"
                      class="text-cyan-300"
                      width="16"
                    ></iconify-icon>
                  </div>
                  <div class="min-w-0">
                    <p class="text-sm font-semibold truncate">{asset.ticker}</p>
                    <p class="text-xs opacity-60 truncate">
                      {asset.networkLabel}
                    </p>
                  </div>
                </div>
                <div class="text-right flex-shrink-0">
                  <p class="font-bold text-cyan-300 text-sm sm:text-base">
                    {asset.formattedAmount}
                    {asset.ticker}
                  </p>
                </div>
              </div>
            {/each}
          </div>
        </div>
      {/if}

      <!-- Pending Transactions -->
      <!-- {#if $walletInfo?.walletInfo?.pendingReceiveSat || $walletInfo?.walletInfo?.pendingSendSat}
          <div class="mt-4 pt-3 border-t border-dgen-aqua/30">
            {#if $walletInfo.walletInfo.pendingReceiveSat > 0}
              <div class="flex justify-between items-center mb-2 px-1">
                <span class="text-xs sm:text-sm opacity-60"
                  >Pending Receive</span
                >
                <span class="text-green-400 font-bold animate-pulse text-sm">
                  +{sat($walletInfo.walletInfo.pendingReceiveSat)}
                </span>
              </div>
            {/if}
            {#if $walletInfo.walletInfo.pendingSendSat > 0}
              <div class="flex justify-between items-center px-1">
                <span class="text-xs sm:text-sm opacity-60">Pending Send</span>
                <span class="text-dgen-aqua font-bold animate-pulse text-sm">
                  -{sat($walletInfo.walletInfo.pendingSendSat)}
                </span>
              </div>
            {/if}
          </div>
        {/if} -->
    </div>

    <!-- Corner decoration -->
    <div class="absolute -top-1 -right-1">
      <div
        class="w-20 h-20 bg-gradient-to-br {assetColors()
          .gradient} opacity-10 rounded-full blur-2xl"
      ></div>
    </div>
  </div>
{/if}

<style>
  /* Receive and Buy stand out while the wallet is empty. */
  .primary-action {
    background: linear-gradient(135deg, #22d3ee 0%, #0891b2 100%);
    border-color: rgba(103, 232, 249, 0.9);
    color: white;
    box-shadow: 0 8px 24px rgba(34, 211, 238, 0.3);
  }

  @keyframes float {
    0%,
    100% {
      transform: translateY(0) translateX(0);
    }
    33% {
      transform: translateY(-10px) translateX(5px);
    }
    66% {
      transform: translateY(5px) translateX(-5px);
    }
  }

  .hover-balance-glow {
    background: linear-gradient(
      45deg,
      #74ebd5 0%,
      #5fe5d0 20%,
      #6aeec7 40%,
      #a0f4e8 60%,
      #5fe5d0 80%,
      #74ebd5 100%
    );
    background-size: 200% 200%;
    animation: glow-shift 3s ease-in-out infinite;
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    background-clip: text;
    filter: brightness(1.2);
  }

  @keyframes glow-shift {
    0%,
    100% {
      background-position: 0% 50%;
    }
    50% {
      background-position: 100% 50%;
    }
  }

  /* Short phones (for example 360x640): tighter gaps inside the balance card
     so the action buttons fit on the first screen. */
  @media (max-width: 425px) and (max-height: 700px) {
    .dg-balance-card {
      padding-top: 0.5rem;
      padding-bottom: 0.75rem;
    }
    .dg-balance-block {
      margin-top: 0.25rem;
      margin-bottom: 0.75rem;
    }
    .dg-quick-actions {
      margin-top: 0.5rem;
      padding-top: 0.5rem;
    }
    .dg-quick-actions > button {
      padding-top: 0.5rem;
      padding-bottom: 0.5rem;
    }
  }
  /* Short phones: smaller gaps around the balance and the Add Bitcoin card
     so that card clears the price bar at the bottom. */
  @media (max-width: 425px) and (max-height: 700px) {
    .dg-balance-block {
      margin-bottom: 0.25rem;
    }
    .dg-unit-row {
      margin-top: 0.5rem;
    }
    .dg-quick-actions {
      margin-top: 0.375rem;
      padding-top: 0.375rem;
    }
    .dg-account-extra {
      margin-top: 0.5rem;
    }
  }
  /* Phones: slimmer side padding so the Add Bitcoin card has room for its
     coin and full title on one line. */
  @media (max-width: 425px) {
    .dg-balance-card {
      padding-left: 0.625rem;
      padding-right: 0.625rem;
    }
  }
</style>
