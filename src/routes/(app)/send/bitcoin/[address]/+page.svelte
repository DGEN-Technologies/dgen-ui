<script>
  import { t } from "$lib/translations";
  import Numpad from "$comp/Numpad.svelte";
  import { page } from "$app/stores";
  import { rate } from "$lib/store";
  import { loc, focus } from "$lib/utils";
  import { walletBalance } from "$lib/stores/wallet";
  import { railState } from "$lib/stores/rails";
  import { sendAmountProblem } from "$lib/sendAmount";
  import { goto } from "$app/navigation";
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

  let amount = $state(0);
  let a = $state(0);
  let submit = $state(),
    fiat = $state();
  $effect(() => ($rate = data.rate));
  $effect(() => (amount = a));

  // Only the balance check here. There is no fixed on-chain minimum: Spark
  // quotes the real fee on the next step and says so if the amount is too
  // small. Unknown balances (rail still connecting) skip the check.
  let fundsProblem = $derived(
    a > 0 && $railState.spark.state === "connected"
      ? sendAmountProblem({ amountSat: a, balanceSat: $walletBalance })
      : null,
  );
</script>

<div class="container px-4 max-w-xl mx-auto space-y-5 text-center">
  <!-- Back Button -->
  <div class="flex items-center justify-between mb-4">
    <button
      type="button"
      class="btn btn-ghost btn-sm gap-2"
      onclick={() => goto("/send")}
    >
      <iconify-icon icon="ph:arrow-left-bold" width="20"></iconify-icon>
      Back
    </button>
    <div class="flex-1"></div>
  </div>

  <h1 class="text-3xl md:text-4xl font-semibold mb-2">{$t("payments.send")}</h1>

  <div class="text-xs sm:text-sm text-secondary break-all">{address}</div>
  {#if addressError}
    <div class="text-xs sm:text-sm text-red-400">{addressError}</div>
  {/if}

  <Numpad
    bind:amount={a}
    bind:fiat
    {currency}
    {submit}
    bind:rate={$rate}
    {locale}
    skipBalanceCheck={true}
    compactClear
  />

  {#if fundsProblem}
    <div class="text-sm text-red-400" data-testid="send-amount-problem">
      {fundsProblem}
    </div>
  {/if}

  <div class="flex justify-center gap-2">
    <form
      action={`/send/bitcoin/${encodeURIComponent(address)}/${amount}/`}
      class="contents"
    >
      <button
        use:focus
        bind:this={submit}
        type="submit"
        class="btn !w-auto grow btn-accent"
        disabled={!a || a <= 0 || !!addressError || !!fundsProblem}
      >
        {$t("payments.next")}
      </button>
    </form>
  </div>
</div>
