<script>
  /**
   * Asks for the PIN (if the account has one) or the account password before
   * a recovery phrase action. Checked by the server every time.
   * Optionally also asks the user to type a confirmation phrase.
   */
  import { onMount } from "svelte";
  import Pinpad from "$comp/Pinpad.svelte";
  import PasswordInput from "$comp/PasswordInput.svelte";
  import { reauthLimiter, reauthMethod, verifyReauth } from "$lib/reauth";

  let {
    user,
    title = "Confirm it's you",
    message = "",
    confirmText = "",
    onSuccess = () => {},
    onCancel = () => {},
  } = $props();

  const method = reauthMethod(user);
  let secret = $state("");
  let typed = $state("");
  let checking = $state(false);
  let errorText = $state("");
  let lockedMs = $state(0);
  let showPassword = $state(false);

  let typedOk = $derived(
    !confirmText || typed.trim().toUpperCase() === confirmText.toUpperCase(),
  );
  let secretOk = $derived(
    method === "pin" ? /^\d{6}$/.test(String(secret || "")) : !!secret,
  );

  onMount(() => {
    lockedMs = reauthLimiter.lockedForMs();
    const t = setInterval(() => (lockedMs = reauthLimiter.lockedForMs()), 1000);
    return () => clearInterval(t);
  });

  const submit = async (e) => {
    e?.preventDefault?.();
    errorText = "";
    if (lockedMs > 0 || checking) return;
    if (!typedOk) {
      errorText = `Type ${confirmText} to continue.`;
      return;
    }
    if (!secretOk) {
      errorText =
        method === "pin" ? "Enter your 6-digit PIN." : "Enter your password.";
      return;
    }

    checking = true;
    const ok = await verifyReauth(method, String(secret));
    checking = false;
    secret = "";

    if (ok) {
      reauthLimiter.reset();
      onSuccess();
      return;
    }
    reauthLimiter.recordFailure();
    lockedMs = reauthLimiter.lockedForMs();
    errorText =
      lockedMs > 0
        ? "Too many wrong attempts. Wait a minute and try again."
        : method === "pin"
          ? "Wrong PIN, try again."
          : "Wrong password, try again.";
  };
</script>

<div
  role="dialog"
  aria-modal="true"
  aria-labelledby="reauth-title"
  data-testid="reauth-prompt"
  class="fixed inset-0 z-[60] bg-black/70 backdrop-blur-xl flex items-center justify-center p-3 sm:p-4"
>
  <form
    onsubmit={submit}
    class="w-full max-w-lg glass bg-white/10 border-2 border-white/20 rounded-2xl p-4 sm:p-6 space-y-4 text-white max-h-[95vh] overflow-y-auto"
  >
    <h1 id="reauth-title" class="text-center text-xl sm:text-2xl font-bold">
      {title}
    </h1>
    {#if message}
      <p class="text-white/80 text-sm">{message}</p>
    {/if}

    {#if method === "pin"}
      <p class="text-white/70 text-sm text-center">Enter your PIN</p>
      <Pinpad bind:v={secret} cancel={onCancel} />
    {:else}
      <label class="block space-y-1">
        <span class="text-sm font-semibold">Account password</span>
        <PasswordInput
          id="reauth-password"
          name="reauth-password"
          bind:value={secret}
          bind:show={showPassword}
        />
      </label>
    {/if}

    {#if confirmText}
      <label class="block space-y-1">
        <span class="text-sm">Type <b>{confirmText}</b> to continue</span>
        <input
          class="w-full rounded-xl bg-white/10 border-2 border-white/20 p-3"
          name="reauth-confirm"
          autocomplete="off"
          bind:value={typed}
        />
      </label>
    {/if}

    {#if errorText}
      <p class="text-red-300 text-sm font-semibold" role="alert">
        {errorText}
      </p>
    {/if}

    <div class="flex flex-col sm:flex-row gap-3">
      <button
        type="submit"
        class="btn btn-accent grow"
        disabled={checking || lockedMs > 0}
      >
        {checking
          ? "Checking..."
          : lockedMs > 0
            ? `Try again in ${Math.ceil(lockedMs / 1000)}s`
            : "Confirm"}
      </button>
      <button type="button" class="btn grow" onclick={() => onCancel()}
        >Cancel</button
      >
    </div>
  </form>
</div>
