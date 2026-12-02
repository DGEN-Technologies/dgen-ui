<script lang="ts">
  import { browser } from "$app/environment";
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { fade, fly } from "svelte/transition";
  import { installPrompt } from "$lib/store";
  import {
    detectInstallEnv,
    installSheet,
    isInstallSnoozed,
    markInstalled,
    sheetKindFor,
    snoozeInstall,
    type InstallEnv,
  } from "$lib/install";

  // The banner only appears on the public pages where new people arrive. The
  // signed-in home page has its own install button.
  const BANNER_PATHS = ["/", "/register", "/login"];

  let env: InstallEnv = $state({
    isIOS: false,
    isAndroid: false,
    isSafari: false,
    isStandalone: false,
  });
  let ready = $state(false);
  let snoozed = $state(true);
  let copied = $state(false);

  let onBannerPage = $derived(BANNER_PATHS.includes($page.url.pathname));
  let canOneTap = $derived(!!$installPrompt);
  let supported = $derived(env.isIOS || env.isAndroid || canOneTap);
  let showBanner = $derived(
    ready && onBannerPage && !env.isStandalone && !snoozed && supported,
  );

  onMount(() => {
    env = detectInstallEnv();
    snoozed = isInstallSnoozed();

    // Wait a moment so the banner never fights the page for attention.
    const timer = setTimeout(() => (ready = true), 2500);

    const handleInstalled = () => {
      markInstalled();
      $installPrompt = null;
      snoozed = true;
      $installSheet = null;
    };
    window.addEventListener("appinstalled", handleInstalled);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  });

  const dismissBanner = () => {
    snoozeInstall();
    snoozed = true;
  };

  const install = async () => {
    const promptEvent: any = $installPrompt;
    if (promptEvent) {
      $installPrompt = null;
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice?.outcome === "accepted") {
          markInstalled();
          snoozed = true;
        } else {
          dismissBanner();
        }
      } catch (error) {
        console.warn("[Install] prompt failed:", error);
        dismissBanner();
      }
      return;
    }
    $installSheet = sheetKindFor(env);
  };

  const closeSheet = () => {
    $installSheet = null;
    // They have seen the steps, so stop showing the banner for a while.
    dismissBanner();
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      copied = true;
      setTimeout(() => (copied = false), 2500);
    } catch {}
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && $installSheet) closeSheet();
  };
</script>

<svelte:window onkeydown={onKey} />

{#if browser && showBanner && !$installSheet}
  <div
    class="dg-install-banner"
    role="region"
    aria-label="Install the DGEN app"
    transition:fly={{ y: 40, duration: 300 }}
  >
    <img
      src="/icons/pwa-192.png"
      alt=""
      width="44"
      height="44"
      class="dg-install-icon"
    />
    <div class="dg-install-text">
      <p class="dg-install-title">Get the DGEN app</p>
      <p class="dg-install-sub">Add it to your home screen</p>
    </div>
    <button class="dg-install-go" onclick={install}>
      {canOneTap ? "Install" : "Show me how"}
    </button>
    <button
      class="dg-install-x"
      onclick={dismissBanner}
      aria-label="Not now, hide this"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          d="M6 6l12 12M18 6L6 18"
          stroke="currentColor"
          stroke-width="2.2"
          stroke-linecap="round"
          fill="none"
        />
      </svg>
    </button>
  </div>
{/if}

{#if browser && $installSheet}
  <div
    class="dg-sheet-backdrop"
    role="presentation"
    onclick={closeSheet}
    transition:fade={{ duration: 180 }}
  >
    <div
      class="dg-sheet"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dg-sheet-title"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      transition:fly={{ y: 300, duration: 260 }}
    >
      <div class="dg-sheet-head">
        <img
          src="/icons/pwa-192.png"
          alt=""
          width="48"
          height="48"
          class="dg-install-icon"
        />
        <div>
          <h2 id="dg-sheet-title">Add DGEN to your home screen</h2>
          <p>Then it opens full screen, like any other app.</p>
        </div>
      </div>

      {#if $installSheet === "ios-other"}
        <div class="dg-sheet-note">
          <p>On iPhone and iPad, this works from <strong>Safari</strong>.</p>
          <p>Open this page in Safari, then follow the steps below.</p>
          <button class="dg-sheet-copy" onclick={copyLink}>
            {copied ? "Link copied" : "Copy link to paste in Safari"}
          </button>
        </div>
      {/if}

      {#if $installSheet === "android"}
        <ol class="dg-steps">
          <li>
            <span class="dg-step-n">1</span>
            <span class="dg-step-t">
              Tap the menu button
              <svg viewBox="0 0 24 24" width="22" height="22" class="dg-glyph">
                <circle cx="12" cy="5" r="2" fill="currentColor" />
                <circle cx="12" cy="12" r="2" fill="currentColor" />
                <circle cx="12" cy="19" r="2" fill="currentColor" />
              </svg>
              in your browser
            </span>
          </li>
          <li>
            <span class="dg-step-n">2</span>
            <span class="dg-step-t">
              Tap <strong>Install app</strong> or
              <strong>Add to Home screen</strong>
              <svg viewBox="0 0 24 24" width="22" height="22" class="dg-glyph">
                <rect
                  x="7"
                  y="2.5"
                  width="10"
                  height="19"
                  rx="2.4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                />
                <path
                  d="M12 8v6M9 11h6"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                />
              </svg>
            </span>
          </li>
          <li>
            <span class="dg-step-n">3</span>
            <span class="dg-step-t">Tap <strong>Install</strong>. Done.</span>
          </li>
        </ol>
      {:else}
        <ol class="dg-steps">
          <li>
            <span class="dg-step-n">1</span>
            <span class="dg-step-t">
              Tap the Share button
              <svg viewBox="0 0 24 24" width="22" height="22" class="dg-glyph">
                <path
                  d="M12 3v12M8 7l4-4 4 4M6 11H5.5A1.5 1.5 0 0 0 4 12.5v7A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5H18"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              at the bottom of Safari
            </span>
          </li>
          <li>
            <span class="dg-step-n">2</span>
            <span class="dg-step-t">
              Scroll down and tap <strong>Add to Home Screen</strong>
              <svg viewBox="0 0 24 24" width="22" height="22" class="dg-glyph">
                <rect
                  x="3.5"
                  y="3.5"
                  width="17"
                  height="17"
                  rx="4"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                />
                <path
                  d="M12 8v8M8 12h8"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                />
              </svg>
            </span>
          </li>
          <li>
            <span class="dg-step-n">3</span>
            <span class="dg-step-t"
              >Tap <strong>Add</strong> in the top right.</span
            >
          </li>
        </ol>
      {/if}

      <button class="dg-sheet-done" onclick={closeSheet}>Got it</button>
    </div>
  </div>
{/if}

<style>
  .dg-install-banner {
    position: fixed;
    left: 12px;
    right: 12px;
    bottom: calc(env(safe-area-inset-bottom, 0px) + 84px);
    z-index: 1000001;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 8px 10px 12px;
    border-radius: 20px;
    color: #f5f7fa;
    background: rgba(22, 25, 33, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
    -webkit-backdrop-filter: blur(16px);
    backdrop-filter: blur(16px);
    max-width: 440px;
    margin: 0 auto;
  }
  .dg-install-icon {
    flex: none;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.1);
  }
  .dg-install-text {
    flex: 1;
    min-width: 0;
  }
  .dg-install-title {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.25;
  }
  .dg-install-sub {
    margin: 2px 0 0;
    font-size: 12px;
    color: rgba(245, 247, 250, 0.65);
  }
  .dg-install-go {
    flex: none;
    min-height: 44px;
    padding: 0 16px;
    border-radius: 999px;
    border: 0;
    font-weight: 700;
    font-size: 14px;
    color: #0d0f14;
    background: linear-gradient(90deg, #8fe6d3, #b3a9ea);
  }
  .dg-install-x {
    flex: none;
    width: 44px;
    height: 44px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: rgba(245, 247, 250, 0.6);
  }

  .dg-sheet-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1000002;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    background: rgba(0, 0, 0, 0.66);
    -webkit-backdrop-filter: blur(4px);
    backdrop-filter: blur(4px);
  }
  .dg-sheet {
    width: 100%;
    max-width: 480px;
    box-sizing: border-box;
    padding: 20px 20px calc(env(safe-area-inset-bottom, 0px) + 20px);
    border-radius: 24px 24px 0 0;
    color: #f5f7fa;
    background: #161921;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-bottom: 0;
    max-height: 90svh;
    overflow-y: auto;
  }
  .dg-sheet-head {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 16px;
  }
  .dg-sheet-head h2 {
    margin: 0;
    font-size: 18px;
    font-weight: 700;
    line-height: 1.2;
  }
  .dg-sheet-head p {
    margin: 4px 0 0;
    font-size: 13px;
    color: rgba(245, 247, 250, 0.65);
  }
  .dg-sheet-note {
    margin-bottom: 14px;
    padding: 12px 14px;
    border-radius: 14px;
    font-size: 14px;
    line-height: 1.4;
    color: #e8c26e;
    background: rgba(232, 194, 110, 0.08);
    border: 1px solid rgba(232, 194, 110, 0.22);
  }
  .dg-sheet-note p {
    margin: 0 0 4px;
  }
  .dg-sheet-copy {
    margin-top: 8px;
    min-height: 44px;
    padding: 0 16px;
    border-radius: 999px;
    border: 1px solid rgba(232, 194, 110, 0.4);
    background: transparent;
    color: #e8c26e;
    font-weight: 600;
    font-size: 14px;
  }
  .dg-steps {
    list-style: none;
    margin: 0 0 16px;
    padding: 0;
    display: grid;
    gap: 10px;
  }
  .dg-steps li {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 14px;
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid rgba(255, 255, 255, 0.08);
  }
  .dg-step-n {
    flex: none;
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    font-size: 14px;
    font-weight: 700;
    color: #0d0f14;
    background: linear-gradient(90deg, #8fe6d3, #b3a9ea);
  }
  .dg-step-t {
    font-size: 15px;
    line-height: 1.4;
  }
  .dg-glyph {
    display: inline-block;
    vertical-align: -5px;
    margin: 0 2px;
    color: #7de3cf;
  }
  .dg-sheet-done {
    width: 100%;
    min-height: 52px;
    border-radius: 999px;
    border: 0;
    font-weight: 700;
    font-size: 16px;
    color: #0d0f14;
    background: linear-gradient(90deg, #8fe6d3, #b3a9ea);
  }
</style>
