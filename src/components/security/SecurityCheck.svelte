<script lang="ts">
  import { onMount } from "svelte";
  import {
    OFFICIAL_URL,
    getCode,
    isOfficialHost,
  } from "$lib/security/antiPhishing";

  let { action = "sign in" }: { action?: string } = $props();

  let code = $state("");
  let official = $state(true);
  let ready = $state(false);

  onMount(() => {
    official = isOfficialHost(window.location.hostname);
    // A copy of this page inside someone else's frame is also a fake.
    try {
      if (window.top !== window.self) official = false;
    } catch {
      official = false;
    }
    code = official ? getCode() : "";
    ready = true;
  });
</script>

{#if ready}
  {#if !official}
    <div
      class="rounded-xl border border-red-500 bg-red-500/15 p-3 text-sm text-red-200 my-3"
      role="alert"
      data-testid="phishing-warning"
    >
      <b>Warning: this is not the official DGEN Wallet address.</b> Do not enter
      your password, PIN or recovery phrase. The real wallet is only at
      <b>https://{OFFICIAL_URL}</b>.
    </div>
  {:else}
    <div
      class="rounded-xl border border-white/15 bg-white/5 p-3 text-xs my-3 flex flex-col gap-1"
      data-testid="security-check"
    >
      <span class="flex items-center gap-2">
        <iconify-icon icon="ph:lock-key-bold" width="16" class="text-dgen-aqua"
        ></iconify-icon>
        <span
          >Check your address bar shows <b>https://{OFFICIAL_URL}</b> before you
          {action}.</span
        >
      </span>
      {#if code}
        <span class="flex items-center gap-2" data-testid="anti-phishing-code">
          <iconify-icon
            icon="ph:shield-check-bold"
            width="16"
            class="text-dgen-aqua"
          ></iconify-icon>
          <span
            >Your anti-phishing code: <b class="text-dgen-aqua">{code}</b>. If
            it is missing or wrong, stop.</span
          >
        </span>
      {/if}
    </div>
  {/if}
{/if}
