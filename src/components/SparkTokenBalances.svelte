<script lang="ts">
  import { sparkTokenBalances } from "$lib/stores/rails";

  // Only non-zero Spark token balances reach the store, so an empty list
  // means the notice stays hidden.
  let tokens = $derived($sparkTokenBalances ?? []);
</script>

{#if tokens.length > 0}
  <div
    class="dg-spark-tokens mt-3 rounded-2xl border border-info/40 bg-info/10 p-3 sm:p-4 text-left"
    data-testid="spark-token-balances"
    role="status"
  >
    <div class="flex items-start gap-2">
      <iconify-icon
        icon="ph:coins-bold"
        width="18"
        class="flex-shrink-0 mt-0.5 text-info"
      ></iconify-icon>
      <div class="min-w-0 flex-1">
        <p class="text-sm font-bold">Spark tokens found in this wallet</p>
        <p class="text-xs opacity-70 mt-1">
          These tokens are held on Spark and are not part of your Bitcoin
          balance above. They are safe and still yours.
        </p>
        <ul class="mt-2 flex flex-col gap-1.5">
          {#each tokens as token (token.identifier)}
            <li
              class="flex items-center justify-between gap-3"
              data-testid="spark-token-row"
            >
              <span class="flex flex-col min-w-0">
                <span class="text-sm font-semibold truncate"
                  >{token.ticker}</span
                >
                {#if token.name && token.name !== token.ticker}
                  <span class="text-xs opacity-60 truncate">{token.name}</span>
                {/if}
              </span>
              <span
                class="text-sm font-bold text-right break-all"
                data-testid="spark-token-amount"
                >{token.formattedBalance} {token.ticker}</span
              >
            </li>
          {/each}
        </ul>
      </div>
    </div>
  </div>
{/if}
