<script>
  /**
   * Wallet setup and recovery screen.
   *
   * Shown by the app layout whenever the stored wallet is not usable, and by
   * Settings > Security to replace a wallet. It is the ONLY place a new
   * recovery phrase is generated, and only after the user asks for one.
   *
   * "Create a new wallet" saves the new phrase straight away so the wallet
   * opens and works at once (the Trust Wallet way). Backing up the 12 words
   * (show them, tick, type back 3) is offered afterwards: from the home
   * banner, Settings > Security, and right before money first comes in.
   *
   * status:
   * - "none": no wallet on this device and none known for this account.
   * - "missing": this account (or this device) had a wallet, but it is not
   *   stored here. Restore it with the recovery phrase.
   * - "unreadable": a wallet is stored here but could not be opened. It is
   *   kept untouched; restore with the recovery phrase or retry.
   * - "unavailable": browser storage could not be opened at all.
   * - "replace": started from Settings to replace the current wallet.
   * - "backup": back up the CURRENT wallet's phrase (passed in `mnemonic`).
   *   Nothing is saved; passing the check marks the backup as confirmed.
   */
  import { onDestroy } from "svelte";
  import { phraseWords, wrongBackupWords } from "$lib/backupCheck";
  import { clearBackupConfirmed, setBackupConfirmed } from "$lib/backupStatus";

  let {
    user,
    status = "none",
    onRetry = () => {},
    onComplete = () => {},
    onCancel = null,
    mnemonic = "",
  } = $props();

  const START_OVER_TEXT = "START A NEW WALLET";

  let step = $state(
    status === "replace" || status === "backup" ? "create-show" : "intro",
  );
  let phrase = $state(status === "backup" ? mnemonic : "");
  let backedUp = $state(false);
  let checks = $state([]);
  let answers = $state({});
  // Positions that failed the last check, highlighted so the user fixes
  // only those instead of guessing which one was off.
  let wrongChecks = $state([]);
  let restoreInput = $state("");
  let startOverText = $state("");
  let busy = $state(false);
  let errorText = $state("");
  // True when the save may replace a stored record (it is archived first).
  let replaceExisting = $state(status === "replace");

  let words = $derived(phraseWords(phrase));

  const userId = () => user?.id || user?.username;

  const pickChecks = (count) => {
    const picked = [];
    const rnd = new Uint32Array(1);
    while (picked.length < Math.min(count, words.length)) {
      crypto.getRandomValues(rnd);
      const idx = rnd[0] % words.length;
      if (!picked.includes(idx)) picked.push(idx);
    }
    return picked.sort((a, b) => a - b);
  };

  const startCreate = async (replace = false) => {
    errorText = "";
    replaceExisting = replace || status === "replace";
    const { generateMnemonic } = await import("$lib/walletService");
    phrase = generateMnemonic();
    backedUp = false;
    answers = {};
    if (status === "replace") {
      // Replacing a wallet from Settings keeps the full backup check first.
      step = "create-show";
      return;
    }
    // A brand new wallet is saved right away so it works at once. The
    // backup check is offered later and the home banner stays until then.
    busy = true;
    try {
      await save(phrase, replaceExisting);
      phrase = "";
      clearBackupConfirmed(userId());
      onComplete({ created: true });
    } catch (e) {
      phrase = "";
      console.error("[WalletSetup] Could not save new wallet:", e?.name);
      errorText =
        e?.code === "WALLET_EXISTS"
          ? "A different wallet is already saved on this device, so nothing was changed."
          : "The wallet could not be created. Nothing was changed. Please try again.";
    } finally {
      busy = false;
    }
  };

  if (status === "replace") {
    startCreate(true);
  }

  const goVerify = () => {
    if (!backedUp) return;
    checks = pickChecks(3);
    answers = {};
    wrongChecks = [];
    errorText = "";
    step = "create-verify";
  };

  const save = async (mnemonic, replace) => {
    const walletService = await import("$lib/walletService");
    const id = userId();
    const password = await walletService.getWalletPassword(id);
    await walletService.saveMnemonic(mnemonic, password, id, {
      replaceExisting: replace,
    });
  };

  const finishCreate = async () => {
    errorText = "";
    const wrong = wrongBackupWords(words, checks, answers);
    wrongChecks = wrong;
    if (wrong.length) {
      errorText =
        wrong.length === 1
          ? `Word #${wrong[0] + 1} does not match. Check your written copy.`
          : `${wrong.length} words do not match. Check your written copy.`;
      return;
    }

    if (status === "backup") {
      // The phrase is already saved; this only confirms the written copy.
      setBackupConfirmed(userId());
      phrase = "";
      onComplete({ backedUp: true });
      return;
    }

    busy = true;
    try {
      await save(phrase, replaceExisting);
      phrase = "";
      setBackupConfirmed(userId());
      onComplete({ created: true });
    } catch (e) {
      console.error("[WalletSetup] Could not save new wallet:", e?.name);
      errorText =
        e?.code === "WALLET_EXISTS"
          ? "A different wallet is already saved on this device, so nothing was changed."
          : "The wallet could not be saved. Nothing was changed. Please try again.";
    } finally {
      busy = false;
    }
  };

  const finishRestore = async () => {
    errorText = "";
    const { validateMnemonic } = await import("$lib/walletService");
    const { normalizePhrase } = await import("$lib/walletVault");
    const input = normalizePhrase(restoreInput || "");
    const count = input ? input.split(" ").length : 0;
    if (count !== 12 && count !== 24) {
      errorText = "Your recovery phrase should be 12 or 24 words.";
      return;
    }
    if (!validateMnemonic(input)) {
      errorText =
        "That recovery phrase is not valid. Check each word and the order.";
      return;
    }

    busy = true;
    try {
      // A missing wallet has no record to replace. An unreadable one is
      // archived (kept on this device) before the restored phrase is saved.
      await save(input, status === "unreadable" || status === "replace");
      restoreInput = "";
      // Restoring means the user has their 12 words written down.
      setBackupConfirmed(userId());
      onComplete({ restored: true });
    } catch (e) {
      console.error("[WalletSetup] Restore failed:", e?.name);
      errorText =
        e?.code === "WALLET_EXISTS"
          ? "A different wallet is already saved on this device, so nothing was changed."
          : "The wallet could not be restored. Nothing was changed. Please try again.";
    } finally {
      busy = false;
    }
  };

  const confirmStartOver = () => {
    if (startOverText.trim().toUpperCase() !== START_OVER_TEXT) {
      errorText = `Type ${START_OVER_TEXT} to continue.`;
      return;
    }
    startOverText = "";
    startCreate(status === "unreadable");
  };

  const logout = () => {
    window.location.href = "/logout";
  };

  onDestroy(() => {
    phrase = "";
    restoreInput = "";
    answers = {};
  });
</script>

<div
  class="fixed inset-0 z-[70] bg-black/80 backdrop-blur-xl overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-6"
  role="dialog"
  aria-modal="true"
  aria-labelledby="wallet-setup-title"
  data-testid="wallet-setup"
  data-status={status}
>
  <div
    class="w-full max-w-xl glass bg-white/10 border-2 border-white/20 rounded-2xl p-4 sm:p-6 space-y-5 text-white"
  >
    {#if step === "intro"}
      {#if status === "none"}
        <h1 id="wallet-setup-title" class="text-2xl font-bold text-center">
          Set up your wallet
        </h1>
        <p class="text-white/80">
          Your wallet is stored only on this device. Create a new wallet, or
          restore one you already have with its recovery phrase.
        </p>
        <p class="text-white/80 text-sm" data-testid="account-wallet-note">
          Your username and password open your account. Your money is tied to
          your 12 words. To use this wallet on a new phone or browser, you need
          your 12 words.
        </p>
        <div class="flex flex-col gap-3">
          <button
            type="button"
            class="btn btn-accent w-full"
            disabled={busy}
            onclick={() => startCreate(false)}
            >{busy ? "Creating your wallet..." : "Create a new wallet"}</button
          >
          <button
            type="button"
            class="btn w-full"
            onclick={() => (step = "restore")}>I have a recovery phrase</button
          >
        </div>
      {:else if status === "missing"}
        <h1 id="wallet-setup-title" class="text-2xl font-bold text-center">
          Restore your wallet
        </h1>
        <p class="text-white/80">
          This account already has a wallet, but it is not saved in this browser
          or on this device. Enter your 12-word recovery phrase to restore it.
        </p>
        <p class="text-white/80 text-sm" data-testid="account-wallet-note">
          Your username and password open your account. Your money is tied to
          your 12 words. To use this wallet on a new phone or browser, you need
          your 12 words.
        </p>
        <p class="text-white/60 text-sm">
          Still have the device or browser you used before? Open DGEN there and
          back up your recovery phrase from Settings, Security first.
        </p>
        <div class="flex flex-col gap-3">
          <button
            type="button"
            class="btn btn-accent w-full"
            onclick={() => (step = "restore")}
            >Restore with recovery phrase</button
          >
          <button type="button" class="btn w-full" onclick={logout}
            >Log out</button
          >
          <button
            type="button"
            class="text-sm text-white/60 underline"
            onclick={() => {
              errorText = "";
              step = "start-over";
            }}>I lost my recovery phrase</button
          >
        </div>
      {:else if status === "unreadable"}
        <h1 id="wallet-setup-title" class="text-2xl font-bold text-center">
          We could not open your wallet
        </h1>
        <p class="text-white/80">
          Your wallet is saved on this device but could not be unlocked right
          now. Nothing has been deleted or replaced. Try again, or restore it
          with your 12-word recovery phrase.
        </p>
        <div class="flex flex-col gap-3">
          <button type="button" class="btn btn-accent w-full" onclick={onRetry}
            >Try again</button
          >
          <button
            type="button"
            class="btn w-full"
            onclick={() => (step = "restore")}
            >Restore with recovery phrase</button
          >
          <button type="button" class="btn w-full" onclick={logout}
            >Log out</button
          >
          <button
            type="button"
            class="text-sm text-white/60 underline"
            onclick={() => {
              errorText = "";
              step = "start-over";
            }}>I lost my recovery phrase</button
          >
        </div>
      {:else}
        <h1 id="wallet-setup-title" class="text-2xl font-bold text-center">
          Wallet storage is not available
        </h1>
        <p class="text-white/80">
          This browser did not let DGEN open its secure storage (this can happen
          in private browsing). Nothing has been changed. Try again, or use a
          regular browser window.
        </p>
        <div class="flex flex-col gap-3">
          <button type="button" class="btn btn-accent w-full" onclick={onRetry}
            >Try again</button
          >
          <button type="button" class="btn w-full" onclick={logout}
            >Log out</button
          >
        </div>
      {/if}
    {:else if step === "create-show"}
      <h1 id="wallet-setup-title" class="text-2xl font-bold text-center">
        {status === "backup"
          ? "Back up your 12 words"
          : "Write down your recovery phrase"}
      </h1>
      <p class="text-white/80">
        These 12 words are the only way to recover your wallet if you lose this
        device or browser data. Write them on paper, in order, and keep them
        somewhere safe. Never share them with anyone.
      </p>
      <ol
        class="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-black/40 rounded-xl p-3 border border-white/20"
        data-testid="new-recovery-phrase"
      >
        {#each words as w, i}
          <li class="flex gap-2 font-mono" data-word-index={i + 1}>
            <span class="text-white/50 select-none">{i + 1}.</span>
            <span class="font-semibold">{w}</span>
          </li>
        {/each}
      </ol>
      <label class="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          class="checkbox checkbox-accent mt-1"
          bind:checked={backedUp}
          name="backed-up"
        />
        <span class="text-sm"
          >I have written down all 12 words in order and stored them safely.</span
        >
      </label>
      <div class="flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          class="btn btn-accent grow"
          disabled={!backedUp}
          onclick={goVerify}>Continue</button
        >
        {#if onCancel}
          <button type="button" class="btn grow" onclick={() => onCancel()}
            >Cancel</button
          >
        {:else if status !== "replace"}
          <button
            type="button"
            class="btn grow"
            onclick={() => {
              phrase = "";
              step = "intro";
            }}>Back</button
          >
        {/if}
      </div>
    {:else if step === "create-verify"}
      <h1 id="wallet-setup-title" class="text-2xl font-bold text-center">
        Confirm your backup
      </h1>
      <p class="text-white/80">
        Type these words from your written copy to show it is correct.
      </p>
      <form
        class="space-y-3"
        onsubmit={(e) => {
          e.preventDefault();
          finishCreate();
        }}
      >
        {#each checks as i}
          <label class="block space-y-1">
            <span class="text-sm font-semibold">Word #{i + 1}</span>
            <input
              class="w-full rounded-xl bg-white/10 border-2 border-white/20 p-3"
              name={`verify-word-${i + 1}`}
              autocomplete="off"
              autocapitalize="off"
              autocorrect="off"
              spellcheck="false"
              aria-invalid={wrongChecks.includes(i)}
              class:border-red-500={wrongChecks.includes(i)}
              oninput={() => (wrongChecks = wrongChecks.filter((w) => w !== i))}
              bind:value={answers[i]}
            />
          </label>
        {/each}
        <div class="flex flex-col sm:flex-row gap-3">
          <button type="submit" class="btn btn-accent grow" disabled={busy}
            >{busy ? "Saving..." : "Confirm and finish"}</button
          >
          <button
            type="button"
            class="btn grow"
            disabled={busy}
            onclick={() => {
              errorText = "";
              step = "create-show";
            }}>Show my words again</button
          >
        </div>
      </form>
    {:else if step === "restore"}
      <h1 id="wallet-setup-title" class="text-2xl font-bold text-center">
        Restore with recovery phrase
      </h1>
      <p class="text-white/80">
        Enter your 12 or 24 words in order, separated by spaces.
      </p>
      <form
        class="space-y-3"
        onsubmit={(e) => {
          e.preventDefault();
          finishRestore();
        }}
      >
        <textarea
          class="w-full h-32 rounded-xl bg-white/10 border-2 border-white/20 p-3 font-mono"
          name="recovery-phrase"
          placeholder="Enter your 12 words"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          bind:value={restoreInput}
        ></textarea>
        <div class="flex flex-col sm:flex-row gap-3">
          <button type="submit" class="btn btn-accent grow" disabled={busy}
            >{busy ? "Restoring..." : "Restore my wallet"}</button
          >
          <button
            type="button"
            class="btn grow"
            disabled={busy}
            onclick={() => {
              restoreInput = "";
              errorText = "";
              if (onCancel) onCancel();
              else step = "intro";
            }}>Back</button
          >
        </div>
      </form>
    {:else if step === "start-over"}
      <h1 id="wallet-setup-title" class="text-2xl font-bold text-center">
        Start a new wallet?
      </h1>
      <div class="bg-red-500/20 border-2 border-red-500/50 rounded-xl p-3">
        <p class="font-bold">
          Funds in your previous wallet can only be reached with its recovery
          phrase.
        </p>
        <p class="text-sm text-white/80 mt-1">
          A new wallet will not contain them. If you might still find your
          phrase, or still have the old device, stop here.
          {#if status === "unreadable"}
            The wallet saved on this device will be kept (archived), not
            deleted.
          {/if}
        </p>
      </div>
      <label class="block space-y-1">
        <span class="text-sm">Type <b>{START_OVER_TEXT}</b> to continue</span>
        <input
          class="w-full rounded-xl bg-white/10 border-2 border-white/20 p-3"
          name="start-over-confirm"
          autocomplete="off"
          bind:value={startOverText}
        />
      </label>
      <div class="flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          class="btn btn-error grow"
          onclick={confirmStartOver}>Start a new wallet</button
        >
        <button
          type="button"
          class="btn grow"
          onclick={() => {
            startOverText = "";
            errorText = "";
            step = "intro";
          }}>Go back</button
        >
      </div>
    {/if}

    {#if errorText}
      <p
        class="text-red-300 text-sm font-semibold"
        role="alert"
        data-testid="wallet-setup-error"
      >
        {errorText}
      </p>
    {/if}
  </div>
</div>
