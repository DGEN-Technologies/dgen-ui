<script>
  import SecurityCheck from "$comp/security/SecurityCheck.svelte";
  /**
   * PIN screen shown before the wallet opens (security review H1).
   *
   * - "enter": the account has a PIN. The server checks it and, if right,
   *   releases the secret that opens the wallet on this device.
   * - "create": the account has no PIN yet (new users, and existing users on
   *   their first open after this change). Nothing about the wallet changes.
   * - "forgot": set a new PIN after confirming the account password (and 2FA
   *   code). The wallet key does not change, so the wallet keeps opening.
   *
   * The PIN and the secret are never stored on the device.
   */
  import { onDestroy, onMount } from "svelte";
  import { clearCachedBalance } from "$lib/perf/balanceCache";
  import { pin as pinStore } from "$lib/store";

  let {
    user,
    onUnlocked = () => {},
    // Settings "Change PIN" opens this screen in "forgot" mode with a cancel.
    initialMode = null,
    onCancel = null,
  } = $props();

  const PIN_MEMORY_SECONDS = 5 * 60;

  let mode = $state(initialMode || (user?.haspin ? "enter" : "create"));
  let pin = $state("");
  let pin2 = $state("");
  let password = $state("");
  let token = $state("");
  let busy = $state(false);
  let errorText = $state("");
  let offline = $state(false);
  let lockedUntil = $state(0);
  let now = $state(Date.now());
  let tick = null;

  const userId = () => user?.id || user?.username;
  const digits = (v) =>
    String(v || "")
      .replace(/\D/g, "")
      .slice(0, 6);
  let lockSeconds = $derived(
    Math.max(0, Math.ceil((lockedUntil - now) / 1000)),
  );

  const startTick = () => {
    if (tick) return;
    tick = setInterval(() => {
      now = Date.now();
      if (lockedUntil && now >= lockedUntil) {
        lockedUntil = 0;
        errorText = "";
        clearInterval(tick);
        tick = null;
      }
    }, 1000);
  };

  onMount(() => {
    // Preload and compile Spark + Liquid WASM while the user enters their PIN
    // so cold-start downloads overlap typing instead of blocking post-PIN load.
    const warmWasm = () => {
      void import("$lib/rails/spark")
        .then((m) => m.preloadSparkWasm?.())
        .catch(() => {});
      void import("$lib/walletService")
        .then((m) => m.preloadLiquidWasm?.())
        .catch(() => {});
    };
    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      window.requestIdleCallback(warmWasm, { timeout: 300 });
    } else {
      setTimeout(warmWasm, 50);
    }
  });

  onDestroy(() => tick && clearInterval(tick));

  const formatWait = (s) =>
    s < 90 ? `${s} seconds` : `${Math.ceil(s / 60)} minutes`;

  const rememberPin = (value) => {
    // Kept in memory only, so payments right after opening do not ask again.
    pinStore.set(value);
    setTimeout(() => {
      pinStore.update((v) => (v === value ? undefined : v));
    }, PIN_MEMORY_SECONDS * 1000);
  };

  const handleError = (e) => {
    const f = e?.failure;
    offline = f?.kind === "offline" || f?.kind === "server";
    if (f?.kind === "locked") {
      lockedUntil = Date.now() + f.retryAfter * 1000;
      now = Date.now();
      startTick();
    }
    if (f?.kind === "no-pin") {
      mode = "create";
    }
    errorText = e?.message || "Something went wrong. Try again.";
  };

  const unlock = async (value) => {
    const { unlockWithPin } = await import("$lib/walletUnlock");
    await unlockWithPin(userId(), value);
    rememberPin(value);
    pin = "";
    pin2 = "";
    password = "";
    token = "";
    onUnlocked();
  };

  const submitEnter = async (e) => {
    e?.preventDefault();
    if (busy || lockSeconds > 0) return;
    if (!/^\d{6}$/.test(pin)) {
      errorText = "Enter your 6-digit PIN.";
      return;
    }
    busy = true;
    errorText = "";
    offline = false;
    try {
      await unlock(pin);
    } catch (err) {
      const kind = err?.failure?.kind;
      if (kind === "invalid" || kind === "locked") pin = "";
      handleError(err);
    } finally {
      busy = false;
    }
  };

  const submitCreate = async (e) => {
    e?.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(pin)) {
      errorText = "Choose 6 digits.";
      return;
    }
    if (pin !== pin2) {
      errorText = "The two PINs do not match.";
      return;
    }
    busy = true;
    errorText = "";
    offline = false;
    try {
      const { createPin } = await import("$lib/walletUnlock");
      await createPin(pin);
      await unlock(pin);
    } catch (err) {
      handleError(err);
    } finally {
      busy = false;
    }
  };

  const submitForgot = async (e) => {
    e?.preventDefault();
    if (busy) return;
    if (!password) {
      errorText = "Enter your account password.";
      return;
    }
    if (user?.twofa && !/^\d{6}$/.test(token)) {
      errorText = "Enter the 6-digit code from your authenticator app.";
      return;
    }
    if (!/^\d{6}$/.test(pin) || pin !== pin2) {
      errorText = "Choose a new 6-digit PIN and type it twice.";
      return;
    }
    busy = true;
    errorText = "";
    offline = false;
    try {
      const { resetPin } = await import("$lib/walletUnlock");
      await resetPin({ password, token: token || undefined, newpin: pin });
      lockedUntil = 0;
      await unlock(pin);
    } catch (err) {
      handleError(err);
    } finally {
      busy = false;
    }
  };

  const switchMode = (m) => {
    mode = m;
    pin = "";
    pin2 = "";
    password = "";
    token = "";
    errorText = "";
    offline = false;
  };

  const logout = () => {
    clearCachedBalance();
    window.location.href = "/logout";
  };
</script>

<div
  class="fixed inset-0 z-[110] bg-black/80 backdrop-blur-xl overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-6"
  role="dialog"
  aria-modal="true"
  aria-labelledby="wallet-unlock-title"
  data-testid="wallet-unlock"
>
  <div
    class="w-full max-w-md glass bg-white/10 border-2 border-white/20 rounded-2xl p-4 sm:p-6 space-y-5 text-white mt-10 sm:mt-0"
  >
    {#if mode === "enter"}
      <h1 id="wallet-unlock-title" class="text-2xl font-bold text-center">
        Enter your PIN
      </h1>
      <p class="text-white/80 text-center">
        Your PIN opens your wallet on this device.
      </p>
      <SecurityCheck />
      <form class="space-y-4" onsubmit={submitEnter}>
        <input
          class="input input-bordered input-lg w-full text-center text-3xl tracking-[0.5em] bg-white/5 text-white"
          type="password"
          inputmode="numeric"
          autocomplete="off"
          maxlength="6"
          placeholder="••••••"
          aria-label="6-digit PIN"
          data-testid="unlock-pin"
          value={pin}
          oninput={(e) => {
            pin = digits(e.currentTarget.value);
            e.currentTarget.value = pin;
            if (pin.length === 6) submitEnter();
          }}
          disabled={busy || lockSeconds > 0}
        />
        <button
          type="submit"
          class="btn btn-accent w-full"
          data-testid="unlock-submit"
          disabled={busy || lockSeconds > 0 || pin.length !== 6}
        >
          {busy ? "Checking..." : "Open wallet"}
        </button>
      </form>
    {:else if mode === "create"}
      <h1 id="wallet-unlock-title" class="text-2xl font-bold text-center">
        Set a PIN
      </h1>
      <p class="text-white/80">
        Your wallet now needs a 6-digit PIN each time you open it. This keeps
        your recovery phrase safe even if someone copies this device's storage.
        Your wallet and funds stay exactly as they are.
      </p>
      <form class="space-y-3" onsubmit={submitCreate}>
        <input
          class="input input-bordered input-lg w-full text-center text-3xl tracking-[0.5em] bg-white/5 text-white"
          type="password"
          inputmode="numeric"
          autocomplete="new-password"
          maxlength="6"
          placeholder="••••••"
          aria-label="New 6-digit PIN"
          data-testid="create-pin"
          value={pin}
          oninput={(e) => {
            pin = digits(e.currentTarget.value);
            e.currentTarget.value = pin;
          }}
          disabled={busy}
        />
        <input
          class="input input-bordered input-lg w-full text-center text-3xl tracking-[0.5em] bg-white/5 text-white"
          type="password"
          inputmode="numeric"
          autocomplete="new-password"
          maxlength="6"
          placeholder="••••••"
          aria-label="Type the PIN again"
          data-testid="create-pin-confirm"
          value={pin2}
          oninput={(e) => {
            pin2 = digits(e.currentTarget.value);
            e.currentTarget.value = pin2;
          }}
          disabled={busy}
        />
        <p class="text-white/60 text-sm">
          Pick something you will remember. If you forget it, you can set a new
          one with your account password.
        </p>
        <button
          type="submit"
          class="btn btn-accent w-full"
          data-testid="create-pin-submit"
          disabled={busy || pin.length !== 6 || pin2.length !== 6}
        >
          {busy ? "Saving..." : "Set PIN and open wallet"}
        </button>
      </form>
    {:else}
      <h1 id="wallet-unlock-title" class="text-2xl font-bold text-center">
        {onCancel ? "Change your PIN" : "Forgot your PIN?"}
      </h1>
      <p class="text-white/80">
        Confirm it is you with your account password{user?.twofa
          ? " and your 2FA code"
          : ""}, then choose a new PIN.
      </p>
      <p class="text-white/70 text-sm">
        Your wallet stays on this device and opens with the new PIN. You will
        only need your 12-word recovery phrase if the wallet still cannot be
        opened afterwards, for example if this browser's storage was cleared.
      </p>
      <form class="space-y-3" onsubmit={submitForgot}>
        <input
          class="input input-bordered w-full bg-white/5 text-white"
          type="password"
          autocomplete="current-password"
          placeholder="Account password"
          aria-label="Account password"
          data-testid="forgot-password"
          bind:value={password}
          disabled={busy}
        />
        {#if user?.twofa}
          <input
            class="input input-bordered w-full bg-white/5 text-white"
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="6"
            placeholder="2FA code"
            aria-label="2FA code"
            value={token}
            oninput={(e) => {
              token = digits(e.currentTarget.value);
              e.currentTarget.value = token;
            }}
            disabled={busy}
          />
        {/if}
        <input
          class="input input-bordered w-full text-center text-2xl tracking-[0.4em] bg-white/5 text-white"
          type="password"
          inputmode="numeric"
          autocomplete="new-password"
          maxlength="6"
          placeholder="New PIN"
          aria-label="New 6-digit PIN"
          data-testid="forgot-new-pin"
          value={pin}
          oninput={(e) => {
            pin = digits(e.currentTarget.value);
            e.currentTarget.value = pin;
          }}
          disabled={busy}
        />
        <input
          class="input input-bordered w-full text-center text-2xl tracking-[0.4em] bg-white/5 text-white"
          type="password"
          inputmode="numeric"
          autocomplete="new-password"
          maxlength="6"
          placeholder="New PIN again"
          aria-label="Type the new PIN again"
          data-testid="forgot-new-pin-confirm"
          value={pin2}
          oninput={(e) => {
            pin2 = digits(e.currentTarget.value);
            e.currentTarget.value = pin2;
          }}
          disabled={busy}
        />
        <button
          type="submit"
          class="btn btn-accent w-full"
          data-testid="forgot-submit"
          disabled={busy}
        >
          {busy ? "Saving..." : "Set new PIN"}
        </button>
      </form>
    {/if}

    {#if lockSeconds > 0}
      <p class="text-yellow-300 text-center" role="alert">
        Too many wrong PINs. Try again in {formatWait(lockSeconds)}.
      </p>
    {:else if errorText}
      <p
        class="text-red-300 text-center"
        role="alert"
        data-testid="unlock-error"
      >
        {errorText}
      </p>
    {/if}

    {#if offline}
      <button
        type="button"
        class="btn w-full"
        data-testid="unlock-retry"
        onclick={() =>
          mode === "enter"
            ? submitEnter()
            : mode === "create"
              ? submitCreate()
              : submitForgot()}
        disabled={busy}
      >
        Try again
      </button>
    {/if}

    <div class="flex flex-col items-center gap-2 pt-1">
      {#if mode === "enter"}
        <button
          type="button"
          class="text-sm text-white/70 underline"
          data-testid="forgot-pin"
          onclick={() => switchMode("forgot")}>Forgot PIN?</button
        >
      {:else if mode === "forgot" && !onCancel}
        <button
          type="button"
          class="text-sm text-white/70 underline"
          onclick={() => switchMode("enter")}>Back to PIN</button
        >
      {/if}
      {#if onCancel}
        <button
          type="button"
          class="btn w-full"
          onclick={onCancel}
          disabled={busy}>Cancel</button
        >
      {:else}
        <button
          type="button"
          class="text-sm text-white/60 underline"
          onclick={logout}>Log out</button
        >
      {/if}
    </div>
  </div>
</div>
