<script lang="ts">
  import { onMount } from "svelte";
  import {
    getStableBalanceSettings,
    setStableBalanceEnabled,
    refundPendingConversions,
    summarizeMultiRailBalances,
    allPayments,
    selectStableBalanceHistory,
    formatHistoryTime,
    type StableBalanceHistoryEntry,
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
  let statusError = $state<string | null>(null);
  let history = $state<StableBalanceHistoryEntry[]>([]);
  let historyLoaded = $state(false);
  // The change the user asked for, waiting for an explicit Confirm or Cancel.
  let pendingChange = $state<boolean | null>(null);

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
      const settings = await getStableBalanceSettings();
      enabled = settings.enabled;
      setStableBalanceEnabledStore(settings.enabled);
    } catch (e) {
      statusError = (e as Error)?.message || "Could not load USDB setting";
    } finally {
      loading = false;
    }
  });

  // Toggling never applies the change right away. It opens an inline
  // confirmation so the user sees what will be converted first.
  function requestToggle(next: boolean) {
    if (saving || !$sparkAvailable) return;
    statusError = null;
    pendingChange = next === enabled ? null : next;
  }

  function cancelToggle() {
    pendingChange = null;
  }

  async function confirmToggle() {
    if (pendingChange === null || saving || !$sparkAvailable) return;
    const next = pendingChange;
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
      pendingChange = null;
    }
  }

  async function loadHistory() {
    if (!$sparkAvailable) return;
    try {
      const payments = await allPayments(100);
      history = selectStableBalanceHistory(payments, 10);
    } catch {
      history = [];
    } finally {
      historyLoaded = true;
    }
  }

  $effect(() => {
    if ($sparkAvailable && !historyLoaded) void loadHistory();
  });

  async function handleCheckRefunds() {
    if (refunding || !$sparkAvailable) return;
    refunding = true;
    statusError = null;
    try {
      const res = await refundPendingConversions();
      setStableBalanceConversionError(null);
      await refreshBalances();
      await loadHistory();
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
      <p
        class="text-xs md:text-sm text-white/75 mt-1.5 leading-relaxed"
        data-testid="stable-balance-description"
      >
        Hold your balance in USDB, a US dollar stablecoin issued by a third
        party on Spark. It is not cash or a bank deposit, it is not CDIC or FDIC
        insured, and it can lose value.
      </p>
      <p
        class="text-xs md:text-sm text-white/75 mt-1 leading-relaxed"
        data-testid="stable-balance-issuer-disclosure"
      >
        The issuer can freeze or block an address. USDB cannot be cashed out for
        US dollars directly in this wallet.
      </p>
      <p class="text-xs md:text-sm text-white/60 mt-1 leading-relaxed">
        When turned on, incoming Bitcoin payments above the minimum convert
        automatically to USD balance (USDB), and outgoing Bitcoin or Lightning
        payments convert back automatically.
      </p>
    </div>

    <label
      class="flex items-center gap-2 cursor-pointer flex-shrink-0 pt-0.5"
      aria-label="Enable USD Stable Balance (USDB)"
    >
      <input
        type="checkbox"
        class="usdb-switch"
        data-testid="stable-balance-toggle"
        checked={pendingChange ?? enabled}
        disabled={loading || saving || !$sparkAvailable}
        onchange={(e) => requestToggle(e.currentTarget.checked)}
      />
    </label>
  </div>

  {#if pendingChange !== null}
    <div
      class="rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-3 text-xs md:text-sm text-white/90 space-y-3"
      role="alertdialog"
      aria-live="polite"
      data-testid="stable-balance-confirm"
    >
      <p class="leading-relaxed">
        {pendingChange
          ? "Turning this on converts your Bitcoin above the minimum to USDB now. Conversions have a fee and up to 0.5% slippage."
          : "Turning this off converts your USDB back to Bitcoin."}
      </p>
      <div class="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          class="btn btn-sm btn-success flex-1"
          disabled={saving || !$sparkAvailable}
          onclick={confirmToggle}
          data-testid="stable-balance-confirm-yes"
        >
          {saving ? "Saving..." : "Confirm"}
        </button>
        <button
          type="button"
          class="btn btn-sm btn-outline border-white/30 text-white/90 flex-1"
          disabled={saving}
          onclick={cancelToggle}
          data-testid="stable-balance-confirm-no"
        >
          Cancel
        </button>
      </div>
    </div>
  {/if}

  <div
    class="rounded-xl bg-black/25 border border-white/10 p-3 text-xs text-white/70 space-y-1"
  >
    <div class="flex items-center justify-between gap-2">
      <span>Minimum conversion amount</span>
      <span class="font-semibold text-white/90"> About $0.80 USD </span>
    </div>
    <div class="flex items-start justify-between gap-2">
      <span>Conversion slippage</span>
      <span
        class="font-semibold text-white/90 text-right"
        data-testid="stable-balance-slippage"
      >
        Up to 0.5%
        <span class="block font-normal text-white/60"
          >Small conversions cost more because fees have a fixed minimum.</span
        >
      </span>
    </div>
    {#if usdbSummary}
      <div
        class="flex items-center justify-between gap-2 pt-1 border-t border-white/10"
      >
        <span>Current USD balance (USDB)</span>
        <span class="font-bold text-emerald-400">
          ${usdbSummary.amountUsd.toFixed(2)} USD ({usdbSummary.formattedBalance}
          USDB)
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

  <div
    class="rounded-xl border border-white/10 bg-black/20 p-2.5 text-xs text-white/75 space-y-1.5"
    data-testid="stable-balance-history"
  >
    <p class="font-semibold text-white/90">Conversion history</p>
    {#if history.length === 0}
      <p class="text-white/60">No USDB conversions yet.</p>
    {:else}
      <ul class="space-y-1">
        {#each history as item (item.id)}
          <li class="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
            <span class="min-w-0 break-words">{item.summary}</span>
            <span class="text-white/60">
              {item.status}{item.feeLabel
                ? ", fee " + item.feeLabel
                : ""}{formatHistoryTime(item.timestamp)
                ? ", " + formatHistoryTime(item.timestamp)
                : ""}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  {#if $stableBalanceConversionError || statusError}
    <div
      class="rounded-xl border border-amber-400/40 bg-amber-500/10 p-2.5 text-xs text-amber-200 space-y-2"
      role="alert"
    >
      <p>{statusError || $stableBalanceConversionError}</p>
    </div>
  {/if}

  <div
    class="text-xs text-white/75 space-y-1.5"
    data-testid="stable-balance-refunds"
  >
    <p>Having trouble with a conversion? Check pending refunds</p>
    <button
      type="button"
      class="btn btn-xs btn-outline border-white/30 text-white/90"
      disabled={refunding || !$sparkAvailable}
      onclick={handleCheckRefunds}
      data-testid="stable-balance-refunds-btn"
    >
      {refunding ? "Checking..." : "Check pending refunds"}
    </button>
  </div>
</div>

<style>
  /* The global input styles (input-lg, w-full) turned the DaisyUI toggle into
     a tall 50x64 box. Draw it as a fixed horizontal pill switch instead,
     matching the small switches on Swap. */
  .usdb-switch {
    appearance: none;
    -webkit-appearance: none;
    width: 44px !important;
    min-width: 44px !important;
    max-width: 44px !important;
    height: 24px !important;
    min-height: 24px !important;
    max-height: 24px !important;
    padding: 0 !important;
    margin: 0;
    border-radius: 9999px !important;
    border: 1.5px solid rgba(255, 255, 255, 0.55);
    background-color: rgba(255, 255, 255, 0.14);
    background-image: none !important;
    box-shadow: none;
    position: relative;
    flex: 0 0 auto;
    align-self: center;
    cursor: pointer;
    transition:
      background-color 0.15s,
      border-color 0.15s;
  }
  .usdb-switch::before {
    content: "";
    position: absolute;
    top: 50%;
    left: 3px;
    width: 16px;
    height: 16px;
    border-radius: 9999px;
    background-color: #f4f7fb;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
    transform: translateY(-50%);
    transition: left 0.15s;
  }
  .usdb-switch:checked {
    background-color: #74ebd5;
    border-color: #74ebd5;
  }
  .usdb-switch:checked::before {
    left: calc(100% - 16px - 3px);
    background-color: #06201b;
  }
  .usdb-switch:focus-visible {
    outline: 2px solid #74ebd5;
    outline-offset: 2px;
  }
  .usdb-switch:disabled {
    opacity: 0.6;
    cursor: default;
  }
</style>
