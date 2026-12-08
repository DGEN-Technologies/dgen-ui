<script>
  import { onMount } from "svelte";
  import { t } from "$lib/translations";
  import Numpad from "$comp/Numpad.svelte";
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { rate } from "$lib/store";
  import { loc, fail, focus } from "$lib/utils";
  import { assetBalances } from "$lib/stores/wallet";
  import { ASSET_IDS } from "$lib/assets";
  import {
    isValidAddressFormat,
    normalizeAddressInput,
  } from "$lib/esplora/EsploraClient";

  let { data } = $props();

  let { user } = data;
  const rawAddress = $page.params?.address ?? "";
  let address = normalizeAddressInput(rawAddress);
  let addressError = $derived.by(() => {
    if (!rawAddress || !address) return "Missing destination address";
    if (!isValidAddressFormat(rawAddress)) return "Invalid address format";
    return "";
  });
  let { currency, username } = user;
  let locale = loc(user);

  // Get asset type from query params, make it reactive
  let asset = $state($page.url.searchParams.get("asset") || "lbtc");

  // Parse the address onMount to check if it's a BIP21 URI with embedded amount
  let parsedInput = $state(null);
  let autoAmount = $state(0);
  let isLoadingSDK = $state(true);

  onMount(async () => {
    try {
      if (!rawAddress || addressError) {
        isLoadingSDK = false;
        return;
      }

      // Wait for SDK to be ready
      const { isConnected, parseInput } = await import("$lib/walletService");

      // Poll until SDK is ready (with timeout)
      let attempts = 0;
      const maxAttempts = 50; // 5 seconds max

      while (!isConnected() && attempts < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        attempts++;
      }

      if (!isConnected()) {
        console.warn("[Send Liquid] SDK not ready after timeout");
        isLoadingSDK = false;
        return;
      }

      parsedInput = await parseInput(rawAddress.trim());

      console.log("[Send Liquid] Full parsed input:", parsedInput);
      console.log("[Send Liquid] Parsed input type:", parsedInput?.type);

      // Check if BIP21 has embedded amount
      if (parsedInput && parsedInput.type === "liquidAddress") {
        console.log("[Send Liquid] It's a liquid address");
        console.log("[Send Liquid] Full address object:", parsedInput.address);

        const addr = parsedInput.address;

        // Try different possible amount fields
        const possibleAmount =
          addr?.amountSat ||
          addr?.amount ||
          addr?.payerAmountSat ||
          addr?.receiverAmountSat;
        console.log("[Send Liquid] Possible amount found:", possibleAmount);

        if (possibleAmount) {
          autoAmount =
            typeof possibleAmount === "number"
              ? possibleAmount
              : possibleAmount * 100000000;
          console.log("[Send Liquid] Auto-navigating with amount:", autoAmount);

          // Auto-navigate to confirmation if amount is present
          if (autoAmount > 0) {
            goto(
              `/send/liquid/${encodeURIComponent(rawAddress)}/${autoAmount}?asset=${asset}`,
            );
          }
        } else {
          console.log("[Send Liquid] No embedded amount found in BIP21");
        }
      }
    } catch (e) {
      console.error("[Send Liquid] Failed to parse input:", e);
    } finally {
      isLoadingSDK = false;
    }
  });

  // Get balance from wallet store based on asset type
  let balances = $derived($assetBalances || []);
  let balance = $derived.by(() => {
    if (asset === "usdt") {
      const usdtBal = balances.find((b) => b.assetId === ASSET_IDS.USDT);
      return usdtBal?.balanceSat || 0;
    } else {
      const lbtcBal = balances.find((b) => b.assetId === ASSET_IDS.LBTC);
      return lbtcBal?.balanceSat || 0;
    }
  });

  let amount = $state(0);
  let a = $state(0);
  let submit = $state(),
    fiat = $state();
  $effect(() => ($rate = data.rate));
  $effect(() => (amount = a));
</script>

<div class="container px-4 max-w-xl mx-auto space-y-5 text-center pb-24">
  <!-- Back Button -->
  <div class="flex items-center justify-between mb-4">
    <button
      type="button"
      class="btn btn-ghost btn-sm gap-2"
      onclick={() => window.history.back()}
    >
      <iconify-icon icon="ph:arrow-left-bold" width="20"></iconify-icon>
      Back
    </button>
    <div class="flex-1"></div>
  </div>

  <h1 class="text-3xl md:text-4xl font-semibold mb-2">Send via Liquid</h1>

  <div class="text-xs sm:text-sm text-secondary break-all">{address}</div>
  {#if addressError}
    <div class="text-xs sm:text-sm text-red-400">{addressError}</div>
  {/if}

  {#if isLoadingSDK}
    <!-- Loading State -->
    <div class="flex flex-col items-center gap-4 py-12">
      <div class="loading loading-spinner loading-lg"></div>
      <p class="text-white/60">Initializing wallet...</p>
    </div>
  {:else}
    <!-- Asset Selection Buttons -->
    <div class="flex gap-3 justify-center">
      <button
        type="button"
        class="btn flex-1 max-w-xs {asset === 'lbtc'
          ? 'bg-orange-500 hover:bg-orange-600 text-white border-orange-500'
          : 'btn-outline'}"
        onclick={() => (asset = "lbtc")}
      >
        <iconify-icon icon="cryptocurrency:lbtc" width="24"></iconify-icon>
        L-BTC
      </button>
      <button
        type="button"
        class="btn flex-1 max-w-xs {asset === 'usdt'
          ? 'bg-green-500 hover:bg-green-600 text-white border-green-500'
          : 'btn-outline'}"
        onclick={() => (asset = "usdt")}
      >
        <iconify-icon icon="cryptocurrency:usdt" width="24"></iconify-icon>
        USDT
      </button>
    </div>

    {#if asset === "usdt"}
      <div class="glass border-2 border-green-400/30 rounded-xl p-4 space-y-2">
        <div class="flex items-center justify-center gap-2 text-green-400">
          <span class="text-2xl font-bold">₮</span>
          <span class="text-lg">Tether (USDT) on Liquid Network</span>
        </div>
        <p class="text-sm text-white/60">
          You are sending USDT tokens on the Liquid Network
        </p>
      </div>
    {:else}
      <div class="glass border-2 border-orange-400/30 rounded-xl p-4 space-y-2">
        <div class="flex items-center justify-center gap-2 text-orange-400">
          <iconify-icon icon="cryptocurrency:lbtc" width="24"></iconify-icon>
          <span class="text-lg">Liquid Bitcoin (L-BTC)</span>
        </div>
        <p class="text-sm text-white/60">
          You are sending L-BTC on the Liquid Network
        </p>
      </div>
    {/if}

    <Numpad
      bind:amount={a}
      bind:fiat
      {currency}
      {submit}
      bind:rate={$rate}
      {locale}
      skipBalanceCheck={true}
      isUSDT={asset === "usdt"}
      compactClear
    />

    <div class="dg-liquid-next flex justify-center gap-2">
      <button
        use:focus
        bind:this={submit}
        type="button"
        class="btn !w-auto grow {asset === 'usdt'
          ? 'bg-green-500 hover:bg-green-600 text-white border-green-500'
          : 'bg-orange-500 hover:bg-orange-600 text-white border-orange-500'}"
        disabled={!amount || amount <= 0 || !!addressError}
        onclick={() =>
          goto(
            `/send/liquid/${encodeURIComponent(rawAddress)}/${amount}?asset=${asset}`,
          )}
      >
        {$t("payments.next")}
      </button>
    </div>
  {/if}
</div>

<style>
  /* Keep Next on screen on short desktop windows: it sticks to the bottom
     of the window while the keypad above it scrolls. */
  .dg-liquid-next {
    position: fixed;
    left: 0;
    right: 0;
    margin: 0 auto;
    max-width: 36rem;
    bottom: 0;
    z-index: 20;
    padding: 0.75rem 0;
    background: linear-gradient(
      to top,
      rgba(8, 15, 25, 0.95),
      rgba(8, 15, 25, 0)
    );
  }
</style>
