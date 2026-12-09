<script>
  import { onDestroy, onMount } from "svelte";
  import { parseInput, isConnected } from "$lib/walletService";
  import { prepareSend, prepareLnurlSend, sendPayment } from "$lib/rails";
  import { sendableRangeSat } from "$lib/lnurlPay";
  import { sendAmountProblem, isInsufficientFundsError } from "$lib/sendAmount";
  import { railState } from "$lib/stores/rails";
  import { fail, loc, sats } from "$lib/utils";
  import { goto } from "$app/navigation";
  import Spinner from "./Spinner.svelte";
  import Numpad from "./Numpad.svelte";
  import { t } from "$lib/translations";
  import { walletBalance } from "$lib/stores/wallet";
  import { sendGateStore } from "$lib/sendGate";
  import { mapTxError } from "$lib/txErrors";
  import { saveSentNote } from "$lib/sentNote";

  let { payreq, rate = 0, currency = "USD" } = $props();

  let initializing = $state(true);
  let loading = $state(false);
  let paymentStartTime = $state(null);
  let pendingTimeoutWarning = $state(false);
  let pendingWarningTimerId = $state(null);
  let parsed = $state(null);
  let error = $state("");
  let preparedPayment = $state(null);
  let isLightningAddress = $state(false);
  let isAmountlessInvoice = $state(false);
  let amountSat = $state(0); // No amount until the user types one

  // The amount that `preparedPayment` was actually quoted for. The Numpad
  // stays editable after Prepare, so without this a user could prepare 1,000
  // sats, change the field to 5,000, and send — the screen showing 5,000
  // while the SDK executes the 1,000-sat quote it still holds. Sending a
  // different amount than the one on screen is the worst thing a wallet can
  // do, so the prepared quote is discarded the moment the amount moves.
  let preparedForAmountSat = $state(null);
  let preparedIsStale = $derived(
    preparedForAmountSat !== null &&
      Math.trunc(amountSat) !== preparedForAmountSat,
  );

  $effect(() => {
    if (preparedIsStale) {
      preparedPayment = null;
      preparedForAmountSat = null;
    }
  });
  let comment = $state("");
  const focusNote = (el) => {
    if (noteOpen) setTimeout(() => el.focus(), 1);
  };
  let noteOpen = $state(false); // Lightning Address: the slim note input shows after tapping "+ Add note"
  let sent = $state(null);
  let sentAmountSat = $derived(
    Number(preparedPayment?.amountSat) > 0
      ? Math.trunc(Number(preparedPayment.amountSat))
      : parsed?.invoice?.amountMsat
        ? Math.floor(parsed.invoice.amountMsat / 1000)
        : Math.trunc(amountSat) || 0,
  );
  const paymentHashOf = (r) =>
    r?.raw?.details?.htlcDetails?.paymentHash ||
    r?.details?.htlcDetails?.paymentHash ||
    r?.paymentHash ||
    null;
  // Spark reports fees and constraints at prepare time, so these are only
  // populated when the destination itself carries a sendable range (LNURL);
  // otherwise they stay wide open and the actual bounds are enforced by
  // prepareSend/sendPayment.
  let minSendable = $state(1);
  let maxSendable = $state(Infinity);
  let gateWaiting = $derived($sendGateStore.status === "waiting");
  // The balance is only trustworthy once the Spark rail has reported one;
  // before that it reads 0, which must not show as "Not enough funds".
  let knownBalanceSat = $derived(
    $railState.spark.state === "connected" ? $walletBalance : null,
  );
  let amountProblem = $derived(
    sendAmountProblem({
      amountSat,
      balanceSat: knownBalanceSat,
      minSat: minSendable,
      maxSat: maxSendable,
    }),
  );
  let lnUrlData = $derived(
    parsed?.type === "lnUrlPay" ? parsed.data : parsed?.lnUrlPay?.data,
  );
  const devLog = (...args) => {
    if (import.meta.env.DEV) {
      console.log(...args);
    }
  };

  onMount(async () => {
    if (payreq) {
      // Wait for SDK to be initialized
      await waitForSDK();
      await parsePayment();
    }
  });

  onDestroy(() => {
    if (pendingWarningTimerId) {
      clearTimeout(pendingWarningTimerId);
      pendingWarningTimerId = null;
    }
  });

  async function waitForSDK() {
    let attempts = 0;
    const maxAttempts = 30; // 15 seconds max

    while (!isConnected() && attempts < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      attempts++;
    }

    if (!isConnected()) {
      error =
        "Wallet is still initializing. Please wait a moment and try again.";
      initializing = false;
      return false;
    }

    initializing = false;
    return true;
  }

  async function parsePayment() {
    try {
      loading = true;
      error = "";
      preparedPayment = null;
      isLightningAddress = false;
      isAmountlessInvoice = false;
      minSendable = 1;
      maxSendable = Infinity;

      devLog("[SendLightning] Attempting to parse payment input");

      // Parse the payment request using browser SDK
      const result = await parseInput(payreq);
      parsed = result;

      devLog("[SendLightning] Parsed type:", parsed?.type);

      // Handle based on type
      if (
        parsed?.type === "invoice" ||
        parsed?.type === "bolt11" ||
        parsed?.invoice
      ) {
        // Handle regular Lightning invoice
        isLightningAddress = false;

        const invoiceSat = Math.ceil((parsed.invoice.amountMsat || 0) / 1000);
        if (
          invoiceSat > 0 &&
          knownBalanceSat !== null &&
          invoiceSat > knownBalanceSat
        ) {
          error = sendAmountProblem({
            amountSat: invoiceSat,
            balanceSat: knownBalanceSat,
          });
          loading = false;
          return;
        }

        if (!parsed.invoice.amountMsat) {
          isAmountlessInvoice = true;
          amountSat = 0;

          devLog(
            "[SendLightning] Amountless invoice detected, awaiting amount",
          );
          loading = false;
          return;
        }

        preparedPayment = await prepareSend(
          parsed.invoice.bolt11,
          Math.floor(parsed.invoice.amountMsat / 1000),
        );
      } else if (parsed?.type === "lnUrlPay" || parsed?.lnUrlPay) {
        // Handle Lightning Address / LNURL-Pay
        isLightningAddress = true;
        isAmountlessInvoice = false;

        // Get the data object - could be at parsed.data or parsed.lnUrlPay.data
        const lnUrlData = parsed.data || parsed.lnUrlPay?.data;

        // Sendable range comes from the LNURL data itself; Spark enforces
        // its own network limits at prepare time rather than a standing
        // limits call.
        ({ minSat: minSendable, maxSat: maxSendable } =
          sendableRangeSat(lnUrlData));

        // Start empty. A prefilled 1,000 sats showed "Not enough funds"
        // before the user typed anything when the balance was lower.
        amountSat = 0;

        devLog(
          "[SendLightning] LNURL-Pay detected, amount range:",
          minSendable,
          "-",
          maxSendable,
        );
      } else if (parsed?.type === "bolt12Offer" || parsed?.offer) {
        // Spark parses a BOLT12 offer but cannot pay one: SendPaymentMethod
        // has no BOLT12 variant, so prepareSendPayment rejects it. Say so
        // here rather than letting the user pick an amount, press Send, and
        // meet a raw SDK error at the last step.
        error =
          "BOLT12 offers aren't supported yet. Ask the recipient for a Lightning invoice or their Lightning address instead.";
        devLog("[SendLightning] BOLT12 offer rejected — unsupported by Spark");
      } else {
        error = `Unsupported payment type: ${parsed?.type || "unknown"}`;
      }
    } catch (e) {
      console.error("[SendLightning] Failed to parse payment:", e);

      // Provide more helpful error messages
      if (e.message?.includes("Unrecognized input type")) {
        error = `This lightning address could not be recognized. It may not be registered or active. Please verify the address and try again.`;
      } else if (e.message?.includes("SDK not initialized")) {
        error =
          "Wallet is still connecting. Please wait a moment and try again.";
      } else if (
        e.message?.includes("rate limit") ||
        e.message?.includes("429") ||
        e.message?.includes("Too Many Requests")
      ) {
        error =
          "Network is experiencing high traffic. Please wait a moment and try again.";
      } else if (e.message?.includes("unreachable")) {
        error =
          "Network error occurred. This is often temporary. Please try again in a moment.";
      } else {
        error = e.message || "Failed to parse payment request";
      }
    } finally {
      loading = false;
    }
  }

  async function prepareLightningAddressPayment() {
    if (
      !parsed?.lnUrlPay &&
      parsed?.type !== "lnUrlPay" &&
      !isAmountlessInvoice
    )
      return;

    try {
      loading = true;
      error = "";
      const safeAmountSat = Math.trunc(amountSat);

      // Validate amount, including the balance, before asking the network
      const problem = sendAmountProblem({
        amountSat: safeAmountSat,
        balanceSat: knownBalanceSat,
        minSat: minSendable,
        maxSat: maxSendable,
      });
      if (problem) {
        error = problem;
        loading = false;
        return;
      }

      if (parsed.type === "lnUrlPay" || parsed.lnUrlPay) {
        if (!lnUrlData) {
          throw new Error("Missing LNURL pay data");
        }
        // Spark's prepareSendPayment rejects Lightning addresses and LNURLs
        // ("Unsupported payment method"), so these use Spark's LNURL-pay
        // calls with the pay request resolved when the screen opened.
        preparedPayment = await prepareLnurlSend(
          payreq,
          lnUrlData,
          safeAmountSat,
          comment,
        );
        preparedForAmountSat = safeAmountSat;
        devLog("[SendLightning] LNURL payment prepared");
      } else if (isAmountlessInvoice && parsed?.invoice) {
        preparedPayment = await prepareSend(
          parsed.invoice.bolt11,
          safeAmountSat,
        );
        preparedForAmountSat = safeAmountSat;
        devLog("[SendLightning] Amountless invoice prepared");
      }
    } catch (e) {
      console.error("Failed to prepare payment:", e);

      // Provide helpful error messages
      if (
        e.message?.includes("rate limit") ||
        e.message?.includes("429") ||
        e.message?.includes("Too Many Requests")
      ) {
        error =
          "Network is experiencing high traffic. Please wait a moment and try again.";
      } else if (e.message?.includes("unreachable")) {
        error =
          "Network error occurred. This is often temporary. Please try again in a moment.";
      } else if (isInsufficientFundsError(e.message)) {
        error =
          "Not enough funds to cover this amount plus the network fee. Try a smaller amount.";
      } else {
        error = e.message || "Failed to prepare payment";
      }
    } finally {
      loading = false;
    }
  }

  async function executeSend() {
    if (!preparedPayment) {
      error = "Payment not prepared";
      return;
    }

    try {
      loading = true;
      error = "";
      paymentStartTime = Date.now();
      pendingTimeoutWarning = false;
      // Start timeout check for pending payment
      if (pendingWarningTimerId) {
        clearTimeout(pendingWarningTimerId);
      }
      pendingWarningTimerId = setTimeout(
        () => {
          if (
            loading &&
            paymentStartTime &&
            Date.now() - paymentStartTime > 5 * 60 * 1000
          ) {
            pendingTimeoutWarning = true;
          }
        },
        5 * 60 * 1000,
      );

      let result;
      const noteText = comment.trim();
      const rememberNote = async (r) => {
        if (!noteText || !r) return;
        await saveSentNote(
          { id: r.id, paymentHash: paymentHashOf(r) },
          noteText,
        );
      };

      if (parsed?.type === "lnUrlPay" || parsed?.lnUrlPay) {
        // Execute LNURL payment
        result = await sendPayment(preparedPayment);
        devLog("[SendLightning] LNURL payment sent");
        await rememberNote(result);

        // Show a clear "Payment sent" screen instead of waiting for the
        // detail page to load.
        sent = { id: result?.id || null, note: noteText };
      } else {
        // Execute regular Lightning payment
        result = await sendPayment(preparedPayment);
        devLog("[SendLightning] Lightning payment sent");
        await rememberNote(result);

        sent = { id: result?.id || null, note: noteText };
      }
    } catch (e) {
      console.error("Payment failed:", e);
      const message = e instanceof Error ? e.message : String(e || "");
      error = mapTxError(message, "Payment failed");
    } finally {
      loading = false;
      if (pendingWarningTimerId) {
        clearTimeout(pendingWarningTimerId);
        pendingWarningTimerId = null;
      }
    }
  }

  function formatSats(sats) {
    return new Intl.NumberFormat().format(sats);
  }
</script>

<div class="container px-4 max-w-xl mx-auto text-center space-y-4">
  {#if error}
    <div class="alert alert-error">
      <span>{error}</span>
    </div>
  {/if}
  {#if gateWaiting}
    <div class="alert alert-info">
      <span>Waiting for previous transaction to propagate…</span>
    </div>
  {/if}
  {#if pendingTimeoutWarning}
    <div class="alert alert-error">
      <span
        >Warning: Payment has been pending for more than 5 minutes. You may
        retry or cancel.</span
      >
    </div>
  {/if}

  {#if initializing}
    <div class="flex flex-col items-center gap-4 py-12">
      <Spinner />
      <p class="text-white/60">Initializing wallet...</p>
    </div>
  {:else if sent}
    <div
      class="glass rounded-2xl p-6 text-center space-y-4"
      data-testid="payment-sent"
    >
      <div
        class="mx-auto w-16 h-16 rounded-full bg-green-500/20 border border-green-500/40 flex items-center justify-center"
      >
        <iconify-icon icon="ph:check-bold" width="36" class="text-green-400"
        ></iconify-icon>
      </div>
      <h1 class="text-2xl font-bold text-white">Payment sent</h1>
      {#if sentAmountSat > 0}
        <p class="text-white/80 text-lg">{formatSats(sentAmountSat)} sats</p>
      {/if}
      {#if sent.note}
        <p class="text-white/60 text-sm break-words">Note: {sent.note}</p>
      {/if}
      <div class="space-y-3 pt-2">
        <button
          class="btn btn-primary w-full"
          onclick={() => goto(sent.id ? `/payment/${sent.id}` : "/payments")}
        >
          View details
        </button>
        <a class="btn btn-ghost w-full" href="/payments">Payment history</a>
      </div>
    </div>
  {:else if loading && !parsed}
    <div class="flex flex-col items-center gap-4 py-12">
      <Spinner />
      <p class="text-white/60">Processing payment...</p>
    </div>
  {:else if parsed || error}
    <div class="space-y-6" class:dg-ln-amount={!!parsed && isLightningAddress}>
      {#if parsed}
        <div>
          <h1 class="text-2xl font-bold mb-2">
            {isLightningAddress
              ? "Send to Lightning Address"
              : isAmountlessInvoice
                ? "Set Amount for Invoice"
                : `${$t("payments.send")} Lightning Payment`}
          </h1>
          {#if !isLightningAddress}
            <p class="text-white/60">
              {isAmountlessInvoice
                ? "Enter amount and confirm"
                : "Confirm payment details"}
            </p>
          {/if}
        </div>
      {:else if error}
        <div>
          <h1 class="text-2xl font-bold mb-2 text-red-400">Payment Error</h1>
          <p class="text-white/60">Unable to process this payment request</p>
        </div>
      {/if}

      {#if parsed}
        <div class="glass rounded-2xl p-6 space-y-4">
          {#if isLightningAddress}
            <!-- Lightning Address Payment. The address itself is not shown
                 on this screen (amount step or prepared step); the page title
                 "Send to Lightning Address" already says where it goes. -->

            <div class="text-left">
              <div class="dg-ln-numpad">
                <Numpad
                  bind:amount={amountSat}
                  {rate}
                  {currency}
                  skipBalanceCheck={true}
                  showBalance={true}
                  inlineClear={true}
                />
              </div>
              <p class="text-xs text-white/40 mt-2 text-center dg-ln-minmax">
                Min: {formatSats(minSendable)} sats | Max: {maxSendable ===
                Infinity
                  ? "no limit"
                  : `${formatSats(maxSendable)} sats`}
              </p>
              {#if amountProblem && amountSat > 0}
                <p
                  class="text-sm text-red-400 mt-2 text-center"
                  data-testid="send-amount-problem"
                >
                  {amountProblem}
                </p>
              {/if}
            </div>

            {#if !preparedPayment}
              <!-- On the amount screen the confirm control sits right under
                   the keypad, above the optional note, so it stays on screen
                   without scrolling on phones. -->
              <div class="dg-ln-buttons dg-ln-buttons-inline">
                <button
                  class="btn btn-primary w-full"
                  onclick={prepareLightningAddressPayment}
                  disabled={loading || !!amountProblem}
                >
                  {#if loading}
                    <Spinner />
                  {:else}
                    Prepare Payment
                  {/if}
                </button>
                <button
                  class="btn btn-ghost w-full"
                  onclick={() => history.back()}
                  disabled={loading}
                >
                  Cancel
                </button>
              </div>
            {/if}

            {#if isLightningAddress && !noteOpen && !comment}
              <div class="dg-ln-note-toggle-row text-center">
                <button
                  type="button"
                  class="dg-ln-note-toggle"
                  onclick={() => (noteOpen = true)}
                >
                  + Add note
                </button>
              </div>
            {:else if isLightningAddress || lnUrlData?.commentAllowed > 0}
              <div class="text-left">
                <label
                  class="text-sm text-white/60 mb-2 block"
                  class:dg-ln-note-label={isLightningAddress}
                  >Note (optional)</label
                >
                <input
                  type="text"
                  bind:value={comment}
                  maxlength={lnUrlData?.commentAllowed || 140}
                  class="input w-full"
                  placeholder={isLightningAddress
                    ? "Note (optional)"
                    : "Add a message..."}
                  disabled={loading}
                  class:dg-ln-note-input={isLightningAddress}
                  use:focusNote
                />
              </div>
            {/if}

            {#if preparedPayment?.feeSat !== undefined}
              <div class="pt-2 border-t border-white/10">
                <p class="text-sm text-white/60 mb-1">Network Fee</p>
                <p class="font-mono">
                  ⚡ {formatSats(Number(preparedPayment.feeSat))} sats
                </p>
              </div>
            {/if}
          {:else if isAmountlessInvoice}
            <!-- Amountless Invoice Payment -->
            <div class="text-left">
              <p class="text-sm text-white/60 mb-1">Invoice</p>
              <p class="break-all font-mono text-sm">{payreq}</p>
            </div>

            <div class="text-left">
              <Numpad
                bind:amount={amountSat}
                {rate}
                {currency}
                skipBalanceCheck={true}
              />
              <p class="text-xs text-white/40 mt-2 text-center">
                Min: {formatSats(minSendable)} sats | Max: {maxSendable ===
                Infinity
                  ? "no limit"
                  : `${formatSats(maxSendable)} sats`}
              </p>
              {#if amountProblem && amountSat > 0}
                <p
                  class="text-sm text-red-400 mt-2 text-center"
                  data-testid="send-amount-problem"
                >
                  {amountProblem}
                </p>
              {/if}
            </div>

            {#if parsed.invoice?.description}
              <div class="text-left">
                <p class="text-sm text-white/60 mb-1">Description</p>
                <p class="break-words">{parsed.invoice.description}</p>
              </div>
            {/if}
          {:else}
            <!-- Regular Invoice Payment -->
            {#if parsed.invoice?.amountMsat}
              <div>
                <p class="text-sm text-white/60 mb-1">Amount</p>
                <p class="text-3xl font-bold">
                  ⚡ {formatSats(Math.floor(parsed.invoice.amountMsat / 1000))}
                </p>
                <p class="text-sm text-white/60">sats</p>
              </div>
            {/if}

            {#if parsed.invoice?.description}
              <div class="text-left">
                <p class="text-sm text-white/60 mb-1">Description</p>
                <p class="break-words">{parsed.invoice.description}</p>
              </div>
            {/if}

            {#if preparedPayment?.feeSat}
              <div>
                <p class="text-sm text-white/60 mb-1">Network Fee</p>
                <p class="font-mono">
                  ⚡ {formatSats(preparedPayment.feeSat)} sats
                </p>
              </div>
            {/if}
          {/if}

          <!-- On the Lightning Address amount screen the balance sits in a
               compact line under the amount instead (Numpad showBalance). -->
          {#if !(isLightningAddress && !preparedPayment)}
            <div class="pt-4 border-t border-white/10 dg-ln-balance">
              <p class="text-sm text-white/60 mb-1">Your Balance</p>
              <p class="text-xl font-bold">
                ⚡ {formatSats($walletBalance)} sats
              </p>
            </div>
          {/if}
        </div>
      {/if}

      <div
        class="space-y-3 dg-ln-buttons"
        class:dg-ln-buttons-bottom-hidden={!!parsed &&
          isLightningAddress &&
          !preparedPayment}
      >
        {#if parsed && (isLightningAddress || isAmountlessInvoice) && !preparedPayment}
          <button
            class="btn btn-primary w-full"
            onclick={prepareLightningAddressPayment}
            disabled={loading || !!amountProblem}
          >
            {#if loading}
              <Spinner />
            {:else}
              Prepare Payment
            {/if}
          </button>
        {:else if parsed}
          <button
            class="btn btn-primary w-full"
            onclick={executeSend}
            disabled={loading || !preparedPayment || gateWaiting}
          >
            {#if loading}
              <Spinner />
            {:else}
              Send Payment
            {/if}
          </button>
        {/if}

        <button
          class="btn btn-ghost w-full"
          onclick={() => history.back()}
          disabled={loading}
        >
          Cancel
        </button>
      </div>
    </div>
  {:else}
    <div class="glass rounded-2xl p-6">
      <p class="text-white/60">Invalid payment request</p>
    </div>
  {/if}
</div>

<style>
  .input {
    @apply bg-black/30 border border-white/20 rounded-lg px-4 py-3 text-white;
    @apply focus:border-blue-400 focus:outline-none;
  }

  .btn {
    @apply px-6 py-3 rounded-lg font-semibold transition-all flex items-center justify-center gap-2;
  }

  .btn-primary {
    @apply bg-gradient-to-r from-blue-500 to-purple-500 hover:from-blue-600 hover:to-purple-600;
  }

  .btn-ghost {
    @apply bg-white/5 hover:bg-white/10;
  }

  .btn:disabled {
    @apply opacity-50 cursor-not-allowed;
  }

  .alert {
    @apply p-4 rounded-lg;
  }

  .alert-error {
    @apply bg-red-500/20 border border-red-500/50 text-red-400;
  }
  .alert-info {
    @apply bg-blue-500/20 border border-blue-500/50 text-blue-200;
  }

  .glass {
    backdrop-filter: blur(12px);
  }

  /* Send to Lightning Address amount screen: a smaller keypad and tighter
     spacing so the amount, unit toggle, Clear, keypad, min/max and the
     Prepare Payment button all fit on one screen without scrolling. */
  .dg-ln-amount {
    --ln-gap: 0.6rem;
  }
  .dg-ln-amount.space-y-6 > :global(* + *) {
    margin-top: 0.75rem;
  }
  .dg-ln-amount :global(.glass.rounded-2xl) {
    padding: 0.9rem 1rem;
  }
  .dg-ln-amount :global(.glass.rounded-2xl.space-y-4 > * + *) {
    margin-top: 0.6rem;
  }
  .dg-ln-amount :global(h1) {
    margin-bottom: 0;
  }
  .dg-ln-numpad :global(.space-y-5 > * + *) {
    margin-top: 0.5rem;
  }
  .dg-ln-numpad :global(.text-3xl) {
    font-size: 1.75rem;
    line-height: 2.1rem;
  }
  .dg-ln-numpad :global(.btn) {
    height: 2.5rem;
    min-height: 2.5rem;
    font-size: 1.1rem;
  }
  .dg-ln-numpad :global(.grid.grid-cols-3) {
    gap: 0.4rem;
  }
  .dg-ln-numpad :global(.dg-unit-toggle) {
    margin-top: 0.35rem;
  }
  .dg-ln-numpad :global(.dg-unit-option) {
    padding: 4px 12px;
  }
  .dg-ln-amount .btn {
    padding-top: 0.55rem;
    padding-bottom: 0.55rem;
  }
  .dg-ln-amount > :global(.space-y-3 > * + *) {
    margin-top: 0.5rem;
  }
  .dg-ln-amount :global(.input) {
    padding-top: 0.5rem;
    padding-bottom: 0.5rem;
  }
  .dg-ln-amount :global(.pt-4) {
    padding-top: 0.6rem;
  }
  @media (max-height: 720px) {
    .dg-ln-numpad :global(.btn) {
      height: 2.15rem;
      min-height: 2.15rem;
    }
    .dg-ln-amount.space-y-6 > :global(* + *) {
      margin-top: 0.5rem;
    }
  }

  /* Short phones (360x640): tighter still, with Prepare Payment and Cancel
     side by side, so the confirm control is on screen without scrolling. */
  @media (max-width: 425px) and (max-height: 700px) {
    .dg-ln-amount.space-y-6 > :global(* + *) {
      margin-top: 0.4rem;
    }
    .dg-ln-amount :global(h1) {
      font-size: 1.25rem;
      line-height: 1.6rem;
    }
    .dg-ln-amount :global(.glass.rounded-2xl) {
      padding: 0.6rem 0.75rem;
    }
    .dg-ln-amount :global(.glass.rounded-2xl.space-y-4 > * + *) {
      margin-top: 0.4rem;
    }
    .dg-ln-numpad :global(.space-y-5 > * + *) {
      margin-top: 0.35rem;
    }
    .dg-ln-numpad :global(.text-3xl) {
      font-size: 1.5rem;
      line-height: 1.8rem;
    }
    .dg-ln-numpad :global(.btn) {
      height: 1.9rem;
      min-height: 1.9rem;
      font-size: 1rem;
    }
    .dg-ln-numpad :global(.grid.grid-cols-3) {
      gap: 0.3rem;
    }
    .dg-ln-amount :global(.dg-ln-balance) {
      display: flex;
      align-items: baseline;
      justify-content: center;
      gap: 0.5rem;
      padding-top: 0.4rem;
    }
    .dg-ln-amount :global(.dg-ln-balance p) {
      margin-bottom: 0;
    }
    .dg-ln-amount :global(.dg-ln-balance .text-xl) {
      font-size: 1rem;
    }
  }
  .dg-ln-amount .dg-ln-buttons.space-y-3 {
    display: flex;
    flex-direction: row-reverse;
    gap: 0.5rem;
  }
  .dg-ln-amount .dg-ln-buttons.space-y-3 > :global(* + *) {
    margin-top: 0;
  }
  .dg-ln-amount .dg-ln-buttons .btn {
    flex: 1 1 0;
    min-height: 2.6rem;
    padding-top: 0.4rem;
    padding-bottom: 0.4rem;
  }

  .dg-ln-buttons-inline {
    display: flex;
    flex-direction: row-reverse;
    gap: 0.5rem;
    margin-top: 0.6rem;
  }
  .dg-ln-buttons-inline .btn {
    flex: 1 1 0;
    min-height: 2.6rem;
    padding-top: 0.4rem;
    padding-bottom: 0.4rem;
  }
  /* Two classes plus the amount-screen class so this beats the side-by-side
     rule above (.dg-ln-amount .dg-ln-buttons.space-y-3), which would
     otherwise show a second Prepare Payment and Cancel at the bottom. */
  .dg-ln-amount .dg-ln-buttons.dg-ln-buttons-bottom-hidden {
    display: none;
  }
  /* Fit everything on the Lightning Address amount screen without scrolling.
     "Your Balance" moved into a compact line under the amount, the note is a
     slim single line, and gaps are tighter. Keypad keys stay at least 40px
     tall. */
  .dg-ln-numpad :global(.dg-numpad-balance) {
    margin-top: 0.25rem;
    line-height: 1.1rem;
  }
  .dg-ln-amount .dg-ln-note-label {
    display: none;
  }
  .dg-ln-note-toggle {
    font-size: 0.8rem;
    line-height: 1.1rem;
    color: rgba(255, 255, 255, 0.65);
    text-decoration: underline;
    text-underline-offset: 2px;
    padding: 0 0.25rem;
  }
  .dg-ln-amount .input.dg-ln-note-input {
    height: 2.25rem;
    min-height: 2.25rem;
    padding-top: 0.25rem;
    padding-bottom: 0.25rem;
    font-size: 0.875rem;
  }
  .dg-ln-amount .dg-ln-buttons-inline .btn {
    white-space: nowrap;
  }
  .dg-ln-numpad :global(.grid.grid-cols-3 .btn),
  .dg-ln-numpad :global(button.btn.w-full) {
    height: 2.5rem;
    min-height: 2.5rem;
  }
  @media (max-width: 425px) and (max-height: 700px) {
    .dg-ln-amount :global(.glass.rounded-2xl) {
      padding: 0.45rem 0.75rem;
    }
    .dg-ln-amount :global(.glass.rounded-2xl.space-y-4 > * + *) {
      margin-top: 0.3rem;
    }
    .dg-ln-numpad :global(.space-y-5 > * + *) {
      margin-top: 0.25rem;
    }
    .dg-ln-numpad :global(.grid.grid-cols-3) {
      gap: 0.25rem;
    }
    .dg-ln-amount .input.dg-ln-note-input {
      height: 2.1rem;
      min-height: 2.1rem;
    }
  }

  /* Short screens (700px tall or less, for example 360x640): hide the
     Min | Max line and pull the screen up under the header, so Cancel,
     Prepare Payment and "+ Add note" are all on screen without scrolling. */
  @media (max-height: 700px) {
    .dg-ln-amount .dg-ln-minmax {
      display: none;
    }
    /* The opened note adds a slim input under the buttons. Drop the page's
       bottom padding on this screen so that still fits without scrolling. */
    :global(main:has(.dg-ln-amount)) {
      padding-bottom: 0 !important;
    }
    .dg-ln-amount.space-y-6 > :global(* + *) {
      margin-top: 0.3rem;
    }
    .dg-ln-amount :global(.glass.rounded-2xl.space-y-4 > * + *) {
      margin-top: 0.25rem;
    }
    .dg-ln-amount .dg-ln-buttons-inline {
      margin-top: 0.35rem;
    }
  }

  /* Proportional controls on the Send to Lightning Address screen.
     One control height for the keypad keys and the Cancel / Prepare Payment
     row, one smaller shared height for the USD/sats/BTC toggle and Clear, and
     one corner radius for all of them, so they read as one simple set. */
  .dg-ln-amount {
    --ln-key-h: 2.5rem;
    --ln-pill-h: 2rem;
    --ln-radius: 0.875rem;
  }
  /* Round 2: a slimmer, shorter keypad box, centred with side margins
     instead of stretching edge to edge. */
  .dg-ln-amount :global(.glass.rounded-2xl) {
    max-width: 19.5rem;
    margin-left: auto;
    margin-right: auto;
    padding: 0.7rem 0.75rem;
  }
  .dg-ln-numpad :global(.grid.grid-cols-3) {
    gap: 0.35rem;
  }
  .dg-ln-numpad :global(.space-y-5 > * + *) {
    margin-top: 0.3rem;
  }
  /* The global .btn is full width (btn-block) and daisyUI .btn does not
     shrink, so two .btn in one flex row cannot share it. Reset the width so
     Cancel and Prepare Payment become two equal halves with a clear gap. */
  .dg-ln-amount .dg-ln-buttons-inline,
  .dg-ln-amount .dg-ln-buttons.space-y-3:not(.dg-ln-buttons-bottom-hidden) {
    display: flex;
    flex-direction: row-reverse;
    align-items: stretch;
    gap: 0.625rem;
  }
  .dg-ln-amount .dg-ln-buttons .btn,
  .dg-ln-amount .dg-ln-buttons-inline .btn {
    width: auto;
    flex: 1 1 0;
    min-width: 0;
    height: var(--ln-key-h);
    min-height: var(--ln-key-h);
    padding: 0 0.5rem;
    border-radius: var(--ln-radius);
    font-size: 0.9rem;
    letter-spacing: 0;
    white-space: nowrap;
  }
  /* Prepare Payment uses the wallet aqua, like the active unit pill. */
  .dg-ln-amount .dg-ln-buttons .btn-primary {
    background: linear-gradient(135deg, #74ebd5 0%, #5fe5d0 100%);
    border-color: transparent;
    color: #06231d;
    font-weight: 700;
  }
  .dg-ln-amount .dg-ln-buttons .btn-primary:hover:not(:disabled) {
    background: linear-gradient(135deg, #8cf0de 0%, #74ebd5 100%);
    color: #06231d;
  }
  /* Not ready yet (no amount, or more than the balance): the same aqua fill
     and dark label, just a little softer, so it still matches the colour
     scheme and the label stays easy to read. */
  .dg-ln-amount .dg-ln-buttons .btn-primary:disabled {
    background: linear-gradient(
      135deg,
      rgba(116, 235, 213, 0.78) 0%,
      rgba(95, 229, 208, 0.78) 100%
    );
    border-color: transparent;
    color: #06231d;
    opacity: 1;
    cursor: not-allowed;
  }
  /* Cancel: a solid dark button like the keypad keys, so it looks like a
     proper button of the same size instead of a faint bar. */
  .dg-ln-amount .dg-ln-buttons .btn-ghost {
    background-color: #141414;
    border: 1px solid rgba(255, 255, 255, 0.1);
    color: rgba(255, 255, 255, 0.92);
  }
  .dg-ln-amount .dg-ln-buttons .btn-ghost:hover {
    background-color: #1d1d1d;
  }
  .dg-ln-numpad :global(.grid.grid-cols-3 .btn),
  .dg-ln-numpad :global(button.btn.w-full),
  .dg-ln-numpad :global(.btn) {
    height: var(--ln-key-h);
    min-height: var(--ln-key-h);
    border-radius: var(--ln-radius);
    font-size: 1.1rem;
  }
  /* Unit toggle and Clear: same height, same pill shape, Clear in the normal
     flow on the right, with an equal empty column on the left so the toggle
     stays centered on the card and the two never overlap. */
  .dg-ln-numpad :global(.dg-numpad-toggle-row-inline) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    column-gap: 0.5rem;
    width: 100%;
  }
  .dg-ln-numpad :global(.dg-numpad-toggle-row-inline .dg-unit-toggle) {
    grid-column: 2;
    justify-self: center;
    margin: 0;
    padding: 3px;
    border-radius: var(--ln-radius);
  }
  .dg-ln-numpad :global(.dg-numpad-toggle-row-inline .dg-unit-option) {
    min-width: 0;
    height: calc(var(--ln-pill-h) - 8px);
    padding: 0 0.6rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: calc(var(--ln-radius) - 3px);
  }
  .dg-ln-numpad :global(.dg-numpad-clear-pill) {
    position: static;
    grid-column: 3;
    justify-self: start;
    top: auto;
    right: auto;
    transform: none;
    height: var(--ln-pill-h);
    padding: 0 0.65rem;
    border-radius: var(--ln-radius);
    font-size: 0.8rem;
  }
</style>
