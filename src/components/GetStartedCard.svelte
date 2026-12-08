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

  $effect(() => {
    if (!browser) return;
    document.body.classList.toggle("dgen-get-started-open", !!visible);
    return () => document.body.classList.remove("dgen-get-started-open");
  });
</script>

{#if visible}
  <div
    class="dg-get-started"
    data-testid="get-started-card"
    data-install-protect
    role="region"
    aria-label="Get started"
  >
    <div class="dg-get-started-in">
      <button
        type="button"
        class="dg-get-started-x"
        onclick={close}
        aria-label="Dismiss"
      >
        ×
      </button>
      {#if showAdd}
        <div class="dg-get-started-head">
          <div class="dg-get-started-coin" aria-hidden="true">
            <span class="dg-get-started-halo"></span>
            <span class="dg-get-started-ring"></span>
            <img src="/images/bitcoin.png" alt="" width="36" height="36" />
          </div>
          <p class="dg-get-started-title">Add Bitcoin to get started</p>
        </div>
        <div class="dg-get-started-actions">
          <a
            class="dg-get-started-btn dg-get-started-primary"
            href="/{username}/receive"
          >
            <iconify-icon icon="ph:arrow-down-bold" width="15"></iconify-icon>
            Receive</a
          >
          <button
            type="button"
            class="dg-get-started-btn dg-get-started-glass"
            onclick={onBuy}>Buy Bitcoin</button
          >
        </div>
      {/if}
      {#if showBackup}
        <a class="dg-get-started-backup" href="/settings/security?backup=1"
          >Back up your 12 words</a
        >
      {/if}
    </div>
  </div>
{/if}

<style>
  /* Option A: glass card with an aqua-to-violet gradient edge and a glowing
     Bitcoin coin on the left. */
  .dg-get-started {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 100%;
    margin: 0;
    padding: 1.5px;
    border-radius: 18px;
    color: #f5f7fa;
    background: linear-gradient(120deg, #74ebd5 0%, #5fe5d0 40%, #9688dd 100%);
    box-shadow:
      0 10px 30px rgba(0, 0, 0, 0.35),
      0 0 26px rgba(116, 235, 213, 0.2),
      0 0 30px rgba(150, 136, 221, 0.18);
  }
  .dg-get-started-in {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px 12px 12px;
    border-radius: 16.5px;
    overflow: hidden;
    background: linear-gradient(
      135deg,
      rgba(16, 26, 36, 0.94) 0%,
      rgba(22, 22, 44, 0.94) 100%
    );
    -webkit-backdrop-filter: blur(16px);
    backdrop-filter: blur(16px);
  }
  .dg-get-started-in::before {
    content: "";
    position: absolute;
    left: -30px;
    top: -30px;
    width: 120px;
    height: 120px;
    border-radius: 50%;
    background: radial-gradient(
      circle,
      rgba(247, 147, 26, 0.26),
      rgba(247, 147, 26, 0) 70%
    );
    pointer-events: none;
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
  .dg-get-started-head {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 0 18px;
  }
  .dg-get-started-head:empty {
    display: none;
  }
  .dg-get-started-coin {
    position: relative;
    flex: none;
    width: 40px;
    height: 40px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .dg-get-started-ring {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    padding: 1.5px;
    background: linear-gradient(135deg, #74ebd5, #9688dd);
    -webkit-mask:
      linear-gradient(#000 0 0) content-box,
      linear-gradient(#000 0 0);
    -webkit-mask-composite: xor;
    mask:
      linear-gradient(#000 0 0) content-box,
      linear-gradient(#000 0 0);
    mask-composite: exclude;
  }
  .dg-get-started-halo {
    position: absolute;
    inset: 4px;
    border-radius: 50%;
    background: radial-gradient(
      circle,
      rgba(116, 235, 213, 0.28),
      rgba(150, 136, 221, 0.12) 70%
    );
    box-shadow: 0 0 18px rgba(116, 235, 213, 0.45);
  }
  .dg-get-started-coin img {
    position: relative;
    width: 30px;
    height: 30px;
    filter: drop-shadow(0 0 8px rgba(247, 147, 26, 0.65));
  }
  .dg-get-started-body {
    position: relative;
    flex: 1;
    min-width: 0;
  }
  .dg-get-started-x {
    position: absolute;
    top: 5px;
    right: 7px;
    z-index: 2;
    border: 0;
    background: transparent;
    color: rgba(235, 240, 248, 0.65);
    font-size: 18px;
    line-height: 1;
    cursor: pointer;
    padding: 4px;
  }
  .dg-get-started-title {
    margin: 0;
    font-size: 15px;
    white-space: nowrap;
    font-weight: 700;
    color: #fff;
    letter-spacing: 0.005em;
  }
  .dg-get-started-actions {
    display: flex;
    gap: 8px;
  }
  .dg-get-started-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    flex: 1 1 0;
    min-width: 0;
    min-height: 38px;
    height: 38px;
    padding: 0 8px;
    border-radius: 10px;
    font-size: 13px;
    font-weight: 600;
    text-align: center;
    text-decoration: none;
    white-space: nowrap;
    cursor: pointer;
  }
  /* Matches the wallet's own Receive and Buy buttons (primary-action). */
  .dg-get-started-primary {
    color: #fff;
    font-weight: 700;
    background: linear-gradient(135deg, #22d3ee 0%, #0891b2 100%);
    border: 1px solid rgba(103, 232, 249, 0.9);
    box-shadow:
      0 6px 18px rgba(34, 211, 238, 0.35),
      inset 0 1px 0 rgba(255, 255, 255, 0.25);
  }
  .dg-get-started-glass {
    color: #e9fbff;
    background: rgba(255, 255, 255, 0.07);
    border: 1px solid rgba(116, 235, 213, 0.45);
  }
  /* Phones: the card sits inside two padded panels, so trim the head's
     side padding and keep clear of the close button. */
  @media (max-width: 425px) {
    .dg-get-started-in {
      padding-left: 8px;
      padding-right: 8px;
    }
    .dg-get-started-head {
      gap: 8px;
      padding: 0 14px 0 0;
    }
  }
  .dg-get-started-backup {
    display: inline-block;
    margin-top: 8px;
    font-size: 13px;
    color: #fde68a;
    text-decoration: underline;
  }
</style>
