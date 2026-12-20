<script>
  import { onDestroy, onMount } from "svelte";
  import { parseInput, isConnected } from "$lib/walletService";
  import { prepareSend, prepareLnurlSend, sendPayment } from "$lib/rails";
  import { sendableRangeSat } from "$lib/lnurlPay";
  import { sendAmountProblem, isInsufficientFundsError } from "$lib/sendAmount";
  import { railState } from "$lib/stores/rails";
  import { fail, loc, sats } from "$lib/utils";
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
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

  let homeUrl = $derived(
    $page.data?.user?.username ? `/${$page.data.user.username}` : "/",
  );

  let confirmAmountSat = $derived(
    Number(preparedPayment?.amountSat) > 0
      ? Math.trunc(Number(preparedPayment.amountSat))
      : parsed?.invoice?.amountMsat
        ? Math.floor(parsed.invoice.amountMsat / 1000)
        : Math.trunc(amountSat) || 0,
  );

  let confirmFeeSat = $derived(
    Number(preparedPayment?.feeSat) > 0
      ? Math.trunc(Number(preparedPayment.feeSat))
      : 0,
  );

  let confirmTotalSat = $derived(confirmAmountSat + confirmFeeSat);

  let recipientLabel = $derived(
    isLightningAddress
      ? payreq
      : parsed?.invoice?.description
        ? parsed.invoice.description
        : payreq?.length > 28
          ? `${payreq.slice(0, 14)}...${payreq.slice(-10)}`
          : payreq || "",
  );

  function setMaxAmount() {
    const bal = Math.floor(Number($walletBalance) || 0);
    if (bal <= 0) return;
    const reserve = bal > 10 ? Math.max(2, Math.ceil(bal * 0.005)) : 0;
    const spendable = Math.max(1, bal - reserve);
    const limit =
      maxSendable === Infinity
        ? spendable
        : Math.min(spendable, Math.floor(maxSendable));
    amountSat = Math.max(0, limit);
  }

  function editAmount() {
    preparedPayment = null;
    preparedForAmountSat = null;
    error = "";
  }

  function formatSats(sats) {
    return new Intl.NumberFormat().format(sats);
  }

  function formatFiat(satsVal) {
    if (!rate || !isFinite(satsVal)) return "";
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format((satsVal * rate) / 100000000);
    } catch {
      return `$${((satsVal * rate) / 100000000).toFixed(2)}`;
    }
  }
</script>

<div class="container px-4 max-w-md mx-auto text-center space-y-4">
  {#if error}
    <div class="alert alert-error text-sm text-left">
      <span>{error}</span>
    </div>
  {/if}
  {#if gateWaiting}
    <div class="alert alert-info text-sm">
      <span>Waiting for previous transaction to propagate...</span>
    </div>
  {/if}
  {#if pendingTimeoutWarning}
    <div class="alert alert-error text-sm text-left">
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
      class="glass rounded-2xl p-6 text-center space-y-5 border border-white/10"
      data-testid="payment-sent"
    >
      <div
        class="mx-auto w-16 h-16 rounded-full bg-green-500/20 border border-green-500/40 flex items-center justify-center"
      >
        <iconify-icon icon="ph:check-bold" width="36" class="text-green-400"
        ></iconify-icon>
      </div>
      <div class="space-y-1.5">
        <h1 class="text-2xl font-bold text-white">Payment sent</h1>
        {#if sentAmountSat > 0}
          <p class="text-white/90 text-xl font-semibold">
            {formatSats(sentAmountSat)} sats
          </p>
        {/if}
        {#if isLightningAddress && payreq}
          <p class="text-white/60 text-sm break-all">To {payreq}</p>
        {/if}
        {#if sent.note}
          <p class="text-white/60 text-sm break-words">Note: {sent.note}</p>
        {/if}
      </div>
      <div class="space-y-2.5 pt-2">
        <button
          type="button"
          class="dg-send-btn dg-send-btn-primary w-full"
          data-testid="send-done"
          onclick={() => goto(homeUrl)}
        >
          Done
        </button>
        <div class="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            class="dg-send-btn dg-send-btn-secondary w-full"
            onclick={() => goto(sent.id ? `/payment/${sent.id}` : "/payments")}
          >
            View details
          </button>
          <a class="dg-send-btn dg-send-btn-secondary w-full" href="/payments">
            Payment history
          </a>
        </div>
      </div>
    </div>
  {:else if loading && !parsed}
    <div class="flex flex-col items-center gap-4 py-12">
      <Spinner />
      <p class="text-white/60">Processing payment...</p>
    </div>
  {:else if parsed || error}
    <div class="space-y-4">
      {#if parsed}
        <div class="space-y-1">
          <h1 class="text-xl sm:text-2xl font-bold text-white">
            {#if preparedPayment}
              Confirm Payment
            {:else if isLightningAddress}
              Send Bitcoin
            {:else if isAmountlessInvoice}
              Set Amount
            {:else}
              Confirm Payment
            {/if}
          </h1>
          {#if !preparedPayment && isLightningAddress}
            <p class="text-xs sm:text-sm text-white/55">
              Enter the amount to send
            </p>
          {/if}
        </div>
      {:else if error}
        <div class="space-y-1">
          <h1 class="text-2xl font-bold text-red-400">Payment Error</h1>
          <p class="text-white/60 text-sm">
            Unable to process this payment request
          </p>
        </div>
      {/if}

      {#if parsed && (isLightningAddress || isAmountlessInvoice) && !preparedPayment}
        <!-- Step 1 (Amount): Calm, spacious amount entry -->
        <div
          class="glass rounded-2xl p-5 sm:p-6 space-y-5 border border-white/10 dg-send-card"
          data-testid="send-amount-step"
        >
          <div
            class="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-left"
          >
            <span class="text-xs font-medium text-white/50 flex-shrink-0"
              >To</span
            >
            <span
              class="text-sm font-medium text-white truncate"
              title={payreq}
              data-testid="send-recipient">{recipientLabel}</span
            >
          </div>

          <div class="dg-ln-numpad">
            <Numpad
              bind:amount={amountSat}
              {rate}
              {currency}
              skipBalanceCheck={true}
              showBalance={true}
              inlineClear={true}
              hideDesktopKeypad={true}
              onMax={setMaxAmount}
            />
          </div>

          {#if amountProblem && amountSat > 0}
            <p
              class="text-sm text-red-400 text-center"
              data-testid="send-amount-problem"
            >
              {amountProblem}
            </p>
          {/if}

          {#if isLightningAddress && !noteOpen && !comment}
            <div class="text-center">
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
              <input
                type="text"
                bind:value={comment}
                maxlength={lnUrlData?.commentAllowed || 140}
                class="dg-send-note-input w-full"
                placeholder="Note (optional)"
                disabled={loading}
                use:focusNote
              />
            </div>
          {/if}

          <div class="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              class="dg-send-btn dg-send-btn-secondary w-full"
              onclick={() => history.back()}
              disabled={loading}
            >
              Cancel
            </button>
            <button
              type="button"
              class="dg-send-btn dg-send-btn-primary w-full"
              onclick={prepareLightningAddressPayment}
              disabled={loading || !!amountProblem}
            >
              {#if loading}
                <Spinner />
              {:else}
                Continue
              {/if}
            </button>
          </div>
        </div>
      {:else if parsed}
        <!-- Step 2 (Confirm): Clean summary card, zero keypad -->
        <div
          class="glass rounded-2xl p-5 sm:p-6 space-y-5 border border-white/10 dg-send-card"
          data-testid="send-confirm-step"
        >
          <div class="space-y-1 py-1">
            <p class="text-3xl sm:text-4xl font-bold text-white tracking-tight">
              <iconify-icon
                noobserver
                icon="ph:lightning-fill"
                class="text-yellow-300 align-middle"
                width="26"
              ></iconify-icon>
              {formatSats(confirmAmountSat)}
              <span class="text-lg font-semibold text-white/60">sats</span>
            </p>
            {#if rate > 0}
              <p class="text-sm text-white/55">
                ≈ {formatFiat(confirmAmountSat)}
              </p>
            {/if}
          </div>

          <div
            class="rounded-xl bg-black/25 border border-white/10 divide-y divide-white/10 text-sm text-left"
          >
            <div class="flex items-center justify-between gap-4 px-4 py-3">
              <span class="text-white/55 flex-shrink-0">To</span>
              <span
                class="text-white font-medium truncate text-right"
                title={payreq}
                data-testid="confirm-recipient">{recipientLabel}</span
              >
            </div>
            <div class="flex items-center justify-between gap-4 px-4 py-3">
              <span class="text-white/55">Amount</span>
              <span class="text-white font-mono">
                {formatSats(confirmAmountSat)} sats
              </span>
            </div>
            <div class="flex items-center justify-between gap-4 px-4 py-3">
              <span class="text-white/55">Network fee</span>
              <span class="text-white font-mono">
                {formatSats(confirmFeeSat)} sats
              </span>
            </div>
            <div class="flex items-center justify-between gap-4 px-4 py-3">
              <span class="text-white/75 font-semibold">Total</span>
              <span class="text-white font-mono font-bold">
                {formatSats(confirmTotalSat)} sats
              </span>
            </div>
            {#if comment.trim()}
              <div class="flex items-start justify-between gap-4 px-4 py-3">
                <span class="text-white/55 flex-shrink-0">Note</span>
                <span class="text-white/90 text-right break-words"
                  >{comment.trim()}</span
                >
              </div>
            {/if}
          </div>

          {#if isLightningAddress || isAmountlessInvoice}
            <div
              class="flex items-center justify-between text-xs text-white/55 px-1"
            >
              <span>
                Your Balance:
                <span class="text-white/80 font-medium"
                  >{formatSats($walletBalance)} sats</span
                >
              </span>
              <button
                type="button"
                class="text-dgen-aqua hover:underline font-medium"
                onclick={editAmount}
                disabled={loading}
              >
                Edit amount
              </button>
            </div>
          {:else}
            <p class="text-xs text-white/55 text-center">
              Your Balance:
              <span class="text-white/80 font-medium"
                >{formatSats($walletBalance)} sats</span
              >
            </p>
          {/if}

          <div class="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              class="dg-send-btn dg-send-btn-secondary w-full"
              onclick={() => history.back()}
              disabled={loading}
            >
              Cancel
            </button>
            <button
              type="button"
              class="dg-send-btn dg-send-btn-primary w-full"
              onclick={executeSend}
              disabled={loading || !preparedPayment || gateWaiting}
            >
              {#if loading}
                <Spinner />
              {:else}
                Send Payment
              {/if}
            </button>
          </div>
        </div>
      {:else}
        <div class="pt-2">
          <button
            type="button"
            class="dg-send-btn dg-send-btn-secondary w-full"
            onclick={() => history.back()}
          >
            Cancel
          </button>
        </div>
      {/if}
    </div>
  {:else}
    <div class="glass rounded-2xl p-6">
      <p class="text-white/60">Invalid payment request</p>
    </div>
  {/if}
</div>

<style>
  .alert {
    @apply p-4 rounded-xl;
  }

  .alert-error {
    @apply bg-red-500/20 border border-red-500/50 text-red-300;
  }

  .alert-info {
    @apply bg-blue-500/20 border border-blue-500/50 text-blue-200;
  }

  .glass {
    backdrop-filter: blur(12px);
  }

  .dg-send-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    height: 2.85rem;
    padding: 0 1rem;
    border-radius: 0.875rem;
    font-size: 0.925rem;
    font-weight: 600;
    white-space: nowrap;
    transition:
      opacity 0.15s ease,
      background-color 0.15s ease;
    cursor: pointer;
    text-decoration: none;
  }

  .dg-send-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .dg-send-btn-primary {
    background: linear-gradient(135deg, #74ebd5 0%, #5fe5d0 100%);
    color: #06231d;
    border: 1px solid transparent;
    font-weight: 700;
  }

  .dg-send-btn-primary:hover:not(:disabled) {
    background: linear-gradient(135deg, #8cf0de 0%, #74ebd5 100%);
  }

  .dg-send-btn-secondary {
    background: rgba(255, 255, 255, 0.08);
    color: rgba(255, 255, 255, 0.92);
    border: 1px solid rgba(255, 255, 255, 0.14);
  }

  .dg-send-btn-secondary:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.14);
  }

  .dg-send-note-input {
    height: 2.5rem;
    padding: 0 0.875rem;
    border-radius: 0.75rem;
    background: rgba(0, 0, 0, 0.35);
    border: 1px solid rgba(255, 255, 255, 0.18);
    color: #ffffff;
    font-size: 0.875rem;
    outline: none;
  }

  .dg-send-note-input:focus {
    border-color: rgba(116, 235, 213, 0.7);
  }

  .dg-ln-note-toggle {
    font-size: 0.825rem;
    color: rgba(255, 255, 255, 0.65);
    text-decoration: underline;
    text-underline-offset: 3px;
    padding: 0.15rem 0.4rem;
    cursor: pointer;
  }

  .dg-ln-note-toggle:hover {
    color: rgba(255, 255, 255, 0.9);
  }

  /* Calm keypad sizing on mobile */
  .dg-ln-numpad :global(.space-y-5 > * + *) {
    margin-top: 0.75rem;
  }

  .dg-ln-numpad :global(.grid.grid-cols-3 .btn) {
    height: 2.65rem;
    min-height: 2.65rem;
    border-radius: 0.75rem;
    font-size: 1.1rem;
  }

  .dg-ln-numpad :global(.grid.grid-cols-3) {
    gap: 0.45rem;
  }

  /* Compact vertical rhythm on short phones (360x640) so nothing clips */
  @media (max-width: 425px) and (max-height: 700px) {
    .dg-send-card {
      padding: 0.95rem !important;
    }
    .dg-send-card.space-y-5 > :global(* + *) {
      margin-top: 0.7rem;
    }
    .dg-ln-numpad :global(.space-y-5 > * + *) {
      margin-top: 0.45rem;
    }
    .dg-ln-numpad :global(.grid.grid-cols-3 .btn) {
      height: 2.2rem;
      min-height: 2.2rem;
      font-size: 1rem;
    }
    .dg-ln-numpad :global(.grid.grid-cols-3) {
      gap: 0.35rem;
    }
    .dg-send-btn {
      height: 2.6rem;
      font-size: 0.875rem;
    }
  }
</style>
