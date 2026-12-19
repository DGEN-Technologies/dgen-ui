<script>
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import FAQ from "$comp/FAQ.svelte";

  // Lets the chat launcher sit inside the reserved Back bar at the bottom,
  // so it never covers a question.
  onMount(() => {
    document.body.classList.add("dgen-faq-open");
    return () => document.body.classList.remove("dgen-faq-open");
  });
</script>

<svelte:head>
  <title>DGEN Wallet - FAQ</title>

  <meta
    name="description"
    content="Frequently asked questions about the DGEN wallet, Bitcoin, Lightning Network, swaps, fees, security, and self-custody."
  />

  <!-- Open Graph -->
  <meta property="og:title" content="DGEN Wallet - FAQ" />
  <meta
    property="og:description"
    content="Answers to common questions about DGEN wallet, Bitcoin, Lightning, swaps, security, and self-custody."
  />
  <meta property="og:type" content="website" />
</svelte:head>

<!-- The questions scroll inside their own area, which ends above the Back
     bar, so the floating Back button never covers a question or header. -->
<div class="faq-page">
  <div class="faq-scroll">
    <FAQ />
    <!-- Footer disclaimer at the end of the questions, above the Back bar. -->
    <div class="faq-disclaimer">
      <p>&copy; 2026 DGEN Technologies Corp. All rights reserved.</p>
      <p>DGEN never gives financial advice.</p>
    </div>
  </div>
  <div class="faq-back-bar z-10 flex justify-center pointer-events-none px-4">
    <button
      class="glass border-2 border-white/60 hover:border-white/90 hover:bg-white/30 shadow-2xl hover:shadow-white/20 rounded-full px-8 py-3 font-bold text-lg transition-all pointer-events-auto flex items-center gap-3"
      style="box-shadow: 0 0 30px rgba(255, 255, 255, 0.2);"
      onclick={() => goto("/")}
    >
      <iconify-icon icon="ph:arrow-left-bold" width="24"></iconify-icon>
      <span>Back</span>
    </button>
  </div>
</div>

<style>
  .faq-page {
    display: flex;
    flex-direction: column;
    height: 100vh;
    height: 100dvh;
    overflow: hidden;
  }

  .faq-scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }

  .faq-back-bar {
    flex: 0 0 auto;
    padding-top: 12px;
    padding-bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  }

  .faq-disclaimer {
    margin: 0 16px;
    padding: 24px 8px 32px;
    border-top: 1px solid rgba(255, 255, 255, 0.05);
    text-align: center;
  }

  .faq-disclaimer p {
    margin: 0;
    font-size: 0.75rem;
    line-height: 1.25rem;
    color: rgb(107, 114, 128);
  }

  .faq-disclaimer p + p {
    margin-top: 8px;
  }
</style>
