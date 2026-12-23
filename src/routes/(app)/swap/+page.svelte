<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { back, copy } from "$lib/utils";
  import { rate } from "$lib/store";
  import { sparkBalance } from "$lib/stores/rails";
  import CoinPicker from "$comp/swap/CoinPicker.svelte";
  import Qr from "$comp/Qr.svelte";
  import {
    BTC_ONCHAIN,
    DGEN_CARD_ASSET,
    pollDelayMs,
    refreshOpenHistory,
    shouldListSwap,
    STATUS_TEXT,
    STOP_POLLING,
    preciseBtcToSats,
    supportsPrivate,
    addressOk,
    bestOutQuote,
    btcToSats,
    createSwap,
    getCardAddress,
    getHistory,
    label,
    loadCurrencies,
    quoteWithLimits,
    formatSwapLimit,
    quoteProblem,
    rateLine,
    destinationNoun,
    isLightningAddress,
    isLightningCoin,
    readError,
    saveHistory,
    satsToBtc,
    setCardAddress,
    swapStatus,
    updateHistoryStatus,
    usable,
    type SwapCurrency,
    type SwapExchange,
    type SwapHistoryItem,
    type SwapMode,
    type SwapQuote,
  } from "$lib/swap";

  let { data } = $props();
  const username: string = data?.user?.username || "me";
  const currency: string = data?.user?.currency || "USD";

  type Flavor = "swap" | "private" | "card";
  type View = "home" | "form" | "review" | "status";

  let view: View = $state("home");
  let mode: SwapMode = $state("out");
  let flavor: Flavor = $state("swap");

  let currencies: SwapCurrency[] = $state([]);
  let listError = $state("");
  let picking: null | "from" | "to" = $state(null);

  let fromCoin: SwapCurrency | null = $state(null);
  let toCoin: SwapCurrency | null = $state(null);
  let amount = $state("");
  let destination = $state("");
  let extraId = $state("");
  let refund = $state("");
  let refundExtraId = $state("");
  let privateRoute = $state(false);
  let saveCard = $state(true);
  let lockRate = $state(false);

  let quotes: SwapQuote[] = $state([]);
  let via: "ln" | "btc" = $state("ln");
  let limits: { min: number; max: number } | null = $state(null);
  let quoting = $state(false);
  let quoteError = $state("");
  let quoteTimer: ReturnType<typeof setTimeout> | undefined;
  let quoteSeq = 0;

  let busy = $state(false);
  let actionError = $state("");
  let exchange: SwapExchange | null = $state(null);
  let prepared: any = $state(null);
  let paid = $state(false);
  let history: SwapHistoryItem[] = $state([]);
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let pollStartedAt = 0;
  let pollRun = 0;
  let pendingHistory: SwapHistoryItem | null = null;
  let showInfo = $state(false);

  const amountNum = $derived(Number(String(amount).replace(",", ".")) || 0);
  const chosen: SwapQuote | null = $derived.by(() => {
    const ok = usable(quotes, amountNum);
    if (!ok.length) return null;
    if (lockRate) return ok.find((q) => q.fixed) || null;
    return ok[0];
  });
  const hasFixed = $derived(usable(quotes, amountNum).some((q) => q.fixed));
  /** Private routing: no public on-chain link between payment and payout. */
  const privateAvailable = $derived(
    supportsPrivate(fromCoin) && supportsPrivate(toCoin),
  );
  const routing = $derived(
    privateRoute && privateAvailable
      ? ("private" as const)
      : ("public" as const),
  );
  const amountSats = $derived(mode === "out" ? btcToSats(amountNum) : 0);
  const fiatValue = $derived(
    mode === "out" && $rate ? (amountSats / 1e8) * Number($rate) : 0,
  );
  const destCoin = $derived(mode === "in" ? null : toCoin);
  const destOk = $derived(
    mode === "in" || (destCoin ? addressOk(destination, destCoin) : false),
  );
  const refundCoin = $derived(mode === "out" ? null : fromCoin);
  const refundOk = $derived(
    !refundCoin ||
      (refund.trim()
        ? addressOk(refund, refundCoin)
        : !(chosen && chosen.needsRefund)),
  );
  const refundNeededHint = $derived(
    !!refundCoin && !!chosen && chosen.needsRefund && !refund.trim(),
  );
  const balanceOk = $derived(
    mode !== "out" || amountSats <= Number($sparkBalance || 0),
  );
  const canReview = $derived(
    !!chosen &&
      !!toCoin &&
      !!fromCoin &&
      amountNum > 0 &&
      destOk &&
      refundOk &&
      balanceOk &&
      !quoting,
  );

  const findCoin = (c: { code: string; network: string }) =>
    currencies.find((x) => x.code === c.code && x.network === c.network) ||
    null;

  async function refreshRecent() {
    history = getHistory(username);
    history = await refreshOpenHistory(username);
  }

  onMount(async () => {
    void refreshRecent();
    try {
      currencies = await loadCurrencies();
    } catch (e) {
      listError = readError(e);
    }
  });

  onDestroy(() => {
    clearTimeout(quoteTimer);
    stopPolling();
  });

  // Tells the chat launcher that a Swap screen is open, so on phones it can
  // be hidden instead of covering the content.
  $effect(() => {
    document.body.classList.add("dgen-swap-open");
    return () => document.body.classList.remove("dgen-swap-open");
  });

  function start(m: SwapMode, f: Flavor = "swap") {
    mode = m;
    flavor = f;
    actionError = "";
    quoteError = "";
    quotes = [];
    exchange = null;
    prepared = null;
    paid = false;
    amount = "";
    extraId = "";
    refund = "";
    refundExtraId = "";
    lockRate = false;
    privateRoute = f === "private";
    destination = "";
    const btc = findCoin(BTC_ONCHAIN);
    if (m === "out") {
      fromCoin = btc;
      toCoin = f === "card" ? findCoin(DGEN_CARD_ASSET) : null;
      if (f === "card") destination = getCardAddress(username);
    } else if (m === "in") {
      fromCoin = null;
      toCoin = btc;
    } else {
      fromCoin = null;
      toCoin = null;
    }
    view = "form";
  }

  function scheduleQuote() {
    clearTimeout(quoteTimer);
    quoteError = "";
    if (!fromCoin || !toCoin || amountNum <= 0) {
      quotes = [];
      return;
    }
    quoteTimer = setTimeout(runQuote, 600);
  }

  async function runQuote() {
    if (!fromCoin || !toCoin || amountNum <= 0) return;
    const seq = ++quoteSeq;
    quoting = true;
    try {
      if (mode === "out") {
        const res = await bestOutQuote(toCoin, amountNum, routing);
        if (seq !== quoteSeq) return;
        via = res.via;
        quotes = res.quotes;
        limits = res.limits;
      } else {
        const res = await quoteWithLimits(fromCoin, toCoin, amountNum, routing);
        if (seq !== quoteSeq) return;
        quotes = res.quotes;
        limits = res.limits;
      }
      quoteError = quoteProblem(quotes, amountNum, limits, fromCoin.code);
    } catch (e) {
      if (seq !== quoteSeq) return;
      quotes = [];
      quoteError = readError(e);
    } finally {
      if (seq === quoteSeq) quoting = false;
    }
  }

  $effect(() => {
    // Re-quote when the pair or amount changes.
    void fromCoin;
    void toCoin;
    void amountNum;
    void routing;
    if (view === "form") scheduleQuote();
  });

  function setMax() {
    const bal = Number($sparkBalance || 0);
    // Leave room for the Lightning or network fee.
    const spendable = Math.max(0, Math.floor(bal * 0.98) - 500);
    amount = String(satsToBtc(spendable));
  }

  function pick(c: SwapCurrency) {
    if (picking === "from") fromCoin = c;
    else {
      toCoin = c;
      extraId = "";
    }
    picking = null;
  }

  async function review() {
    if (!canReview || !chosen || !fromCoin || !toCoin) return;
    busy = true;
    actionError = "";
    try {
      let address = destination.trim();
      let refundAddr = refund.trim();
      const rails = await import("$lib/rails");
      if (mode === "in") {
        // BTC lands in this wallet: a fresh on-chain deposit address, which
        // the wallet claims automatically.
        address = (await rails.createReceiveRequest("bitcoin")).destination;
      }
      if (mode === "out" && via === "btc") {
        refundAddr = (await rails.createReceiveRequest("bitcoin")).destination;
      }
      const ex = await createSwap({
        partner: chosen.partner,
        fromCurrency: mode === "out" ? "btc" : fromCoin.code,
        fromNetwork: mode === "out" ? via : fromCoin.network,
        toCurrency: toCoin.code,
        toNetwork: toCoin.network,
        amount: amountNum,
        fixed: chosen.fixed,
        rateId: chosen.fixed ? chosen.rateId : "",
        address,
        extraId: toCoin.hasExtraId ? extraId.trim() : "",
        refund: refundAddr,
        refundExtraId:
          mode !== "out" && fromCoin.hasExtraId ? refundExtraId.trim() : "",
        routingType: routing,
      });
      exchange = ex;
      if (flavor === "card") {
        setCardAddress(username, saveCard ? destination : null);
      }
      // Keep the order out of Recent swaps until it is really started:
      // in-wallet swaps only after payment is sent, external deposit swaps
      // once the deposit screen is shown.
      pendingHistory = {
        id: ex.id,
        mode: flavor === "swap" ? mode : flavor,
        from: label(fromCoin),
        to: label(toCoin),
        fromAmount: ex.from.amount || amountNum,
        toAmount: ex.to.amount || chosen.toAmount,
        destination: mode === "in" ? "This wallet" : address,
        status: ex.status,
        createdAt: ex.createdAt || new Date().toISOString(),
      };
      if (mode !== "out") rememberSwap();

      if (mode === "out") {
        const deposit = ex.from.address;
        const expectSats = preciseBtcToSats(
          ex.from.preciseAmount || ex.from.amount || amountNum,
        );
        prepared =
          via === "ln"
            ? await rails.prepareSend(deposit)
            : await rails.prepareSend(deposit, expectSats);
        // Never pay more than the agreed amount, whatever the invoice says.
        if (prepared.amountSat > Math.ceil(expectSats * 1.01) + 10) {
          prepared = null;
          throw new Error(
            "The exchange asked for more than agreed, so nothing was sent. Try again.",
          );
        }
        if (prepared.amountSat + prepared.feeSat > Number($sparkBalance || 0)) {
          prepared = null;
          throw new Error("Not enough balance to cover the amount and fee.");
        }
        view = "review";
      } else {
        view = "status";
        startPolling();
      }
    } catch (e) {
      actionError = readError(e);
    } finally {
      busy = false;
    }
  }

  async function payNow() {
    if (!prepared || !exchange || paid) return;
    busy = true;
    actionError = "";
    try {
      const rails = await import("$lib/rails");
      await rails.sendPayment(prepared);
      paid = true;
      rememberSwap();
      view = "status";
      startPolling();
    } catch (e) {
      actionError = readError(e);
    } finally {
      busy = false;
    }
  }

  function rememberSwap() {
    if (!pendingHistory || !exchange) return;
    if (!shouldListSwap(mode, paid)) return;
    saveHistory(username, { ...pendingHistory, status: exchange.status });
    history = getHistory(username);
    pendingHistory = null;
  }

  function stopPolling() {
    pollRun++;
    clearTimeout(pollTimer);
    pollTimer = undefined;
  }

  function startPolling() {
    stopPolling();
    const run = pollRun;
    pollStartedAt = Date.now();
    const tick = async () => {
      if (run !== pollRun || !exchange) return;
      try {
        const next = await swapStatus(exchange.id);
        if (run !== pollRun) return;
        exchange = next;
        updateHistoryStatus(username, next.id, next.status);
        history = getHistory(username);
        if (STOP_POLLING.has(next.status)) return;
      } catch {
        // Keep the last known status and try again on the next tick.
      }
      if (run !== pollRun) return;
      pollTimer = setTimeout(tick, pollDelayMs(Date.now() - pollStartedAt));
    };
    // Refresh right away, then keep refreshing on the schedule above.
    void tick();
  }

  async function openHistory(item: SwapHistoryItem) {
    busy = true;
    actionError = "";
    try {
      exchange = await swapStatus(item.id);
      mode = item.mode === "in" ? "in" : item.mode === "any" ? "any" : "out";
      paid = true;
      // Store the latest status even when the swap already finished.
      updateHistoryStatus(username, exchange.id, exchange.status);
      history = getHistory(username);
      view = "status";
      if (!STOP_POLLING.has(exchange.status)) startPolling();
    } catch (e) {
      actionError = readError(e);
    } finally {
      busy = false;
    }
  }

  const title = $derived(
    flavor === "card"
      ? "Send to DGEN Card"
      : flavor === "private"
        ? "Private Send"
        : mode === "in"
          ? "Swap into DGEN"
          : mode === "any"
            ? "Swap 2,500+ coins"
            : "Swap from DGEN",
  );

  const fmt = (n: number, d = 8) =>
    Number.isFinite(n) ? Number(n.toFixed(d)).toString() : "0";
</script>

<div
  class="swap-page flex flex-col w-full max-w-xl mx-auto p-4"
  data-testid="swap-page"
>
  <div class="swap-head flex items-center gap-2 mb-4">
    <button
      class="btn btn-circle btn-ghost"
      onclick={() => {
        if (view === "home") back();
        else {
          stopPolling();
          view = "home";
          void refreshRecent();
        }
      }}
      aria-label="Go back"
    >
      <iconify-icon icon="ph:arrow-left-bold" width="24"></iconify-icon>
    </button>
    <h1 class="swap-title flex-1 min-w-0 text-2xl font-bold">
      {view === "home" ? "Swap" : title}
    </h1>
    <button
      class="btn btn-circle btn-ghost"
      aria-label="How swaps work"
      onclick={() => (showInfo = true)}
    >
      <iconify-icon icon="ph:info-bold" width="20"></iconify-icon>
    </button>
  </div>

  {#if listError}
    <div class="alert alert-warning mb-4" role="alert">{listError}</div>
  {/if}
  {#if actionError}
    <div class="alert alert-error mb-4" role="alert" data-testid="swap-error">
      {actionError}
    </div>
  {/if}

  {#if view === "home"}
    <div class="grid grid-cols-2 gap-3 mb-4">
      <button
        class="glass rounded-2xl p-4 text-left border border-dgen-aqua/40 hover:border-dgen-aqua transition"
        data-testid="swap-card-button"
        disabled={!currencies.length}
        onclick={() => start("out", "card")}
      >
        <iconify-icon
          icon="ph:credit-card-bold"
          width="26"
          class="text-dgen-aqua"
        ></iconify-icon>
        <div class="font-bold mt-2">Send to DGEN Card</div>
        <div class="text-xs opacity-70">BTC to USDC on Solana</div>
      </button>
      <button
        class="glass rounded-2xl p-4 text-left border border-dgen-purple/40 hover:border-dgen-purple transition"
        data-testid="swap-private-button"
        disabled={!currencies.length}
        onclick={() => start("out", "private")}
      >
        <iconify-icon
          icon="ph:shield-check-bold"
          width="26"
          class="text-dgen-purple"
        ></iconify-icon>
        <div class="font-bold mt-2">Private Send</div>
        <div class="text-xs opacity-70">Pay in 2,500+ coins, no account</div>
      </button>
    </div>

    <div class="glass rounded-2xl p-2 flex flex-col gap-1 mb-6">
      <button
        class="flex items-center gap-3 p-3 rounded-xl hover:bg-white/10 text-left"
        disabled={!currencies.length}
        onclick={() => start("out")}
      >
        <iconify-icon icon="ph:arrow-up-right-bold" width="22"></iconify-icon>
        <span class="flex flex-col"
          ><span class="font-semibold">Swap BTC to another coin</span><span
            class="text-xs opacity-70">Paid from your DGEN balance</span
          ></span
        >
      </button>
      <button
        class="flex items-center gap-3 p-3 rounded-xl hover:bg-white/10 text-left"
        disabled={!currencies.length}
        onclick={() => start("in")}
      >
        <iconify-icon icon="ph:arrow-down-left-bold" width="22"></iconify-icon>
        <span class="flex flex-col"
          ><span class="font-semibold">Swap another coin into BTC</span><span
            class="text-xs opacity-70">Arrives in this wallet</span
          ></span
        >
      </button>
      <button
        class="flex items-center gap-3 p-3 rounded-xl hover:bg-white/10 text-left"
        disabled={!currencies.length}
        onclick={() => start("any")}
      >
        <iconify-icon icon="ph:arrows-left-right-bold" width="22"
        ></iconify-icon>
        <span class="flex flex-col"
          ><span class="font-semibold">Swap 2,500+ coins</span><span
            class="text-xs opacity-70">Across 200+ blockchains</span
          ></span
        >
      </button>
    </div>

    {#if !currencies.length && !listError}
      <div class="text-center opacity-70 py-4" aria-live="polite">
        <span class="loading loading-spinner loading-sm"></span> Loading coins
      </div>
    {/if}

    {#if history.length}
      <h2 class="font-semibold mb-2 opacity-80">Recent swaps on this device</h2>
      <ul class="flex flex-col gap-2" data-testid="swap-history">
        {#each history.slice(0, 10) as h (h.id)}
          <li>
            <button
              class="glass w-full rounded-xl p-3 text-left flex justify-between gap-2"
              onclick={() => openHistory(h)}
            >
              <span class="min-w-0">
                <span class="block font-semibold truncate"
                  >{h.from.split(" ")[0]} → {h.to.split(" ")[0]}</span
                >
                <span class="block text-xs opacity-70 truncate"
                  >{new Date(h.createdAt).toLocaleString()} · {h.id}</span
                >
              </span>
              <span class="text-xs opacity-80 shrink-0"
                >{STATUS_TEXT[h.status] || h.status}</span
              >
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  {:else if view === "form"}
    <div class="flex flex-col gap-4">
      {#if flavor === "private"}
        <p class="text-sm opacity-80">
          Pay someone straight from your DGEN balance in the coin they want.
          They only need an address. No account or sign-up for either of you.
        </p>
      {:else if flavor === "card"}
        <p class="text-sm opacity-80">
          Turn BTC from your wallet into USDC on Solana and send it to your DGEN
          Card's USDC (Solana) deposit address.
        </p>
      {/if}

      <!-- From -->
      <div class="glass rounded-2xl p-4">
        <div class="text-xs opacity-70 mb-1">You send</div>
        <div class="swap-amount-row flex gap-2 items-center">
          <input
            class="input input-bordered flex-1 min-w-0 bg-black/40 text-lg"
            inputmode="decimal"
            placeholder="0.0"
            aria-label="Amount to send"
            data-testid="swap-amount"
            bind:value={amount}
          />
          {#if mode === "out"}
            <span class="btn btn-ghost no-animation pointer-events-none"
              >BTC</span
            >
          {:else}
            <button
              class="btn btn-outline"
              data-testid="swap-from-coin"
              onclick={() => (picking = "from")}
              >{fromCoin ? fromCoin.code.toUpperCase() : "Choose"}</button
            >
          {/if}
        </div>
        {#if mode === "out"}
          <div class="flex justify-between text-xs opacity-70 mt-2">
            <span
              >{amountSats.toLocaleString()} sats{fiatValue
                ? ` ≈ ${fiatValue.toFixed(2)} ${currency}`
                : ""}</span
            >
            <button class="link" onclick={setMax}
              >Max ({Number($sparkBalance || 0).toLocaleString()} sats)</button
            >
          </div>
          {#if !balanceOk}
            <div class="text-error text-xs mt-1">More than your balance</div>
          {/if}
        {:else if fromCoin}
          <div class="text-xs opacity-70 mt-2">{label(fromCoin)}</div>
        {/if}
      </div>

      <!-- To -->
      <div class="glass rounded-2xl p-4">
        <div class="text-xs opacity-70 mb-1">
          {flavor === "private" ? "They receive" : "You receive"} (estimate)
        </div>
        <div class="swap-amount-row flex gap-2 items-center">
          <div
            class="flex-1 min-w-0 text-lg font-semibold"
            data-testid="swap-receive"
          >
            {#if quoting}
              <span class="loading loading-dots loading-sm"></span>
            {:else if chosen}
              {fmt(chosen.toAmount)}
            {:else}
              <span class="opacity-50">—</span>
            {/if}
          </div>
          {#if mode === "in" || flavor === "card"}
            <span class="btn btn-ghost no-animation pointer-events-none"
              >{toCoin ? toCoin.code.toUpperCase() : ""}</span
            >
          {:else}
            <button
              class="btn btn-outline"
              data-testid="swap-to-coin"
              onclick={() => (picking = "to")}
              >{toCoin ? toCoin.code.toUpperCase() : "Choose"}</button
            >
          {/if}
        </div>
        {#if toCoin}
          <div class="text-xs opacity-70 mt-2">{label(toCoin)}</div>
        {/if}
        {#if chosen}
          <div class="text-xs opacity-70 mt-1">
            {chosen.fixed
              ? "Locked rate"
              : "Market rate, final amount can vary slightly"}
            {chosen.duration ? ` · about ${chosen.duration} min` : ""}
            {mode === "out"
              ? ` · via ${via === "ln" ? "Lightning" : "Bitcoin network"}`
              : ""}
          </div>
        {/if}
        {#if chosen && fromCoin && toCoin}
          <div class="text-xs opacity-70 mt-1" data-testid="swap-rate-line">
            {rateLine(
              chosen,
              mode === "out" ? "btc" : fromCoin.code,
              mode === "in" ? "btc" : toCoin.code,
              amountNum,
            )}
          </div>
        {/if}
        {#if hasFixed && !(chosen?.fixed && usable(quotes, amountNum)[0]?.fixed)}
          <label class="label cursor-pointer justify-start gap-2 mt-1 p-0">
            <input
              type="checkbox"
              class="checkbox checkbox-xs swap-switch"
              bind:checked={lockRate}
            />
            <span class="text-xs">Lock the rate (may give a little less)</span>
          </label>
        {/if}
        {#if privateAvailable && flavor !== "card"}
          <label class="label cursor-pointer justify-start gap-2 mt-1 p-0">
            <input
              type="checkbox"
              class="checkbox checkbox-xs swap-switch"
              data-testid="swap-private-toggle"
              bind:checked={privateRoute}
            />
            <span class="text-xs"
              >Private route: no public on-chain link between the payment and
              the payout (fewer partners, rate may be lower)</span
            >
          </label>
        {:else if flavor === "private" && toCoin && !privateAvailable}
          <div class="text-xs text-warning mt-1">
            {toCoin.code.toUpperCase()} on {toCoin.networkName} has no private route,
            so this uses a regular route. Pick another coin or network for a private
            one.
          </div>
        {/if}
        {#if quoteError}
          <div class="text-warning text-xs mt-2" data-testid="swap-quote-error">
            {quoteError}
          </div>
        {/if}
      </div>

      {#if mode !== "in" && toCoin}
        <div class="glass rounded-2xl p-4 flex flex-col gap-2">
          <label class="text-xs opacity-70" for="swap-dest"
            >{flavor === "card"
              ? "DGEN Card USDC (Solana) deposit address"
              : flavor === "private"
                ? isLightningCoin(toCoin)
                  ? "Recipient's Lightning invoice (lnbc...)"
                  : `Recipient's ${label(toCoin)} address`
                : isLightningCoin(toCoin)
                  ? "Your Lightning invoice (lnbc...)"
                  : `Your ${label(toCoin)} address`}</label
          >
          <input
            id="swap-dest"
            class="input input-bordered w-full bg-black/40 font-mono text-sm"
            autocomplete="off"
            spellcheck="false"
            data-testid="swap-destination"
            bind:value={destination}
          />
          {#if destination && !destOk}
            <div
              class="text-error text-xs"
              data-testid="swap-destination-error"
            >
              {#if isLightningCoin(toCoin)}
                {isLightningAddress(destination)
                  ? "Lightning Addresses (name@domain) are not supported here. Paste a Lightning invoice that starts with lnbc."
                  : "Paste a Lightning invoice that starts with lnbc."}
              {:else}
                This is not a valid {label(toCoin)} address
              {/if}
            </div>
          {:else if isLightningCoin(toCoin) && !destination}
            <div class="text-xs opacity-60" data-testid="swap-destination-hint">
              Paste a Lightning invoice from the receiving wallet. It starts
              with lnbc. Lightning Addresses (name@domain) do not work here.
            </div>
          {/if}
          {#if flavor === "card"}
            <label class="label cursor-pointer justify-start gap-2 p-0">
              <input
                type="checkbox"
                class="checkbox checkbox-xs"
                bind:checked={saveCard}
              />
              <span class="text-xs"
                >Remember this card address on this device</span
              >
            </label>
          {/if}
          {#if toCoin.hasExtraId}
            <label class="text-xs opacity-70" for="swap-memo"
              >{toCoin.extraIdName || "Memo"} (only if the receiving wallet or exchange
              asks for one)</label
            >
            <input
              id="swap-memo"
              class="input input-bordered w-full bg-black/40 text-sm"
              bind:value={extraId}
            />
          {/if}
        </div>
      {/if}

      {#if mode !== "out" && fromCoin}
        <div class="glass rounded-2xl p-4 flex flex-col gap-2">
          <label class="text-xs opacity-70" for="swap-refund"
            >{isLightningCoin(fromCoin)
              ? "Refund Lightning invoice (lnbc...)"
              : `Refund address for ${label(fromCoin)}`}{chosen?.needsRefund
              ? " (required)"
              : " (recommended)"}</label
          >
          <input
            id="swap-refund"
            class="input input-bordered w-full bg-black/40 font-mono text-sm"
            autocomplete="off"
            spellcheck="false"
            bind:value={refund}
          />
          <div class="text-xs opacity-60">
            If the swap fails, your coins go back here. Usually the address you
            send from.
          </div>
          {#if refund && !addressOk(refund, fromCoin)}
            <div class="text-error text-xs">
              Not a valid {label(fromCoin)} address
            </div>
          {/if}
          {#if fromCoin.hasExtraId}
            <label class="text-xs opacity-70" for="swap-refund-memo"
              >Refund {fromCoin.extraIdName || "memo"} (only if your refund wallet
              needs one)</label
            >
            <input
              id="swap-refund-memo"
              class="input input-bordered w-full bg-black/40 text-sm"
              bind:value={refundExtraId}
            />
          {/if}
        </div>
      {/if}

      {#if refundNeededHint}
        <div
          class="text-warning text-sm text-center"
          role="status"
          data-testid="swap-refund-hint"
        >
          Continue is off until you add the required refund address for
          {label(fromCoin)} in the field above.
        </div>
      {/if}
      <button
        class="swap-primary btn bg-dgen-aqua text-black hover:bg-dgen-aqua/80 border-0 rounded-xl h-14 text-base font-bold mt-1"
        data-testid="swap-continue"
        disabled={!canReview || busy}
        onclick={review}
      >
        {#if busy}<span class="loading loading-spinner"></span>{/if}
        Continue
      </button>
    </div>
  {:else if view === "review" && exchange && prepared}
    <div
      class="glass rounded-2xl p-4 flex flex-col gap-3"
      data-testid="swap-review"
    >
      <div class="flex justify-between">
        <span class="opacity-70">You pay</span>
        <span class="font-semibold"
          >{prepared.amountSat.toLocaleString()} sats</span
        >
      </div>
      <div class="flex justify-between">
        <span class="opacity-70">Network fee</span>
        <span>{prepared.feeSat.toLocaleString()} sats</span>
      </div>
      <div class="flex justify-between">
        <span class="opacity-70"
          >{flavor === "private" ? "They get" : "You get"}</span
        >
        <span class="font-semibold"
          >{fmt(exchange.to.amount || chosen?.toAmount || 0)}
          {exchange.to.code.toUpperCase()}</span
        >
      </div>
      <div class="flex flex-col">
        <span class="opacity-70 text-sm">Sent to</span>
        <span class="font-mono text-xs break-all">{exchange.to.address}</span>
      </div>
      <div class="text-xs opacity-60">Swap ID {exchange.id}</div>
      <button
        class="swap-primary btn bg-dgen-aqua text-black hover:bg-dgen-aqua/80 border-0 rounded-xl h-14 text-base font-bold"
        data-testid="swap-confirm"
        disabled={busy || paid}
        onclick={payNow}
      >
        {#if busy}<span class="loading loading-spinner"></span>{/if}
        Confirm and send
      </button>
      <button class="btn btn-ghost" onclick={() => (view = "form")}
        >Cancel</button
      >
    </div>
  {:else if view === "status" && exchange}
    <div
      class="glass rounded-2xl p-4 flex flex-col gap-3"
      data-testid="swap-status"
    >
      <div class="text-center">
        <div class="text-xs opacity-70">Status</div>
        <div class="text-xl font-bold" aria-live="polite">
          {STATUS_TEXT[exchange.status] || exchange.status}
        </div>
        {#if !exchange.final}
          <span class="loading loading-dots loading-sm mt-1"></span>
        {/if}
      </div>

      {#if mode !== "out" && exchange.status === "waiting"}
        <p class="text-sm">
          Send exactly <b
            >{exchange.from.preciseAmount || fmt(exchange.from.amount)}
            {label(exchange.from)}</b
          >
          to this address from your other wallet:
        </p>
        <Qr text={exchange.from.address} />
        <button
          class="font-mono text-xs break-all text-left glass rounded-lg p-2"
          onclick={() => copy(exchange!.from.address)}
          data-testid="swap-deposit-address">{exchange.from.address}</button
        >
        {#if exchange.from.extraId}
          <p class="text-sm text-warning">
            Also enter this memo or you may lose the payment:
          </p>
          <button
            class="font-mono text-sm glass rounded-lg p-2"
            onclick={() => copy(exchange!.from.extraId)}
            >{exchange.from.extraId}</button
          >
        {/if}
        {#if exchange.expiresAt}
          <p class="text-xs opacity-60">
            Send before {new Date(exchange.expiresAt).toLocaleTimeString()}
          </p>
        {/if}
      {/if}

      {#if exchange.warnings?.from || exchange.warnings?.to}
        <div class="alert alert-warning text-sm" role="alert">
          {exchange.warnings.from}
          {exchange.warnings.to}
        </div>
      {/if}
      {#if exchange.routingType === "private"}
        <div class="text-xs opacity-70">Private route</div>
      {/if}
      <div class="flex justify-between text-sm">
        <span class="opacity-70">Sending</span>
        <span
          >{fmt(exchange.from.amount)} {exchange.from.code.toUpperCase()}</span
        >
      </div>
      <div class="flex justify-between text-sm">
        <span class="opacity-70">Receiving</span>
        <span>{fmt(exchange.to.amount)} {exchange.to.code.toUpperCase()}</span>
      </div>
      {#if exchange.explorer.toTx}
        <a
          class="link text-sm"
          href={exchange.explorer.toTx}
          target="_blank"
          rel="noopener noreferrer">View delivery transaction</a
        >
      {/if}
      <button
        class="text-xs opacity-70 text-left"
        onclick={() => copy(exchange!.id)}
        >Swap ID {exchange.id} (tap to copy, keep it for support)</button
      >
      <button
        class="btn btn-ghost"
        onclick={() => {
          stopPolling();
          view = "home";
          void refreshRecent();
        }}>Done</button
      >
    </div>
  {/if}
</div>

{#if picking}
  <CoinPicker
    {currencies}
    side={picking}
    title={picking === "from" ? "You send" : "You receive"}
    onpick={pick}
    onclose={() => (picking = null)}
  />
{/if}

{#if showInfo}
  <div
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/70"
    transition:fade={{ duration: 120 }}
  >
    <div
      class="max-w-md w-full mx-4 rounded-2xl bg-neutral-900 border border-white/20 p-5 text-sm"
    >
      <h3 class="font-bold text-dgen-aqua mb-3">Before you swap</h3>
      <ul class="list-disc list-inside space-y-2 opacity-90">
        <li>
          Swaps are carried out by independent exchange partners at the best
          rate we find.
        </li>
        <li>
          Double-check every address. Crypto sent to a wrong address cannot be
          recovered.
        </li>
        <li>Keep your Swap ID until the swap says Done. Support needs it.</li>
        <li>
          Market rates can move a little before delivery. Lock the rate when
          offered if you need an exact amount.
        </li>
        <li class="text-yellow-400">
          Do not use mixers or coinjoins with any transaction involving DGEN.
        </li>
      </ul>
      <button
        class="mt-4 w-full py-2 rounded-xl bg-dgen-aqua text-black font-bold"
        onclick={() => (showInfo = false)}>I understand</button
      >
    </div>
  </div>
{/if}

<style>
  /* Leave room under the last control so the floating chat button never
     covers the address field or the Continue button when scrolled down. */
  .swap-page {
    padding-bottom: calc(13rem + env(safe-area-inset-bottom, 0px));
  }

  /* The global .btn is full width (btn-block) and does not shrink, so the
     info button took the whole header row, pushed the page wider than the
     phone screen and squeezed the title onto several lines. The coin
     buttons beside the amounts did the same to the amount box. Keep these
     buttons at their natural size. */
  .swap-head > .btn {
    width: 3rem;
    height: 3rem;
    min-height: 3rem;
    flex: 0 0 auto;
  }
  .swap-title {
    line-height: 1.2;
    overflow-wrap: anywhere;
  }
  @media (max-width: 380px) {
    .swap-title {
      font-size: 1.35rem;
    }
  }
  .swap-amount-row > .btn {
    width: auto;
    min-width: 5.5rem;
    flex: 0 0 auto;
    padding-left: 1rem;
    padding-right: 1rem;
  }
  .swap-amount-row > input {
    flex: 1 1 0%;
    min-width: 0;
    width: auto;
  }

  /* daisyUI paints disabled buttons grey with faint text, which made
     Continue almost invisible on the dark background. Keep the aqua
     colour, softened, with clearly readable dark text. */
  .swap-primary:disabled,
  .swap-primary[disabled] {
    background-color: rgba(116, 235, 213, 0.38) !important;
    color: rgba(6, 20, 18, 0.85) !important;
    opacity: 1 !important;
    border-color: transparent !important;
  }

  /* "Lock the rate" and "Private route" are checkboxes drawn as small
     switches. In the off state the thumb and border were nearly invisible
     on the dark card, so draw a clear track, border and light thumb. */
  .swap-switch {
    appearance: none;
    -webkit-appearance: none;
    width: 2rem;
    height: 1.125rem;
    min-height: 0;
    min-width: 0;
    border-radius: 9999px;
    border: 1.5px solid rgba(255, 255, 255, 0.55);
    background-color: rgba(255, 255, 255, 0.14);
    position: relative;
    flex: 0 0 auto;
    cursor: pointer;
    transition:
      background-color 0.15s,
      border-color 0.15s;
  }
  .swap-switch::before {
    content: "";
    position: absolute;
    top: 50%;
    left: 2px;
    width: 0.75rem;
    height: 0.75rem;
    border-radius: 9999px;
    background-color: #f4f7fb;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
    transform: translateY(-50%);
    transition: left 0.15s;
  }
  .swap-switch:checked {
    background-color: #74ebd5;
    border-color: #74ebd5;
  }
  .swap-switch:checked::before {
    left: calc(100% - 0.75rem - 2px);
    background-color: #06201b;
  }
  .swap-switch:focus-visible {
    outline: 2px solid #74ebd5;
    outline-offset: 2px;
  }
</style>
