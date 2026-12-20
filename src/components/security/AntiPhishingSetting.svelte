<script lang="ts">
  import { onMount } from "svelte";
  import { CODE_MAX, getCode, setCode } from "$lib/security/antiPhishing";

  let saved = $state("");
  let draft = $state("");
  let message = $state("");

  onMount(() => {
    saved = getCode();
    draft = saved;
  });

  function save() {
    if (setCode(draft)) {
      saved = getCode();
      draft = saved;
      message =
        "Saved. You will see it on the sign-in and PIN screens on this device.";
    } else {
      message = "Use 3 to 32 letters, numbers or spaces.";
    }
  }

  function clear() {
    setCode(null);
    saved = "";
    draft = "";
    message = "Removed.";
  }
</script>

<div
  class="premium-card backdrop-blur-xl bg-white/5 border-2 border-white/10 p-4 sm:p-5 lg:p-6"
  data-testid="anti-phishing-setting"
>
  <div class="flex items-start gap-3 lg:gap-4">
    <div
      class="p-2.5 lg:p-3 rounded-2xl bg-gradient-to-br from-dgen-aqua to-dgen-purple flex-shrink-0"
    >
      <iconify-icon icon="ph:shield-check-bold" class="text-black" width="20"
      ></iconify-icon>
    </div>
    <div class="flex-1 min-w-0">
      <h3
        class="text-base sm:text-lg lg:text-xl font-bold gradient-text mb-1.5"
      >
        Anti-phishing code
      </h3>
      <p class="text-white/60 mb-4 text-xs sm:text-sm leading-relaxed">
        Pick a word or phrase only you know. It shows on the sign-in and PIN
        screens of the real DGEN Wallet on this device. A fake site cannot show
        it, so if it is missing, do not type anything.
      </p>
      <div class="flex flex-col sm:flex-row sm:items-center gap-2.5 w-full">
        <input
          type="text"
          class="w-full sm:flex-1 min-w-0 h-11 px-4 rounded-xl bg-black/40 border border-white/15 text-sm sm:text-base text-white placeholder:text-white/40 focus:outline-none focus:border-dgen-aqua/70 transition-colors"
          maxlength={CODE_MAX}
          placeholder="e.g. blue tiger 42"
          aria-label="Anti-phishing code"
          bind:value={draft}
        />
        <div class="flex items-center gap-2 sm:flex-shrink-0">
          <button
            type="button"
            class="flex-1 sm:flex-initial h-11 px-6 rounded-xl font-semibold text-sm bg-dgen-aqua text-black border-0 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
            disabled={!draft.trim() || draft.trim() === saved}
            onclick={save}>Save</button
          >
          {#if saved}
            <button
              type="button"
              class="h-11 px-4 rounded-xl font-medium text-sm bg-white/10 text-white/80 hover:bg-white/15 transition-colors"
              onclick={clear}>Remove</button
            >
          {/if}
        </div>
      </div>
      {#if message}
        <p class="text-xs mt-2.5 text-white/80" aria-live="polite">{message}</p>
      {/if}
    </div>
  </div>
</div>
