<script lang="ts">
  import { onMount } from "svelte";
  import {
    getStableBalanceSettings,
    setStableBalanceEnabled,
    fetchUsdbConversionLimits,
    refundPendingConversions,
    summarizeMultiRailBalances,
  } from "$lib/rails";
  import {
    sparkAvailable,
    sparkTokenBalances,
    stableBalanceEnabled,
    stableBalanceConversionError,
    setStableBalanceEnabledStore,
    setStableBalanceConversionError,
    refreshBalances,
  } from "$lib/stores/rails";
  import { success, fail } from "$lib/utils";

  let loading = $state(true);
  let saving = $state(false);
  let refunding = $state(false);
  let enabled = $state(false);
  let minFromSats = $state<number | undefined>(undefined);
  let statusError = $state<string | null>(null);

  let usdbSummary = $derived(
    summarizeMultiRailBalances({
      sparkSats: 0,
      sparkTokens: $sparkTokenBalances ?? [],
    }).usdb,
  );

  onMount(async () => {
    if ($stableBalanceEnabled !== null) {
      enabled = $stableBalanceEnabled;
    }
    try {
      const [settings, limits] = await Promise.all([
        getStableBalanceSettings(),
        fetchUsdbConversionLimits(),
      ]);
      enabled = settings.enabled;
      setStableBalanceEnabledStore(settings.enabled);
      minFromSats = limits.minFromSats;
    } catch (e) {
      statusError = (e as Error)?.message || "Could not load USDB setting";
    } finally {
      loading = false;
    }
  });

  async function handleToggle(next: boolean) {
    if (saving || !$sparkAvailable) return;
    saving = true;
    statusError = null;
    try {
      const res = await setStableBalanceEnabled(next);
      enabled = res.enabled;
      setStableBalanceEnabledStore(res.enabled);
      await refreshBalances();
      success(
        res.enabled
          ? "USD Stable Balance (USDB) is now on."
          : "USD Stable Balance (USDB) is now off.",
      );
    } catch (e) {
      const msg =
        (e as Error)?.message || "Could not update USD Stable Balance setting";
      statusError = msg;
      fail(msg);
    } finally {
      saving = false;
    }
  }

  async function handleCheckRefunds() {
    if (refunding || !$sparkAvailable) return;
    refunding = true;
    statusError = null;
    try {
      const res = await refundPendingConversions();
      setStableBalanceConversionError(null);
      await refreshBalances();
      if (res.refunded > 0) {
        success(`Recovered ${res.refunded} pending conversion(s).`);
      } else if (res.failed > 0) {
        fail(
          `Could not recover ${res.failed} conversion(s). Please try again shortly.`,
        );
      } else {
        success("No stuck conversions found.");
      }
    } catch (e) {
      const msg =
        (e as Error)?.message || "Could not check pending conversions";
      statusError = msg;
      fail(msg);
    } finally {
      refunding = false;
    }
  }
</script>

<div
  class="premium-card backdrop-blur-xl bg-white/5 border border-emerald-400/30 md:border-2 transition-all duration-300 space-y-3"
  data-testid="stable-balance-settings"
>
  <div class="flex items-start justify-between gap-3">
    <div class="min-w-0">
      <div class="flex items-center gap-2 flex-wrap">
        <iconify-icon
          icon="ph:currency-dollar-bold"
          width="20"
          class="text-emerald-400 flex-shrink-0"
        ></iconify-icon>
        <h3 class="font-bold text-sm md:text-base text-white">
          USD Stable Balance (USDB)
        </h3>
        <span
          class="badge badge-xs {enabled
            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
            : 'bg-white/10 text-white/70 border-white/20'}"
        >
          {enabled ? "On" : "Off (opt-in)"}
        </span>
      </div>
      <p class="text-xs md:text-sm text-white/75 mt-1.5 leading-relaxed">
        Hold your balance in <strong>USDB</strong>, a regulated US dollar-pegged
        token on Spark. When turned on, incoming Bitcoin payments above the
        minimum convert automatically to USD balance (USDB), and outgoing
        Bitcoin or Lightning payments convert back automatically.
      </p>
    </div>

    <label
      class="flex items-center gap-2 cursor-pointer flex-shrink-0 pt-0.5"
      aria-label="Enable USD Stable Balance (USDB)"
    >
      <input
        type="checkbox"
        class="toggle toggle-success"
        data-testid="stable-balance-toggle"
        checked={enabled}
        disabled={loading || saving || !$sparkAvailable}
        onchange={(e) => handleToggle(e.currentTarget.checked)}
      />
    </label>
  </div>

  <div
    class="rounded-xl bg-black/25 border border-white/10 p-3 text-xs text-white/70 space-y-1"
  >
    <div class="flex items-center justify-between gap-2">
      <span>Minimum conversion amount</span>
      <span class="font-semibold text-white/90">
        {minFromSats
          ? `~${minFromSats.toLocaleString("en-US")} sats (about $0.80 USD)`
          : "About $0.80 USD"}
      </span>
    </div>
    <div class="flex items-center justify-between gap-2">
      <span>Conversion slippage</span>
      <span class="font-semibold text-white/90"
        >Typically 0.1%+ (capped at 0.5%)</span
      >
    </div>
    {#if usdbSummary}
      <div
        class="flex items-center justify-between gap-2 pt-1 border-t border-white/10"
      >
        <span>Current USD balance (USDB)</span>
        <span class="font-bold text-emerald-400">
          ${usdbSummary.amountUsd.toFixed(2)} ({usdbSummary.formattedBalance} USDB)
        </span>
      </div>
    {/if}
  </div>

  {#if !$sparkAvailable}
    <p class="text-xs text-amber-300/90">
      Wallet is still connecting to Spark. This toggle will unlock as soon as
      connection finishes.
    </p>
  {/if}

  {#if $stableBalanceConversionError || statusError}
    <div
      class="rounded-xl border border-amber-400/40 bg-amber-500/10 p-2.5 text-xs text-amber-200 space-y-2"
      role="alert"
    >
      <p>{statusError || $stableBalanceConversionError}</p>
      <button
        type="button"
        class="btn btn-xs btn-outline border-amber-300/50 text-amber-200 hover:bg-amber-400/20"
        disabled={refunding || !$sparkAvailable}
        onclick={handleCheckRefunds}
      >
        {refunding ? "Checking..." : "Check pending conversions"}
      </button>
    </div>
  {/if}
</div>
