<script>
  import { browser } from "$app/environment";
  import {
    dismissGetStarted,
    getStartedOffersBackup,
    isGetStartedDismissed,
    shouldShowGetStarted,
  } from "$lib/getStartedCard";

  let {
    userId,
    username,
    balanceKnown = false,
    balanceSat = 0,
    backupConfirmed = true,
    backupBannerVisible = false,
    onBuy = () => {},
  } = $props();

  let dismissed = $state(true);

  $effect(() => {
    if (browser && userId) dismissed = isGetStartedDismissed(userId);
  });

  let visible = $derived(
    browser &&
      shouldShowGetStarted({
        dismissed,
        balanceKnown,
        balanceSat,
        backupConfirmed,
        backupBannerVisible,
      }),
  );
  let showBackup = $derived(
    getStartedOffersBackup({ backupConfirmed, backupBannerVisible }),
  );
  let showAdd = $derived(balanceKnown && balanceSat <= 0);

  const close = () => {
    dismissGetStarted(userId);
    dismissed = true;
  };
</script>

{#if visible}
  <div
    class="dg-get-started"
    data-testid="get-started-card"
    role="region"
    aria-label="Get started"
  >
    <button
      type="button"
      class="dg-get-started-x"
      onclick={close}
      aria-label="Dismiss"
    >
      ×
    </button>
    {#if showAdd}
      <p class="dg-get-started-title">Add Bitcoin to get started</p>
      <div class="dg-get-started-actions">
        <a
          class="dg-get-started-btn dg-get-started-primary"
          href="/{username}/receive">Receive</a
        >
        <button type="button" class="dg-get-started-btn" onclick={onBuy}
          >Buy Bitcoin</button
        >
      </div>
    {/if}
    {#if showBackup}
      <a class="dg-get-started-backup" href="/settings/security?backup=1"
        >Back up your 12 words</a
      >
    {/if}
  </div>
{/if}

<style>
  .dg-get-started {
    position: fixed;
    left: 12px;
    right: 12px;
    bottom: calc(env(safe-area-inset-bottom, 0px) + 72px);
    z-index: 35;
    max-width: 360px;
    margin-left: auto;
    padding: 12px 36px 12px 14px;
    border-radius: 16px;
    color: #f5f7fa;
    background: rgba(22, 25, 33, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
    -webkit-backdrop-filter: blur(16px);
    backdrop-filter: blur(16px);
  }
  @media (prefers-reduced-motion: no-preference) {
    .dg-get-started {
      animation: dg-get-started-in 0.5s ease-out 1;
    }
  }
  @keyframes dg-get-started-in {
    from {
      opacity: 0;
      transform: translateY(16px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
  @media (min-width: 768px) {
    .dg-get-started {
      left: auto;
      right: 24px;
      width: 320px;
    }
  }
  :global(body.dgen-install-open) .dg-get-started {
    bottom: calc(env(safe-area-inset-bottom, 0px) + 148px);
  }
  .dg-get-started-x {
    position: absolute;
    top: 6px;
    right: 8px;
    border: 0;
    background: transparent;
    color: rgba(245, 247, 250, 0.7);
    font-size: 20px;
    line-height: 1;
    cursor: pointer;
    padding: 4px;
  }
  .dg-get-started-title {
    margin: 0 0 10px;
    font-size: 14px;
    font-weight: 600;
  }
  .dg-get-started-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .dg-get-started-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 1 1 auto;
    min-width: 0;
    padding: 8px 12px;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.16);
    background: rgba(255, 255, 255, 0.08);
    color: #f5f7fa;
    font-size: 13px;
    font-weight: 600;
    text-align: center;
    text-decoration: none;
    cursor: pointer;
  }
  .dg-get-started-primary {
    background: #7c5cfc;
    border-color: transparent;
  }
  .dg-get-started-backup {
    display: inline-block;
    margin-top: 10px;
    font-size: 13px;
    color: #fde68a;
    text-decoration: underline;
  }
</style>
