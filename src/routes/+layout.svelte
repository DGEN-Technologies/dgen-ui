<script lang="ts">
  import { run } from "svelte/legacy";
  import { browser } from "$app/environment";
  import { env as publicEnv } from "$env/dynamic/public";
  import { PUBLIC_DOMAIN } from "$env/static/public";
  import "../app-modern.css";
  import { loading, t } from "$lib/translations";
  import { onMount } from "svelte";
  import { theme as themeStore, proMode } from "$lib/store";
  import { domSecurityMonitor } from "$lib/security/domMonitor";
  import { page } from "$app/stores";
  import ChatWidget from "$comp/ChatWidget.svelte";
  import { isChatHiddenOnAllViewports } from "$lib/chatVisibility";
  import { walletLockGateActive } from "$lib/security/sessionLock";
  import { registerBundledIcons } from "$lib/icons/bundledIcons";
  import InstallApp from "$comp/InstallApp.svelte";

  let { data, children } = $props();
  let { pathname, theme } = $state(data);
  $effect(() => ($themeStore = data.theme));
  $effect(() => (theme = $themeStore));

  // Fallback to ensure app renders even if translations are slow/stuck
  let forceRender = $state(false);
  let appReady = $derived(!$loading || forceRender);

  function hideBootSplash() {
    if (!browser) return;
    const el = document.getElementById("dgen-boot-splash");
    if (!el || el.hasAttribute("hidden")) return;
    el.setAttribute("hidden", "");
    el.setAttribute("aria-hidden", "true");
    window.setTimeout(() => el.remove(), 200);
  }

  $effect(() => {
    if (appReady) hideBootSplash();
  });

  if (browser) registerBundledIcons();

  // Chat widget state
  let showChatWidget = $state(false);
  let currentPathname = $derived($page?.url?.pathname || pathname || "");
  let chatAllowed = $derived(
    showChatWidget &&
      !isChatHiddenOnAllViewports(currentPathname) &&
      !$walletLockGateActive,
  );
  let userId = $state<string | undefined>(undefined);

  let host = PUBLIC_DOMAIN.includes("localhost")
    ? `http://${PUBLIC_DOMAIN}`
    : `https://${PUBLIC_DOMAIN}`;

  function clearBadge() {
    if ("clearAppBadge" in navigator) {
      navigator.clearAppBadge().catch(() => {});
    }
  }

  onMount(() => {
    if (!browser) return;

    // Avoid noisy SSL errors from old SW registrations on localhost dev
    if (
      import.meta.env.DEV &&
      (window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1") &&
      "serviceWorker" in navigator
    ) {
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => {
          for (const registration of registrations) {
            registration.unregister().catch(() => {});
          }
        })
        .catch(() => {});
    }

    // Force render after 2 seconds to prevent white screen issues
    // This ensures the app always loads even if translations are stuck
    setTimeout(() => {
      forceRender = true;
    }, 2000);

    // Load chat widget only when the browser is idle for better performance.
    // This avoids arbitrary timing and reduces layout shift during first render.
    const startIdleFeatures = () => {
      showChatWidget = true;
      void import("$lib/perf/rum")
        .then((m) => m.initRumObserver())
        .catch(() => {});
    };
    if ("requestIdleCallback" in window) {
      requestIdleCallback(startIdleFeatures);
    } else {
      // Fallback for older browsers
      setTimeout(startIdleFeatures, 500);
    }

    // Start security monitoring for suspicious DOM access
    domSecurityMonitor.startMonitoring();

    clearBadge(); // first load
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") clearBadge();
    });

    let hasNotch = typeof window.AndroidNotch !== "undefined";
    if (hasNotch) {
      window.AndroidNotch.getInsetTop(
        (px) => {
          document.documentElement.style.setProperty(
            "--safe-area-inset-top",
            Math.round(px) + "px",
          );
        },
        (err) => {
          console.error("Failed to get notch inset:", err);
        },
      );

      window.AndroidNotch.getInsetBottom(
        (px) => {
          document.documentElement.style.setProperty(
            "--safe-area-inset-bottom",
            24 + "px",
          );
        },
        (err) => {
          console.error("Failed to get bottom inset:", err);
        },
      );
    }

    // Cleanup on unmount
    return () => {
      domSecurityMonitor.stopMonitoring();
    };
  });

  // Change of userId or userId being undefined does not affect chatbot context
  $effect(() => {
    if (data.user) {
      userId = data.user.id || data.user.username || undefined;
    } else {
      userId = undefined;
    }
  });
</script>

<svelte:head>
  <title>DGEN Wallet</title>
  <meta property="og:title" content="DGEN Wallet" />
  <meta name="twitter:title" content="DGEN Wallet" />

  <meta property="og:image" content={`${host}/images/logo.webp`} />
  <meta property="og:type" content="website" />
  <meta property="og:description" content="An easy to use bitcoin web wallet" />
  <meta name="description" content="An easy to use bitcoin web wallet" />

  <meta name="twitter:image" content={`${host}/images/logo.webp`} />
  <meta name="twitter:card" content="summary_large_image" />
  <meta property="og:url" content={host + pathname} />
  <meta name="twitter:site" content="@dgenwalletapp" />
  <meta name="twitter:creator" content="@dgenwalletapp" />
</svelte:head>

{#if appReady}
  <main data-theme={theme} class:pro-mode={$proMode}>
    {@render children?.()}
  </main>
{/if}

<!-- Install to home screen: banner on public pages, sheet with steps -->
<InstallApp />

<!-- Chat Widget - loads after initial render -->
{#if chatAllowed && publicEnv.PUBLIC_WIDGET_API_BASE}
  <ChatWidget apiBase={publicEnv.PUBLIC_WIDGET_API_BASE} {userId} />
{/if}

<style global>
  :root {
    --toastContainerTop: auto;
    --toastContainerRight: auto;
    --toastContainerBottom: 8rem;
    --toastContainerLeft: calc(50vw - 8rem);
    --toastBackground: #292929;

    --safe-area-inset-top: 0px;
    --safe-area-inset-bottom: 0px;
  }

  main {
    padding-top: var(--safe-area-inset-top);
    padding-bottom: var(--safe-area-inset-bottom);
  }
</style>
