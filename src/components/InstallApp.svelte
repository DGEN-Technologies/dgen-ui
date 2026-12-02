<script lang="ts">
  import { browser } from "$app/environment";
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { fade, fly } from "svelte/transition";
  import { installPrompt } from "$lib/store";
  import {
    detectInstallEnv,
    installSheet,
    sheetKindFor,
    type InstallEnv,
  } from "$lib/install";
  import {
    canShowInstall,
    markInstalled,
    neverShowAgain,
    readInstallState,
    recordDismissal,
    type InstallArea,
    type InstallState,
  } from "$lib/installRules";

  // Public pages are kept gentle. The signed-in home page is where people
  // see the card on later visits, within the limits in installRules.ts.
  const PUBLIC_PATHS = ["/", "/register", "/login"];
  const HOME_ROUTE = "/(app)/[username]/(profile)";

  let env: InstallEnv = $state({
    isIOS: false,
    isAndroid: false,
    isSafari: false,
    isStandalone: false,
    isIPad: false,
  });
  let state: InstallState = $state({
    installed: true,
    never: true,
    dismissals: 0,
    hiddenUntil: 0,
  });
  let ready = $state(false);
  let copied = $state(false);

  let area: InstallArea | null = $derived(
    PUBLIC_PATHS.includes($page.url.pathname)
      ? "public"
      : $page.route.id === HOME_ROUTE
        ? "home"
        : null,
  );
  let canOneTap = $derived(!!$installPrompt);
  let supported = $derived(env.isIOS || env.isAndroid || canOneTap);
  let showBanner = $derived(
    ready &&
      area !== null &&
      !env.isStandalone &&
      supported &&
      canShowInstall(state, Date.now(), area),
  );

  const refresh = () => (state = readInstallState());

  const setInstalled = () => {
    markInstalled();
    $installPrompt = null;
    $installSheet = null;
    refresh();
  };

  onMount(() => {
    env = detectInstallEnv();
    refresh();

    // Opened from the home screen icon (or any installed window): remember it.
    if (env.isStandalone) markInstalled();

    // Android Chrome can tell us if our web app is already installed.
    (navigator as any)
      .getInstalledRelatedApps?.()
      .then((apps: unknown[]) => {
        if (apps?.length) setInstalled();
      })
      .catch(() => {});

    // Wait a moment so the card never fights the page for attention.
    const timer = setTimeout(() => (ready = true), 2500);
    window.addEventListener("appinstalled", setInstalled);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("appinstalled", setInstalled);
    };
  });

  const notNow = () => {
    recordDismissal();
    refresh();
  };

  const dontShowAgain = () => {
    neverShowAgain();
    refresh();
  };

  // Android and desktop Chrome, Edge, Samsung: the native one-tap install.
  // iOS cannot install from code (Apple limitation), so it gets the steps.
  const install = async () => {
    const promptEvent: any = $installPrompt;
    if (promptEvent) {
      $installPrompt = null; // an install offer can only be used once
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice?.outcome === "accepted") setInstalled();
        else notNow();
      } catch (error) {
        console.warn("[Install] prompt failed:", error);
        notNow();
      }
      return;
    }
    $installSheet = sheetKindFor(env);
  };

  const closeSheet = () => {
    $installSheet = null;
    // They have seen the steps, so rest the card for a while.
    notNow();
  };

  const alreadyAdded = () => setInstalled();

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
      <button class="dg-install-never" onclick={dontShowAgain}>
        Don't show again
      </button>
    </div>
    <button class="dg-install-go" onclick={install}>
      {canOneTap ? "Install" : "Show me how"}
    </button>
    <button class="dg-install-x" onclick={notNow} aria-label="Not now">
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
    class:dg-top={env.isIPad && $installSheet !== "android"}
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
      {#if $installSheet === "ios-safari" && env.isIPad}
        <!-- iPad Safari has Share at the top right, above the page -->
        <div class="dg-arrow dg-arrow-up" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="30" height="30">
            <path
              d="M12 20V5M6 11l6-6 6 6"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </div>
      {/if}
      <h2 id="dg-sheet-title">Add DGEN to your home screen</h2>

      {#if $installSheet === "ios-other"}
        <div class="dg-sheet-note">
          <p>On iPhone and iPad this works in <strong>Safari</strong>.</p>
          <button class="dg-sheet-copy" onclick={copyLink}>
            {copied ? "Link copied" : "Copy link, then open Safari"}
          </button>
        </div>
      {/if}

      {#if $installSheet === "android"}
        <ol class="dg-steps">
          <li>
            <span class="dg-step-n">1</span>
            <span class="dg-step-t">
              Tap the menu
              <svg viewBox="0 0 24 24" width="24" height="24" class="dg-glyph">
                <circle cx="12" cy="5" r="2" fill="currentColor" />
                <circle cx="12" cy="12" r="2" fill="currentColor" />
                <circle cx="12" cy="19" r="2" fill="currentColor" />
              </svg>
            </span>
          </li>
          <li>
            <span class="dg-step-n">2</span>
            <span class="dg-step-t">
              Tap <strong>Install app</strong> or
              <strong>Add to Home screen</strong>
            </span>
          </li>
        </ol>
      {:else}
        <ol class="dg-steps">
          <li>
            <span class="dg-step-n">1</span>
            <span class="dg-step-t">
              Tap Share
              <svg viewBox="0 0 24 24" width="24" height="24" class="dg-glyph">
                <path
                  d="M12 3v12M8 7l4-4 4 4M6 11H5.5A1.5 1.5 0 0 0 4 12.5v7A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5H18"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span class="dg-step-hint">
                {env.isIPad
                  ? "(top right of Safari)"
                  : "(bottom bar, or the ••• button)"}
              </span>
            </span>
          </li>
          <li>
            <span class="dg-step-n">2</span>
            <span class="dg-step-t">
              <strong>Add to Home Screen</strong>
              <svg viewBox="0 0 24 24" width="24" height="24" class="dg-glyph">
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
              then <strong>Add</strong>
            </span>
          </li>
        </ol>
      {/if}

      <button class="dg-sheet-done" onclick={closeSheet}>Got it</button>
      <button class="dg-sheet-added" onclick={alreadyAdded}>
        I already added it
      </button>

      {#if $installSheet === "ios-safari" && !env.isIPad}
        <!-- Points down at Safari's toolbar, just below the page -->
        <div class="dg-arrow" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="30" height="30">
            <path
              d="M12 4v15M6 13l6 6 6-6"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </div>
      {/if}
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
  .dg-sheet h2 {
    margin: 0 0 14px;
    font-size: 18px;
    font-weight: 700;
    line-height: 1.2;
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
  .dg-install-never {
    margin: 4px 0 0;
    padding: 4px 0;
    border: 0;
    background: transparent;
    font-size: 12px;
    color: rgba(245, 247, 250, 0.5);
    text-decoration: underline;
  }
  .dg-step-hint {
    display: block;
    font-size: 12px;
    color: rgba(245, 247, 250, 0.55);
  }
  .dg-sheet-added {
    display: block;
    width: 100%;
    min-height: 44px;
    margin-top: 6px;
    border: 0;
    background: transparent;
    font-size: 14px;
    color: rgba(245, 247, 250, 0.6);
    text-decoration: underline;
  }
  .dg-arrow {
    display: flex;
    justify-content: center;
    margin-top: 2px;
    color: #7de3cf;
    animation: dg-bounce 1.1s ease-in-out infinite;
  }
  @keyframes dg-bounce {
    50% {
      transform: translateY(6px);
    }
  }
  .dg-arrow-up {
    justify-content: flex-end;
    margin: -6px 8px 6px 0;
    animation-name: dg-bounce-up;
  }
  @keyframes dg-bounce-up {
    50% {
      transform: translateY(-6px);
    }
  }
  .dg-sheet-backdrop.dg-top {
    align-items: flex-start;
  }
  .dg-top .dg-sheet {
    border-radius: 0 0 24px 24px;
    border-top: 0;
    border-bottom: 1px solid rgba(255, 255, 255, 0.1);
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
