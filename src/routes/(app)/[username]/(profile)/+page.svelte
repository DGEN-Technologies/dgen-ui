<script>
  import { browser } from "$app/environment";
  import { onMount } from "svelte";
  import { scale } from "svelte/transition";
  import { btc, f, sat } from "$lib/utils";
  import Account from "$comp/Account.svelte";
  import Balance from "$comp/Balance.svelte";
  import BuyBitcoin from "$comp/BuyBitcoin.svelte";
  import { t } from "$lib/translations";
  import {
    deferHomeBackupBanner,
    isBackupConfirmed,
    recordHomeBackupBannerShown,
    shouldShowHomeBackupBanner,
    syncBackupConfirmed,
  } from "$lib/backupStatus";
  import GetStartedCard from "$comp/GetStartedCard.svelte";
  import { afterNavigate, preloadData } from "$app/navigation";
  import { page } from "$app/stores";
  import { walletInfo, walletBalance, transactions } from "$lib/stores/wallet";

  let { data } = $props();

  // Buy Bitcoin modal state
  let showBuyBitcoin = $state(false);

  afterNavigate(() => {
    if (user) preloadData(`/${user.username}/receive`);
    preloadData("/send");
  });

  // Refresh wallet data on mount to ensure latest balance
  onMount(async () => {
    if (browser && user) {
      try {
        // Import wallet service to check connection
        const walletService = await import("$lib/walletService");

        // Only refresh if SDK is connected
        if (walletService.isConnected()) {
          const { walletStore, transactions: txStore } = await import(
            "$lib/stores/wallet"
          );

          // Refresh wallet data
          await walletStore.refresh();
          await txStore.refresh();
        } else {
          // The layout will initialize the wallet and trigger updates
        }
      } catch (e) {
        console.error("[Profile] Failed to refresh wallet data:", e);
      }
    }
  });

  let { subject, rate, usdRate, user } = $derived(data);
  let { locked } = $derived(user);

  // The backup banner stays until the user has passed the backup check
  // (show the 12 words, tick, type back 3 of them).
  let backupConfirmed = $state(true);

  let showBackupBanner = $state(false);
  let userKey = $derived(user?.id || user?.username);

  onMount(() => {
    if (browser && user) {
      const key = user.id || user.username;
      const decide = () => {
        backupConfirmed = isBackupConfirmed(key);
        showBackupBanner = shouldShowHomeBackupBanner(key);
        if (showBackupBanner) recordHomeBackupBannerShown(key);
      };
      if (isBackupConfirmed(key)) {
        decide();
      } else {
        // The login page clears localStorage. Check the IndexedDB copy
        // before deciding to show the backup banner.
        void syncBackupConfirmed(key).finally(decide);
      }
    }
  });

  const laterBackup = () => {
    deferHomeBackupBanner(userKey);
    showBackupBanner = false;
  };

  // ?buy=1 still opens the Buy Bitcoin modal (for example from a link).
  $effect(() => {
    if (browser && $page.url.searchParams.get("buy") === "1") {
      showBuyBitcoin = true;
    }
  });

  // Get wallet data from browser SDK
  let browserWalletInfo = $derived($walletInfo);
  // Following misty-breez: balance comes directly from SDK, let Balance component handle loading state
  let balance = $derived($walletBalance);
  let walletTransactions = $derived($transactions);

  // Create accounts from browser SDK data
  let accounts = $derived([
    {
      id: `lightning-${user?.id || "browser"}`,
      name: "Lightning Wallet",
      asset: "lightning",
      balance: balance, // Can be 0 during loading, Balance component checks walletInfo === null
      browserManaged: true,
    },
  ]);

  // Wallet status flags - all removed, browser manages everything

  let pubkey = $state();
  $effect(() => {
    if (user) user.savings = 0;
  });
  let { host } = $derived($page.url);
</script>

<div class="relative min-h-screen force-dark">
  <!-- Content Container -->
  <div
    class="w-full px-3 sm:px-6 lg:px-8 sm:pt-4 pb-4 sm:py-6 pb-40 sm:pb-44 relative z-10"
  >
    <div class="max-w-4xl mx-auto space-y-3 sm:space-y-6">
      {#if user && subject?.username === user?.username && showBackupBanner}
        <div
          class="dg-backup-card glass p-2.5 sm:p-4 rounded-2xl border border-yellow-500/40 bg-yellow-500/5 animate-scaleIn"
          data-testid="backup-banner"
          data-install-protect
        >
          <div class="dg-backup-row flex items-start gap-3">
            <iconify-icon
              icon="ph:shield-warning-bold"
              class="dg-backup-icon text-yellow-400 flex-shrink-0 mt-1"
              width="20"
            ></iconify-icon>
            <div class="dg-backup-body flex-1 min-w-0">
              <div
                class="dg-backup-title text-sm font-semibold text-yellow-300 mb-0.5 sm:mb-1"
              >
                Back up your 12 words
              </div>
              <p
                class="dg-backup-text text-xs sm:text-sm leading-snug sm:leading-normal text-white/70 mb-2 sm:mb-3"
              >
                Write down your 12 words. They are the only way to get your
                money back on a new device.
              </p>
              <div class="dg-backup-actions flex flex-wrap gap-2">
                <a
                  href="/settings/security?backup=1"
                  class="inline-block px-3 py-1 sm:py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-yellow-500/20 hover:bg-yellow-500/30 text-yellow-200 transition-all"
                >
                  Back up now
                </a>
                <button
                  type="button"
                  class="inline-block px-3 py-1 sm:py-1.5 rounded-lg text-xs sm:text-sm font-semibold bg-white/5 hover:bg-white/10 text-white/80 transition-all"
                  onclick={laterBackup}
                >
                  I'll Do It Later
                </button>
              </div>
            </div>
          </div>
        </div>
      {/if}

      <!-- Syncing Indicator -->
      <!-- TODO: Re-enable syncing indicator later -->
      <!-- {#if user && subject?.username === user?.username && isSyncing}
        <div
          class="glass p-3 sm:p-4 rounded-2xl border border-blue-500/30 bg-blue-500/5 animate-scaleIn"
        >
          <div class="flex items-start gap-3">
            <div class="loading loading-spinner loading-sm text-blue-400"></div>
            <div class="flex-1">
              <div class="text-sm font-semibold text-blue-400 mb-1">
                Syncing Wallet
              </div>
              <div class="text-xs text-white/60">
                Fetching your transaction history and updating balance...
              </div>
            </div>
          </div>
        </div>
      {/if} -->

      {#if user?.destination && !user?.autowithdraw}
        <div
          class="premium-card backdrop-blur-xl bg-yellow-500/10 border-2 border-yellow-500/50 hover:border-yellow-500 transition-all duration-500 animate-scaleIn hover:shadow-2xl hover:shadow-yellow-500/30"
        >
          <div class="flex items-start gap-4">
            <div class="p-3 rounded-2xl bg-yellow-500/20">
              <iconify-icon
                icon="ph:warning-circle"
                class="text-yellow-400"
                width="32"
              ></iconify-icon>
            </div>
            <div class="flex-1">
              <h1 class="text-xl sm:text-2xl font-bold text-yellow-400 mb-2">
                {$t("user.settings.confirmAutoWithdrawal")}
              </h1>
              <div class="text-sm sm:text-base text-white/70 mb-4">
                {$t("user.settings.confirmAutoWithdrawalDesc")}
              </div>
              <a href="/settings/account" class="inline-block">
                <button
                  class="px-6 py-3 rounded-2xl font-semibold transition-all duration-300 transform hover:scale-105 hover:shadow-xl active:scale-95 relative overflow-hidden group inline-flex items-center gap-2"
                  style="background: linear-gradient(135deg, #FBBF24 0%, #F59E0B 100%); color: white;"
                >
                  <div
                    class="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                    style="background: linear-gradient(135deg, #F59E0B 0%, #FBBF24 100%);"
                  ></div>
                  <iconify-icon
                    icon="ph:gear-bold"
                    width="24"
                    class="relative z-10 group-hover:rotate-90 transition-transform duration-300"
                  ></iconify-icon>
                  <span class="relative z-10 font-semibold"
                    >Configure Settings</span
                  >
                </button>
              </a>
            </div>
          </div>
        </div>
      {/if}
      {#if user?.fresh}
        <div
          class="premium-card backdrop-blur-xl bg-gradient-to-br from-green-500/10 to-emerald-500/10 border-2 border-green-500/50 hover:border-green-500 transition-all duration-500 animate-scaleIn hover:shadow-2xl hover:shadow-green-500/30"
          style="animation-delay: 0.1s;"
        >
          <div class="flex items-start gap-4">
            <div
              class="p-3 rounded-2xl bg-gradient-to-br from-green-400 to-emerald-600 shadow-lg shadow-green-500/30"
            >
              <iconify-icon icon="ph:sparkle" class="text-white" width="32"
              ></iconify-icon>
            </div>
            <div class="flex-1">
              <h2 class="text-xl sm:text-2xl font-bold gradient-text mb-3">
                Welcome to DGEN!
              </h2>
              <div class="space-y-2 mb-4">
                <div class="flex items-center gap-2">
                  <span class="text-white/60">Username:</span>
                  <span class="text-green-400 text-xl font-bold"
                    >{user?.username}</span
                  >
                </div>
              </div>
              <a href="/settings/profile" class="inline-block">
                <button
                  class="px-6 py-3 rounded-2xl font-bold transition-all duration-300 transform hover:scale-105 hover:shadow-xl active:scale-95 relative overflow-hidden group inline-flex items-center gap-2"
                  style="background: linear-gradient(135deg, #10B981 0%, #059669 100%); color: white;"
                >
                  <div
                    class="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                    style="background: linear-gradient(135deg, #059669 0%, #10B981 100%);"
                  ></div>
                  <iconify-icon
                    icon="ph:rocket-launch"
                    width="24"
                    class="relative z-10 group-hover:rotate-12 transition-transform duration-300"
                  ></iconify-icon>
                  <span class="relative z-10 font-bold"
                    >{$t("user.settings.continueSettingUp")}</span
                  >
                </button>
              </a>
            </div>
          </div>
        </div>
      {/if}
      {#if user?.id && user.id === subject.id}
        <div class="space-y-6" data-sveltekit-preload-data="false">
          {#each accounts as account, i}
            <div
              class="dg-wallet-shell premium-card !overflow-clip backdrop-blur-xl bg-white/5 border-2 border-white/10 hover:border-dgen-aqua/40 transition-all duration-500 hover:scale-[1.02] hover:shadow-2xl hover:shadow-dgen-aqua/20 animate-scaleIn"
              style="animation-delay: {0.15 * i}s;"
            >
              <Account
                {user}
                {rate}
                {usdRate}
                {account}
                last={i === accounts.length - 1}
                bind:showBuyBitcoin
              >
                {#if i === 0}
                  <GetStartedCard
                    userId={userKey}
                    username={user.username}
                    balanceKnown={!!browserWalletInfo}
                    balanceSat={balance || 0}
                    {backupConfirmed}
                    backupBannerVisible={showBackupBanner}
                    onBuy={() => (showBuyBitcoin = true)}
                  />
                {/if}
              </Account>
            </div>
          {/each}
        </div>

        {#if locked}
          <div
            class="glass p-4 rounded-2xl border-2 border-red-500/50 bg-red-500/10 text-red-400 animate-pulse"
          >
            <iconify-icon
              icon="ph:warning-circle"
              width="24"
              class="inline mr-2"
            ></iconify-icon>
            {$t("incident")}
          </div>
        {/if}
      {/if}
    </div>
  </div>

  <!-- <a href="/funder" class="btn">Funder</a> -->

  <!-- Pay Button - Commented Out -->
  <!-- <div
    class="fixed inset-x-0 mx-auto flex px-3 sm:px-4 z-50"
    style="bottom: calc(var(--safe-area-inset-bottom) + 120px);"
  >
    {#if user?.username !== subject.username && (!subject.anon || subject.lud16)}
      <a
        href={subject.anon
          ? `/send/${encodeURIComponent(subject.lud16)}`
          : `/pay/${subject.username}`}
        class="contents"
      >
        <button
          class="w-full sm:max-w-[400px] mx-auto px-6 py-4 rounded-2xl text-xl sm:text-2xl font-bold transition-all duration-300 transform hover:scale-105 hover:shadow-2xl active:scale-95 relative overflow-hidden group inline-flex items-center justify-center gap-3"
          style="background: linear-gradient(135deg, #FCD34D 0%, #F59E0B 100%); color: white; box-shadow: 0 10px 30px rgba(251, 191, 36, 0.3);"
        >
          <div class="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
               style="background: linear-gradient(135deg, #F59E0B 0%, #FCD34D 100%);"></div>
          <iconify-icon
            noobserver
            icon="ph:lightning-fill"
            class="relative z-10 text-yellow-100 animate-pulse"
            width="32"
          ></iconify-icon>
          <div class="relative z-10 font-bold">
            {$t("user.pay")}
            <span class="text-yellow-100">{subject.username}</span>
          </div>
        </button>
      </a>
    {/if}
  </div> -->
</div>

<!-- Buy Bitcoin Modal - Rendered at page level -->
<BuyBitcoin bind:show={showBuyBitcoin} />

<style>
  @keyframes pulse-soft {
    0%,
    100% {
      opacity: 1;
      transform: scale(1);
    }
    50% {
      opacity: 0.9;
      transform: scale(1.02);
    }
  }

  :global(.animate-pulse-soft) {
    animation: pulse-soft 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
  }

  /* Short phones: a little less space around the backup card. */
  @media (max-width: 425px) and (max-height: 700px) {
    .dg-backup-card {
      padding: 0.5rem 0.625rem;
    }
    .dg-wallet-shell {
      padding-top: 0.5rem;
      padding-bottom: 0.75rem;
    }
  }
  /* Short phones (for example 360x640): a slimmer backup banner, with the
     the title on one line with the two buttons under the explanation, so the
     Add Bitcoin card below clears the price bar at the bottom. */
  @media (max-width: 425px) and (max-height: 700px) {
    .dg-backup-card {
      padding: 0.375rem 0.625rem;
    }
    .dg-backup-row {
      display: grid;
      grid-template-columns: auto 1fr auto;
      column-gap: 0.5rem;
      align-items: center;
    }
    .dg-backup-icon {
      margin-top: 0;
    }
    .dg-backup-body {
      display: contents;
    }
    .dg-backup-title {
      grid-column: 2 / 4;
      grid-row: 1;
      margin-bottom: 0;
      white-space: nowrap;
    }
    .dg-backup-actions {
      grid-column: 2 / 4;
      grid-row: 3;
      flex-wrap: nowrap;
      gap: 0.375rem;
      margin-top: 0.375rem;
    }
    .dg-backup-actions > a,
    .dg-backup-actions > button {
      padding: 0.25rem 0.5rem;
      font-size: 11px;
      white-space: nowrap;
    }
    .dg-backup-text {
      grid-column: 2 / 4;
      grid-row: 2;
      margin: 0.125rem 0 0;
      line-height: 1.25;
    }
    .max-w-4xl.mx-auto.space-y-3 > :global(* + *) {
      margin-top: 0.375rem;
    }
  }
  /* Phones: slimmer side padding on the outer wallet panel so the Add
     Bitcoin card inside has room for its coin and full title. */
  @media (max-width: 425px) {
    .dg-wallet-shell {
      padding-left: 0.5rem;
      padding-right: 0.5rem;
    }
  }
</style>
