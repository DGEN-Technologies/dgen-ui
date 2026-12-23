<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import type * as sparkSdk from "@breeztech/breez-sdk-spark/web";
  import Qr from "$comp/Qr.svelte";
  import {
    listCrossChainReceiveRoutes,
    createCrossChainReceiveQuote,
    formatCrossChainAssetLabel,
    validateCrossChainAmount,
    routeKey,
    refundPendingConversions,
    shouldShowUsdbReceiveDisclosure,
    parseQuoteExpiryMs,
    isQuoteExpired,
    formatQuoteExpiry,
    formatQuoteCountdown,
    USDB_RISK_DISCLOSURE,
    USDB_ISSUER_DISCLOSURE,
    CROSS_CHAIN_SCREENING_DISCLOSURE,
    type CrossChainReceiveQuote,
  } from "$lib/rails";
  import {
    sparkAvailable,
    stableBalanceEnabled,
    refreshBalances,
  } from "$lib/stores/rails";
  import { copy, success, fail } from "$lib/utils";

  let loadingRoutes = $state(true);
  let routes = $state<sparkSdk.CrossChainRoutePair[]>([]);
  let selectedRouteKey = $state("");
  let amountStr = $state("25");
  let destination = $state<"bitcoin" | "usdb">("usdb");
  let creating = $state(false);
  let refunding = $state(false);
  let routeError = $state<string | null>(null);
  let refundMessage = $state<string | null>(null);
  let quote = $state<CrossChainReceiveQuote | null>(null);
  let nowMs = $state(Date.now());
  let clock: ReturnType<typeof setInterval> | null = null;

  let selectedRoute = $derived(
    routes.find((r) => routeKey(r) === selectedRouteKey) ?? routes[0] ?? null,
  );

  let amountValidation = $derived(
    selectedRoute
      ? validateCrossChainAmount(amountStr, selectedRoute)
      : { ok: false, error: "Select a network first" },
  );

  let showUsdbDisclosure = $derived(
    shouldShowUsdbReceiveDisclosure($stableBalanceEnabled),
  );

  let quoteExpiresAtMs = $derived(
    quote ? parseQuoteExpiryMs(quote.expiresAt) : null,
  );
  let quoteExpired = $derived(isQuoteExpired(quoteExpiresAtMs, nowMs));

  onMount(async () => {
    destination = $stableBalanceEnabled ? "usdb" : "bitcoin";
    clock = setInterval(() => {
      nowMs = Date.now();
    }, 1000);
    await loadRoutes();
  });

  onDestroy(() => {
    if (clock) clearInterval(clock);
    clock = null;
  });

  async function loadRoutes() {
    loadingRoutes = true;
    routeError = null;
    try {
      routes = await listCrossChainReceiveRoutes();
      if (routes.length > 0 && !selectedRouteKey) {
        selectedRouteKey = routeKey(routes[0]);
      }
      if (routes.length === 0) {
        routeError =
          "No cross-chain USDT or USDC receive routes are available right now.";
      }
    } catch (e) {
      routeError =
        (e as Error)?.message || "Could not load supported stablecoin networks";
    } finally {
      loadingRoutes = false;
    }
  }

  async function handleGenerateQuote() {
    if (!selectedRoute || !amountValidation.ok || creating) return;
    creating = true;
    routeError = null;
    try {
      quote = await createCrossChainReceiveQuote({
        route: selectedRoute,
        amountStr,
        destination,
      });
      nowMs = Date.now();
    } catch (e) {
      const msg =
        (e as Error)?.message || "Could not create deposit address and quote";
      routeError = msg;
      fail(msg);
    } finally {
      creating = false;
    }
  }

  function resetQuote() {
    quote = null;
    routeError = null;
  }

  async function copyAddress() {
    if (!quote?.depositAddress) return;
    await copy(quote.depositAddress);
    success("Deposit address copied");
  }

  // Always available: checks for and recovers pending cross-chain refunds.
  async function handleRefundCheck() {
    if (refunding || !$sparkAvailable) return;
    refunding = true;
    refundMessage = null;
    try {
      const res = await refundPendingConversions();
      await refreshBalances();
      if (res.refunded > 0) {
        refundMessage = "Refunded " + res.refunded + " pending transfer(s).";
      } else if (res.failed > 0) {
        refundMessage =
          "Could not refund " +
          res.failed +
          " transfer(s) yet. Please try again shortly.";
      } else {
        refundMessage = "No pending refunds found.";
      }
    } catch (e) {
      refundMessage =
        (e as Error)?.message || "Could not check pending refunds";
    } finally {
      refunding = false;
    }
  }
</script>

<div
  class="glass rounded-2xl p-4 pt-5 sm:p-5 sm:pt-6 border border-emerald-400/30 space-y-4 text-left"
  data-testid="cross-chain-receive"
>
  <div class="flex items-start justify-between gap-2">
    <div>
      <h2
        class="text-lg font-bold text-white flex items-center gap-2 leading-normal pt-0.5"
      >
        <iconify-icon icon="ph:globe-bold" width="20" class="text-emerald-400"
        ></iconify-icon>
        Receive USDT or USDC
      </h2>
      <p class="text-xs text-white/70 mt-1">
        Receive from supported external networks. Pick the asset and network
        below. Separate from USDT on Liquid.
      </p>
    </div>
  </div>

  {#if !$sparkAvailable}
    <p class="text-sm text-amber-300">
      Spark wallet is still connecting. Please wait a moment.
    </p>
  {:else if loadingRoutes}
    <div
      class="flex items-center justify-center py-6 gap-2 text-sm text-white/70"
    >
      <span class="loading loading-spinner loading-sm"></span>
      Loading supported networks...
    </div>
  {:else if quote}
    <div class="space-y-4" data-testid="cross-chain-receive-quote">
      <div
        class="rounded-xl bg-amber-500/15 border border-amber-400/40 p-3 text-xs text-amber-200"
      >
        Send only <strong>{quote.assetLabel}</strong> to this address. Sending a
        different coin or network may lose your funds.
      </div>

      {#if quoteExpired}
        <div
          class="rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-xs text-red-200"
          role="alert"
          data-testid="cross-chain-receive-expired"
        >
          This quote has expired. Do not send to this address. Get a new quote
          to receive a fresh deposit address.
        </div>
      {:else}
        <div
          class="flex justify-center bg-white rounded-2xl p-3 max-w-[240px] mx-auto"
        >
          <Qr text={quote.depositAddress} />
        </div>

        <div class="space-y-1.5">
          <p class="text-xs text-white/60">
            Deposit address ({quote.networkLabel})
          </p>
          <div class="flex flex-col sm:flex-row sm:items-center gap-2">
            <code
              class="w-full sm:flex-1 min-w-0 text-xs bg-black/40 border border-white/15 rounded-xl p-2.5 break-all text-white/95"
              >{quote.depositAddress}</code
            >
            <button
              type="button"
              class="btn btn-sm btn-accent w-full sm:w-auto shrink-0"
              onclick={copyAddress}
            >
              Copy
            </button>
          </div>
        </div>
      {/if}

      <div
        class="rounded-xl bg-black/30 border border-white/10 p-3 text-xs space-y-1.5"
      >
        <div class="flex justify-between gap-2">
          <span class="text-white/60">Send exact amount</span>
          <span class="font-bold text-white"
            >{quote.depositAmountFormatted}</span
          >
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-white/60">You receive (estimated)</span>
          <span class="font-bold text-emerald-400"
            >{quote.expectedReceivedFormatted}</span
          >
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-white/60">Credit to</span>
          <span class="text-white/90">{quote.destinationAsset}</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-white/60">Service fee</span>
          <span class="text-white/90 text-right"
            >{#if quote.serviceFeeFormatted.includes(" (")}{quote.serviceFeeFormatted.slice(
                0,
                quote.serviceFeeFormatted.indexOf(" ("),
              )}
              <span class="whitespace-nowrap"
                >{quote.serviceFeeFormatted.slice(
                  quote.serviceFeeFormatted.indexOf(" (") + 1,
                )}</span
              >{:else}{quote.serviceFeeFormatted}{/if}</span
          >
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-white/60">Max slippage</span>
          <span class="text-white/90">{quote.slippagePercent}</span>
        </div>
        <div class="flex justify-between gap-2">
          <span class="text-white/90" data-testid="cross-chain-receive-expiry"
            >{formatQuoteExpiry(quoteExpiresAtMs)}</span
          >
          <span
            class={quoteExpired
              ? "text-red-300 font-semibold"
              : "text-white/90"}
            >{formatQuoteCountdown(quoteExpiresAtMs, nowMs)}</span
          >
        </div>
        <p class="text-white/60">Amount is estimated until delivery.</p>
      </div>

      {#if quote.destinationAsset.includes("USDB") && $stableBalanceEnabled !== true}
        <p
          class="text-xs text-amber-200/90 leading-relaxed"
          data-testid="cross-chain-receive-usdb-disclosure"
        >
          {USDB_RISK_DISCLOSURE}
          {USDB_ISSUER_DISCLOSURE}
        </p>
      {/if}

      <button
        type="button"
        class="btn btn-outline w-full btn-sm"
        onclick={resetQuote}
      >
        {quoteExpired ? "Get a new quote" : "New quote or network"}
      </button>
    </div>
  {:else}
    {#if routeError}
      <div
        class="rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-xs text-red-200 space-y-2"
      >
        <p>{routeError}</p>
        <button
          type="button"
          class="btn btn-xs btn-outline"
          onclick={loadRoutes}
        >
          Retry
        </button>
      </div>
    {/if}

    {#if routes.length > 0}
      <div class="space-y-3">
        <div>
          <label
            for="cc-receive-route"
            class="block text-xs font-semibold text-white/75 mb-1.5"
          >
            Asset and network
          </label>
          <select
            id="cc-receive-route"
            class="select select-bordered w-full bg-black/40 border-white/20 text-white"
            bind:value={selectedRouteKey}
            data-testid="cross-chain-receive-network"
          >
            {#each routes as r (routeKey(r))}
              <option value={routeKey(r)}>
                {formatCrossChainAssetLabel(r.asset, r.chain)}
              </option>
            {/each}
          </select>
        </div>

        <div>
          <label
            for="cc-receive-amount"
            class="block text-xs font-semibold text-white/75 mb-1.5"
          >
            Amount ({selectedRoute?.asset.toUpperCase() || "USD"})
          </label>
          <input
            id="cc-receive-amount"
            type="text"
            inputmode="decimal"
            class="input input-bordered w-full bg-black/40 border-white/20 text-white"
            bind:value={amountStr}
            placeholder="25.00"
            data-testid="cross-chain-receive-amount"
          />
          {#if !amountValidation.ok && amountValidation.error}
            <p class="text-xs text-amber-300 mt-1">{amountValidation.error}</p>
          {/if}
        </div>

        <div>
          <span class="block text-xs font-semibold text-white/75 mb-1.5">
            Receive into
          </span>
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              class="btn btn-sm h-auto min-h-[2.5rem] py-2 px-2 whitespace-normal leading-tight text-center {destination ===
              'usdb'
                ? 'btn-success'
                : 'btn-outline border-white/20 text-white/80'}"
              onclick={() => (destination = "usdb")}
              data-testid="cross-chain-receive-usdb-option"
            >
              USDB stablecoin
            </button>
            <button
              type="button"
              class="btn btn-sm h-auto min-h-[2.5rem] py-2 px-2 whitespace-normal leading-tight text-center {destination ===
              'bitcoin'
                ? 'btn-warning'
                : 'btn-outline border-white/20 text-white/80'}"
              onclick={() => (destination = "bitcoin")}
            >
              Bitcoin (BTC)
            </button>
          </div>
          {#if showUsdbDisclosure}
            <p
              class="text-xs text-amber-200/90 mt-2 leading-relaxed"
              data-testid="cross-chain-receive-usdb-disclosure"
            >
              {USDB_RISK_DISCLOSURE}
              {USDB_ISSUER_DISCLOSURE}
            </p>
          {/if}
        </div>

        <p class="text-xs text-white/60">
          Fees and slippage (up to 0.50%) are shown upfront on the next screen
          before you send any funds.
        </p>

        <button
          type="button"
          class="btn btn-accent w-full"
          disabled={!amountValidation.ok || creating}
          onclick={handleGenerateQuote}
          data-testid="cross-chain-receive-submit"
        >
          {#if creating}
            <span class="loading loading-spinner loading-xs"></span>
            Getting quote...
          {:else}
            Get deposit address and quote
          {/if}
        </button>
      </div>
    {/if}
  {/if}

  <div
    class="pt-3 border-t border-white/10 text-xs text-white/75 space-y-2"
    data-testid="cross-chain-receive-refunds"
  >
    <p data-testid="cross-chain-receive-screening-disclosure">
      {CROSS_CHAIN_SCREENING_DISCLOSURE}
    </p>
    <p>Having trouble with a transfer? Check pending refunds</p>
    <button
      type="button"
      class="btn btn-xs btn-outline border-white/30 text-white/90"
      disabled={refunding || !$sparkAvailable}
      onclick={handleRefundCheck}
      data-testid="cross-chain-receive-refunds-btn"
    >
      {refunding ? "Checking..." : "Check pending refunds"}
    </button>
    {#if refundMessage}
      <p role="status" data-testid="cross-chain-receive-refunds-result">
        {refundMessage}
      </p>
    {/if}
  </div>
</div>
