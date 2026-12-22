<script lang="ts">
  import { fade } from "svelte/transition";
  import {
    normalizeCurrency,
    searchCurrencies,
    type SwapCurrency,
  } from "$lib/swap";

  let {
    currencies = [],
    side = "to",
    title = "Choose a coin",
    onpick,
    onclose,
  }: {
    currencies: SwapCurrency[];
    side?: "from" | "to";
    title?: string;
    onpick: (c: SwapCurrency) => void;
    onclose: () => void;
  } = $props();

  let q = $state("");
  const usableList = $derived(
    currencies
      .filter((c) => (side === "from" ? c.deposit : c.withdrawal))
      .map(normalizeCurrency),
  );
  const shown = $derived(searchCurrencies(usableList, q, 80));

  const badge = (code: string) => code.slice(0, 4).toUpperCase();
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape") onclose();
  }}
/>

<div
  class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70"
  transition:fade={{ duration: 120 }}
  role="presentation"
  onclick={(e) => {
    if (e.target === e.currentTarget) onclose();
  }}
>
  <div
    class="w-full sm:max-w-md max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-neutral-950 border border-white/15 p-4"
    role="dialog"
    aria-modal="true"
    aria-label={title}
  >
    <div class="flex items-center justify-between mb-3">
      <h2 class="text-lg font-bold">{title}</h2>
      <button
        class="btn btn-sm btn-circle btn-ghost"
        aria-label="Close"
        onclick={onclose}
      >
        <iconify-icon icon="ph:x-bold" width="18"></iconify-icon>
      </button>
    </div>
    <!-- svelte-ignore a11y_autofocus -->
    <input
      class="input input-bordered w-full mb-3 bg-black/40"
      placeholder="Search coin or network"
      aria-label="Search coin or network"
      autofocus
      bind:value={q}
    />
    <ul class="overflow-y-auto flex-1 -mx-1" data-testid="coin-list">
      {#each shown as c (c.code + ":" + c.network)}
        <li>
          <button
            class="w-full flex items-center gap-3 px-2 py-2 rounded-xl hover:bg-white/10 text-left"
            onclick={() => onpick(c)}
          >
            <span
              class="w-10 h-10 shrink-0 rounded-full bg-gradient-to-br from-dgen-aqua/40 to-dgen-purple/40 flex items-center justify-center text-[10px] font-bold"
              >{badge(c.code)}</span
            >
            <span class="flex flex-col min-w-0">
              <span class="font-semibold">{c.code.toUpperCase()}</span>
              <span class="text-xs opacity-70 truncate"
                >{c.name} · {c.networkName}</span
              >
            </span>
          </button>
        </li>
      {:else}
        <li class="text-center opacity-70 py-6">No coins match "{q}"</li>
      {/each}
    </ul>
  </div>
</div>
