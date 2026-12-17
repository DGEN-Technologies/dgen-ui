<script lang="ts">
  import { TERMS_VERSION } from "$lib/termsVersion";

  interface Props {
    onAccepted: () => void;
  }

  let { onAccepted }: Props = $props();

  let saving = $state(false);
  let errorMessage = $state("");

  async function accept() {
    if (saving) return;
    saving = true;
    errorMessage = "";
    try {
      const res = await fetch("/api/backend/terms/accept", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ termsVersion: TERMS_VERSION }),
      });
      if (!res.ok) throw new Error("Request failed");
      onAccepted();
    } catch (e) {
      errorMessage =
        "We could not save your acceptance. Please check your connection and try again.";
    } finally {
      saving = false;
    }
  }
</script>

<div
  class="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4"
>
  <div
    class="glass w-full max-w-md rounded-3xl border border-white/10 bg-black/80 p-6 md:p-8 text-white"
    role="dialog"
    aria-modal="true"
    aria-labelledby="terms-reaccept-title"
  >
    <h2 id="terms-reaccept-title" class="text-xl md:text-2xl font-bold">
      Our terms have been updated
    </h2>
    <p class="mt-3 text-sm md:text-base text-white/80 leading-relaxed">
      Please review and accept the updated
      <a
        href="/terms"
        target="_blank"
        rel="noopener noreferrer"
        class="underline underline-offset-4 text-white"
        >Terms &amp; Conditions</a
      >
      and
      <a
        href="/privacy"
        target="_blank"
        rel="noopener noreferrer"
        class="underline underline-offset-4 text-white">Privacy Policy</a
      >
      to keep using your wallet.
    </p>

    {#if errorMessage}
      <p class="mt-4 text-sm text-red-300" role="alert">{errorMessage}</p>
    {/if}

    <button
      type="button"
      class="mt-6 w-full px-5 py-3 rounded-2xl font-semibold text-white transition-all disabled:opacity-60"
      style="background: linear-gradient(135deg, #74EBD5 0%, #9688DD 100%);"
      onclick={accept}
      disabled={saving}
    >
      {saving ? "Saving..." : "Accept"}
    </button>
  </div>
</div>
