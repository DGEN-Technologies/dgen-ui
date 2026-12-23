<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import type * as sparkSdk from "@breeztech/breez-sdk-spark/web";
  import {
    parseCrossChainSendAddress,
    listCrossChainSendRoutes,
    prepareCrossChainSend,
    executeCrossChainSend,
    refundPendingConversions,
    formatCrossChainAssetLabel,
    isQuoteExpired,
    formatQuoteExpiry,
    formatQuoteCountdown,
    validateCrossChainAmount,
    friendlyCrossChainAddressError,
    CROSS_CHAIN_SCREENING_DISCLOSURE,
    routeKey,
    type PreparedCrossChainSend,
  } from "$lib/rails";
  import { sparkAvailable, refreshBalances } from "$lib/stores/rails";
  import { transactions } from "$lib/stores/wallet";
  import { success, fail } from "$lib/utils";

  let address = $state("");
  let amountStr = $state("");
  let parsing = $state(false);
  let quoting = $state(false);
  let sending = $state(false);
  let refunding = $state(false);
  let errorMsg = $state<string | null>(null);

  let addressDetails = $state<sparkSdk.CrossChainAddressDetails | null>(null);
  let routes = $state<sparkSdk.CrossChainRoutePair[]>([]);
  let selectedRouteKey = $state("");
  let prepared = $state<PreparedCrossChainSend | null>(null);
  let refundMessage = $state<string | null>(null);
  let nowMs = $state(Date.now());
  let clock: ReturnType<typeof setInterval> | null = null;

  // Track the current time while the confirm screen is open so an expired
  // quote disables Confirm without the user needing to refresh.
  let quoteExpired = $derived(
    prepared ? isQuoteExpired(prepared.expiresAtMs, nowMs) : false,
  );

  let selectedRoute = $derived(
    routes.find((r) => routeKey(r) === selectedRouteKey) ?? routes[0] ?? null,
  );

  let amountValidation = $derived(
    selectedRoute
      ? validateCrossChainAmount(amountStr, selectedRoute)
      : { ok: false, error: undefined },
  );

  onMount(() => {
    clock = setInterval(() => {
      nowMs = Date.now();
    }, 1000);
    const initialAddress = $page.url.searchParams.get("address");
    if (initialAddress) {
      address = initialAddress.trim();
      if ($sparkAvailable) {
        void inspectAddress();
      }
    }
  });

  onDestroy(() => {
    if (clock) clearInterval(clock);
    clock = null;
  });

  async function inspectAddress() {
    const trimmed = address.trim();
    if (!trimmed) {
      errorMsg = "Enter an address on a supported external network.";
      return;
    }
    parsing = true;
    errorMsg = null;
    prepared = null;
    routes = [];
    selectedRouteKey = "";
    try {
      const details = await parseCrossChainSendAddress(trimmed);
      addressDetails = details;
      const found = await listCrossChainSendRoutes(details);
      routes = found;
      if (found.length > 0) {
        selectedRouteKey = routeKey(found[0]);
      } else {
        errorMsg =
          "No USDT or USDC send routes are available for that address right now.";
      }
    } catch (e) {
      errorMsg = friendlyCrossChainAddressError(
        (e as Error)?.message || "Could not recognize that destination address",
      );
    } finally {
      parsing = false;
    }
  }

  async function getQuote() {
    if (!selectedRoute || !amountValidation.ok || quoting) return;
    quoting = true;
    errorMsg = null;
    try {
      prepared = await prepareCrossChainSend({
        address: address.trim(),
        route: selectedRoute,
        amountStr,
      });
      nowMs = Date.now();
    } catch (e) {
      const msg = (e as Error)?.message || "Could not get cross-chain quote";
      errorMsg = msg;
      fail(msg);
    } finally {
      quoting = false;
    }
  }

  async function confirmSend() {
    if (!prepared || sending) return;
    nowMs = Date.now();
    if (isQuoteExpired(prepared.expiresAtMs, nowMs)) {
      errorMsg = "This quote has expired. Get a new quote to continue.";
      return;
    }
    sending = true;
    errorMsg = null;
    try {
      const payment = await executeCrossChainSend(prepared);
      await Promise.allSettled([refreshBalances(), transactions.refresh()]);
      success(`Sent ${prepared.recipientReceivesFormatted}`);
      goto(`/sent/${encodeURIComponent(payment.id)}`);
    } catch (e) {
      const msg = (e as Error)?.message || "Cross-chain send failed";
      errorMsg = msg;
      fail(msg);
    } finally {
      sending = false;
    }
  }

  async function handleRefundCheck() {
    if (refunding || !$sparkAvailable) return;
    refunding = true;
    refundMessage = null;
    try {
      const res = await refundPendingConversions();
      await refreshBalances();
      if (res.refunded > 0) {
        refundMessage = `Refunded ${res.refunded} pending transfer(s).`;
      } else if (res.failed > 0) {
        refundMessage = `Could not refund ${res.failed} transfer(s) yet. Please try again shortly.`;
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
  class="max-w-lg mx-auto px-4 py-6 space-y-5"
  data-testid="cross-chain-send"
>
  <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
    <button
      type="button"
      class="btn btn-ghost btn-sm"
      onclick={() => goto("/send")}
    >
      <iconify-icon icon="ph:arrow-left-bold" width="16"></iconify-icon>
      Back
    </button>
    <span class="text-xs text-white/60 break-words max-w-full"
      >Separate from USDT on Liquid</span
    >
  </div>

  <div class="text-center space-y-1">
    <h1 class="text-2xl sm:text-3xl font-bold gradient-text">
      Send USDT or USDC
    </h1>
    <p class="text-xs sm:text-sm text-white/70">
      Send to supported external networks. Pick the asset and network below.
      Fees and slippage are shown upfront before you confirm.
    </p>
  </div>

  {#if !$sparkAvailable}
    <div
      class="glass rounded-2xl p-4 border border-amber-400/30 text-sm text-amber-200"
    >
      Spark wallet is still connecting. Please wait a moment and try again.
    </div>
  {:else}
    <div class="glass rounded-2xl p-4 sm:p-5 border border-white/15 space-y-4">
      <div>
        <label
          for="cc-send-address"
          class="block text-xs font-semibold text-white/75 mb-1.5"
        >
          Recipient address
        </label>
        <div class="flex flex-col sm:flex-row gap-2">
          <input
            id="cc-send-address"
            type="text"
            class="input input-bordered w-full min-w-0 sm:flex-1 bg-black/40 border-white/20 text-white text-sm"
            placeholder="0x..., T..., or Solana address"
            bind:value={address}
            data-testid="cross-chain-send-address"
          />
          <button
            type="button"
            class="btn btn-accent btn-sm sm:btn-md w-full sm:w-auto shrink-0"
            disabled={parsing || !address.trim()}
            onclick={inspectAddress}
            data-testid="cross-chain-send-check"
          >
            {parsing ? "Checking..." : "Check"}
          </button>
        </div>
      </div>

      {#if routes.length > 0 && !prepared}
        <div class="space-y-3 pt-2 border-t border-white/10">
          <div>
            <label
              for="cc-send-route"
              class="block text-xs font-semibold text-white/75 mb-1.5"
            >
              Asset and network
            </label>
            <select
              id="cc-send-route"
              class="select select-bordered w-full bg-black/40 border-white/20 text-white"
              bind:value={selectedRouteKey}
              data-testid="cross-chain-send-network"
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
              for="cc-send-amount"
              class="block text-xs font-semibold text-white/75 mb-1.5"
            >
              Amount ({selectedRoute?.asset.toUpperCase() || "USD"})
            </label>
            <input
              id="cc-send-amount"
              type="text"
              inputmode="decimal"
              class="input input-bordered w-full bg-black/40 border-white/20 text-white"
              placeholder="25.00"
              bind:value={amountStr}
              data-testid="cross-chain-send-amount"
            />
            {#if amountStr && !amountValidation.ok && amountValidation.error}
              <p class="text-xs text-amber-300 mt-1">
                {amountValidation.error}
              </p>
            {/if}
          </div>

          <button
            type="button"
            class="btn btn-accent w-full"
            disabled={!amountValidation.ok || quoting}
            onclick={getQuote}
            data-testid="cross-chain-send-quote-btn"
          >
            {#if quoting}
              <span class="loading loading-spinner loading-xs"></span>
              Getting quote...
            {:else}
              Review quote and fees
            {/if}
          </button>
        </div>
      {/if}

      {#if prepared}
        <div
          class="space-y-4 pt-2 border-t border-white/10"
          data-testid="cross-chain-send-review"
        >
          <div
            class="rounded-xl bg-black/35 border border-emerald-400/30 p-3.5 text-xs sm:text-sm space-y-2"
          >
            <div class="flex justify-between gap-2">
              <span class="text-white/60">Destination</span>
              <span class="font-bold text-emerald-300"
                >{prepared.assetLabel}</span
              >
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-white/60">Recipient receives</span>
              <span class="font-bold text-white"
                >{prepared.recipientReceivesFormatted}</span
              >
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-white/60">You pay</span>
              <span class="font-semibold text-white"
                >{prepared.youSendFormatted}</span
              >
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-white/60">Service fee</span>
              <span class="text-white/90 text-right"
                >{#if prepared.feeFormatted.includes(" (")}{prepared.feeFormatted.slice(
                    0,
                    prepared.feeFormatted.indexOf(" ("),
                  )}
                  <span class="whitespace-nowrap"
                    >{prepared.feeFormatted.slice(
                      prepared.feeFormatted.indexOf(" (") + 1,
                    )}</span
                  >{:else}{prepared.feeFormatted}{/if}</span
              >
            </div>
            {#if prepared.sourceTransferFeeSats > 0}
              <div class="flex justify-between gap-2">
                <span class="text-white/60">Network fee</span>
                <span class="text-white/90"
                  >{prepared.sourceTransferFeeSats.toLocaleString("en-US")} sats</span
                >
              </div>
            {/if}
            <div class="flex justify-between gap-2">
              <span class="text-white/60">Minimum recipient receives</span>
              <span class="text-white/90" data-testid="cross-chain-send-minimum"
                >{prepared.minimumReceivedFormatted}</span
              >
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-white/60">Max slippage</span>
              <span class="text-white/90">{prepared.slippagePercent}</span>
            </div>
            <div class="flex justify-between gap-2">
              <span class="text-white/90" data-testid="cross-chain-send-expiry"
                >{formatQuoteExpiry(prepared.expiresAtMs)}</span
              >
              <span
                class={quoteExpired
                  ? "text-red-300 font-semibold"
                  : "text-white/90"}
                data-testid="cross-chain-send-countdown"
                >{formatQuoteCountdown(prepared.expiresAtMs, nowMs)}</span
              >
            </div>
            <p class="text-white/60">Amount is estimated until delivery.</p>
            <div class="pt-1 border-t border-white/10">
              <span class="text-white/60 block mb-0.5">To address</span>
              <code class="text-xs break-all text-white/90"
                >{prepared.recipientAddress}</code
              >
            </div>
          </div>

          {#if quoteExpired}
            <div
              class="rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-xs text-red-200"
              role="alert"
              data-testid="cross-chain-send-expired"
            >
              This quote has expired. Get a new quote to continue.
            </div>
          {/if}

          <div class="flex gap-2">
            <button
              type="button"
              class="btn btn-outline flex-1"
              disabled={sending}
              onclick={() => (prepared = null)}
            >
              Edit
            </button>
            {#if quoteExpired}
              <button
                type="button"
                class="btn btn-accent flex-1"
                disabled={quoting}
                onclick={getQuote}
                data-testid="cross-chain-send-refresh-quote"
              >
                {quoting ? "Getting quote..." : "Get a new quote"}
              </button>
            {:else}
              <button
                type="button"
                class="btn btn-success flex-1"
                disabled={sending || quoteExpired}
                onclick={confirmSend}
                data-testid="cross-chain-send-confirm"
              >
                {#if sending}
                  <span class="loading loading-spinner loading-xs"></span>
                  Sending...
                {:else}
                  Confirm and send
                {/if}
              </button>
            {/if}
          </div>
        </div>
      {/if}

      {#if errorMsg}
        <div
          class="rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-xs text-red-200 space-y-2"
          role="alert"
        >
          <p>{errorMsg}</p>
        </div>
      {/if}
    </div>
  {/if}

  <div
    class="glass rounded-2xl p-4 border border-white/15 text-xs text-white/75 space-y-2"
    data-testid="cross-chain-send-refunds"
  >
    <p data-testid="cross-chain-send-screening-disclosure">
      {CROSS_CHAIN_SCREENING_DISCLOSURE}
    </p>
    <p>Having trouble with a transfer? Check pending refunds</p>
    <button
      type="button"
      class="btn btn-xs btn-outline border-white/30 text-white/90"
      disabled={refunding || !$sparkAvailable}
      onclick={handleRefundCheck}
      data-testid="cross-chain-send-refunds-btn"
    >
      {refunding ? "Checking..." : "Check pending refunds"}
    </button>
    {#if refundMessage}
      <p role="status" data-testid="cross-chain-send-refunds-result">
        {refundMessage}
      </p>
    {/if}
  </div>
</div>
