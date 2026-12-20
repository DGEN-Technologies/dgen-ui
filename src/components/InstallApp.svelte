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
    isMobile: false,
    iosMajor: 0,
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
  // Where Safari keeps its Share button, so the arrow can point at it.
  // iPad: top right. iPhone with Safari 26 (compact bar): under the ••• button
  // at the bottom right. Older iPhone Safari: bottom center, even if the
  // address bar is set to the top.
  let pointer: "top-right" | "bottom-right" | "bottom-center" | null = $derived(
    $installSheet !== "ios-safari"
      ? null
      : env.isIPad
        ? "top-right"
        : env.iosMajor >= 26
          ? "bottom-right"
          : "bottom-center",
  );
  let pointerHint = $derived(
    pointer === "top-right"
      ? "(top right)"
      : pointer === "bottom-right"
        ? "(bottom right)"
        : "(bottom center)",
  );
  let canOneTap = $derived(!!$installPrompt);
  let supported = $derived(env.isIOS || env.isAndroid || canOneTap);
  let showBanner = $derived(
    ready &&
      area !== null &&
      !env.isStandalone &&
      env.isMobile &&
      supported &&
      canShowInstall(state, Date.now(), area),
  );

  const refresh = () => (state = readInstallState());

  // The card is fixed to the bottom of the screen. It must never sit on top
  // of the page's own content, so it stays hidden while it would cover the
  // tagline, a sign-in or register form, the wallet action buttons, or the
  // backup and get-started cards. It fades in as soon as that content is clear
  // (for example after the person scrolls). Nothing is scrolled for them.
  let blocked = $state(false);
  let visible = $derived(showBanner && !blocked);

  // Also keep clear of the PIN and wallet setup screens: on a short phone the
  // card used to sit on top of the "Set PIN and open wallet" button.
  const PROTECTED =
    ".dg-tagline-row, .dg-auth, [data-install-protect], [data-testid='wallet-unlock'], [data-testid='wallet-setup']";

  const measureBlocked = () => {
    const card = document.querySelector(".dg-install-banner");
    if (!card) {
      blocked = false;
      return;
    }
    const c = card.getBoundingClientRect();
    const gap = 6;
    const covers = [...document.querySelectorAll(PROTECTED)].some((el) => {
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) return false;
      if (b.bottom <= 0 || b.top >= window.innerHeight) return false;
      return (
        b.bottom > c.top - gap &&
        b.top < c.bottom + gap &&
        b.right > c.left &&
        b.left < c.right
      );
    });
    if (covers !== blocked) blocked = covers;
  };

  $effect(() => {
    if (!browser) return;
    // Tell the rest of the page that a card is waiting (hides the chat
    // launcher, adds bottom room, tightens the landing hero), and whether
    // it is actually on screen right now.
    // Before the card decision is made (ready), keep an early mark set by
    // install-capture.js so the landing hero does not resize.
    const early =
      !ready && document.body.hasAttribute("data-dgen-install-early");
    document.body.classList.toggle(
      "dgen-install-pending",
      !!showBanner || early,
    );
    if (ready) document.body.removeAttribute("data-dgen-install-early");
    document.body.classList.toggle("dgen-install-open", !!visible);
    return () => {
      document.body.classList.remove("dgen-install-pending");
      document.body.classList.remove("dgen-install-open");
    };
  });

  $effect(() => {
    if (!browser || !showBanner) {
      blocked = false;
      return;
    }
    // Re-measure when the route changes too.
    $page.url.pathname;
    let frame = 0;
    const queue = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measureBlocked);
    };
    queue();
    const timer = window.setInterval(queue, 400);
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  });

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
    class:dg-install-home={area === "home"}
    class:dg-install-hidden={blocked}
    inert={blocked}
    role="region"
    aria-label="Install the DGEN app"
    transition:fly={{ y: 40, duration: 300 }}
  >
    <div class="dg-install-icon" aria-hidden="true">
      <img src="/icons/pwa-192.png" alt="" width="48" height="48" />
    </div>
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
    class:dg-top={pointer === "top-right"}
    class:dg-bottom={pointer === "bottom-center" || pointer === "bottom-right"}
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
              {pointer === "bottom-right" ? "Tap ••• then Share" : "Tap Share"}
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
              <span class="dg-step-hint">{pointerHint}</span>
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
    </div>

    {#if pointer}
      <!-- Big blue arrow aimed at Safari's Share button -->
      <div class="dg-pointer dg-pointer-{pointer}" aria-hidden="true">
        {#if pointer === "top-right"}
          <svg viewBox="0 0 24 24" class="dg-big-arrow dg-big-arrow-up">
            <path d="M12 2L22 14H16V22H8V14H2Z" />
          </svg>
          <span class="dg-pointer-label">Share</span>
        {:else}
          <span class="dg-pointer-label">
            {pointer === "bottom-right" ? "Tap ••• then Share" : "Tap Share"}
          </span>
          <svg viewBox="0 0 24 24" class="dg-big-arrow">
            <path d="M12 22L2 10H8V2H16V10H22Z" />
          </svg>
        {/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  /* Do not cover the chat panel or its input while chat is open. */
  :global(body.dgen-chat-open) .dg-install-banner {
    display: none;
  }

  /* Hide the install banner while the Buy Bitcoin modal is open, so it
     never sits on top of the modal's Cancel and Continue buttons. */
  :global(body.hide-chat-widget) .dg-install-banner {
    display: none;
  }

  .dg-install-banner {
    position: fixed;
    left: 12px;
    right: 12px;
    /* Public pages have no bottom ticker, so sit near the screen edge. */
    bottom: calc(env(safe-area-inset-bottom, 0px) + 16px);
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
  /* Keep content scrollable above the fixed card on phones. */
  @media (max-width: 768px) {
    :global(body.dgen-install-pending) {
      padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 200px);
    }
    :global(body.dgen-install-pending) .dg-auth {
      margin-bottom: calc(env(safe-area-inset-bottom, 0px) + 180px);
    }
  }

  .dg-install-banner.dg-install-hidden {
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
  }

  /* Wallet home: sit above the fixed price ticker. */
  .dg-install-banner.dg-install-home {
    bottom: calc(env(safe-area-inset-bottom, 0px) + 72px);
  }

  .dg-install-icon {
    flex: none;
    width: 48px;
    height: 48px;
    border-radius: 12px;
    overflow: hidden;
    background: #000;
    box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.45);
  }
  .dg-install-icon img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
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
  /* Short phones: a slimmer card (one line of text plus the link) so the
     page has room above it. The buttons keep their full touch size. */
  @media (max-width: 768px) and (max-height: 700px) {
    .dg-install-banner {
      gap: 8px;
      padding: 6px 4px 6px 10px;
    }
    .dg-install-icon {
      width: 40px;
      height: 40px;
      border-radius: 10px;
    }
    .dg-install-title {
      font-size: 13px;
    }
    .dg-install-sub {
      display: none;
    }
    .dg-install-never {
      white-space: nowrap;
      margin-top: 0;
      padding: 2px 0;
    }
    .dg-install-go {
      padding: 0 12px;
      font-size: 13px;
    }
    .dg-install-x {
      width: 36px;
    }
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
  .dg-sheet-backdrop.dg-top {
    align-items: flex-start;
  }
  .dg-sheet-backdrop.dg-bottom .dg-sheet {
    margin: 0 12px 116px;
    width: calc(100% - 24px);
    border-radius: 24px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.1);
    padding-bottom: 20px;
  }
  .dg-sheet-backdrop.dg-top .dg-sheet {
    margin: 96px 12px 0;
    width: calc(100% - 24px);
    border-radius: 24px;
    border-top: 1px solid rgba(255, 255, 255, 0.1);
  }
  .dg-pointer {
    position: fixed;
    z-index: 1000003;
    pointer-events: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    color: #fff;
  }
  .dg-pointer-bottom-center {
    left: 50%;
    bottom: calc(env(safe-area-inset-bottom, 0px) + 14px);
    margin-left: -60px;
    width: 120px;
    animation: dg-point-down 0.9s ease-in-out infinite;
  }
  .dg-pointer-bottom-right {
    right: 6px;
    bottom: calc(env(safe-area-inset-bottom, 0px) + 14px);
    width: 120px;
    animation: dg-point-down 0.9s ease-in-out infinite;
  }
  .dg-pointer-top-right {
    right: 8px;
    top: 2px;
    width: 80px;
    animation: dg-point-up 0.9s ease-in-out infinite;
  }
  .dg-big-arrow {
    width: 56px;
    height: 56px;
    fill: #0a84ff;
    stroke: #fff;
    stroke-width: 1.2;
    stroke-linejoin: round;
    filter: drop-shadow(0 0 10px #0a84ff) drop-shadow(0 0 22px #0a84ff);
  }
  .dg-pointer-label {
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 700;
    white-space: nowrap;
    background: #0a84ff;
    box-shadow: 0 0 12px rgba(10, 132, 255, 0.8);
  }
  @keyframes dg-point-down {
    50% {
      transform: translateY(8px);
    }
  }
  @keyframes dg-point-up {
    50% {
      transform: translateY(-10px);
    }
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
