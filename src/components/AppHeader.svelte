<script>
  import { env as publicEnv } from "$env/dynamic/public";
  import { browser } from "$app/environment";
  import { banner, theme, newPayment } from "$lib/store";
  import { getImageUrl } from "$lib/utils";
  import Menu from "$comp/Menu.svelte";
  import { OutClick } from "svelte-outclick";
  import { loading, t } from "$lib/translations";
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { copy } from "$lib/utils";
  import {
    lnAddressStore,
    isLoading as lnAddressLoading,
  } from "$lib/stores/lightningAddress";

  let { user, subject = $bindable() } = $props();

  let w = $state();
  $effect(() => (subject = subject || user));

  let bannerUrl = $derived(
    $banner?.id && $banner.id === subject?.id && $banner.src
      ? $banner.src
      : subject?.banner &&
          subject.banner !== "undefined" &&
          subject.banner !== undefined
        ? subject.banner
        : null,
  );

  // Convert relative URLs to full backend URLs for production compatibility
  let bg = $derived(bannerUrl ? `url(${getImageUrl(bannerUrl)})` : null);
  const DEFAULT_CARD_URL = "https://card.dgentech.io";
  const isValidDGENCardUrl = (url) => {
    try {
      const parsed = new URL(url);
      const allowedHosts = new Set(["card.dgentech.io", "dgentech.io"]);
      return parsed.protocol === "https:" && allowedHosts.has(parsed.hostname);
    } catch (e) {
      return false;
    }
  };
  let DGENCardUrl = $derived.by(() => {
    const configured = publicEnv.PUBLIC_DGENCARD_IS_LIVE_URL || "";
    if (isValidDGENCardUrl(configured)) {
      return configured;
    }
    return DEFAULT_CARD_URL;
  });

  const links = $derived([
    {
      href: `/${user?.username}`,
      icon: "ph:house-bold",
      label: "HOME",
      reload: true,
    },
    {
      href: `/${user?.username}/receive`,
      icon: "ph:arrow-down-bold",
      flip: "horizontal",
      label: "RECEIVE",
    },
    {
      href: `/payments`,
      icon: "ph:clock-bold",
      label: "TX HISTORY",
    },
    {
      href: `/send`,
      icon: "ph:paper-plane-right-bold",
      label: "SEND",
    },
    // {
    //   href: `/logout`,
    //   icon: "ph:sign-out-bold",
    //   label: "Logout",
    // },
  ]);

  const handleHomeClick = (event, href) => {
    if (!browser) return;
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    // A full page reload here threw away the in-memory PIN unlock, so tapping
    // Home asked for the PIN again. Navigate inside the app and refresh the
    // page data instead.
    void goto(href, { invalidateAll: true });
  };

  let opacity = $derived((href) =>
    $page.url.pathname === href
      ? "opacity-100"
      : "opacity-90 hover:opacity-none",
  );

  // Phones: only the menu button shows at first. Tapping it slides the other
  // buttons out to its left, and tapping it again, choosing a button, tapping
  // outside, pressing Escape or changing page folds them away again.
  let navOpen = $state(false);
  const closeNav = () => (navOpen = false);
  const toggleNav = () => (navOpen = !navOpen);

  // Small account button under the Settings button: your username, and a
  // floating panel with your Lightning Address, Copy and QR. It floats over
  // the page, so opening it never moves anything else.
  let acctOpen = $state(false);
  const closeAcct = () => (acctOpen = false);
  let acctEl = $state();
  const toggleAcct = () => (acctOpen = !acctOpen);
  let acctLnAddress = $derived(
    $lnAddressStore.lnAddress || user?.lightningAddress,
  );
  let acctName = $derived(user?.display || user?.username || "");
  $effect(() => {
    $page.url.pathname;
    navOpen = false;
  });
</script>

<svelte:window
  bind:innerWidth={w}
  onpointerdown={(e) => {
    // Close the account panel on any press outside it, even where a button
    // swallows the click.
    if (acctOpen && acctEl && !acctEl.contains(e.target)) closeAcct();
  }}
  onkeydown={(e) => {
    if (e.key === "Escape") {
      closeNav();
      closeAcct();
    }
  }}
/>

{#if !$loading}
  <header
    class="dg-app-header glass backdrop-blur-xl h-[165px] w-full relative mb-3 lg:mb-5 !z-30 border-b dark:border-white/10 border-gray-300/50 {bg
      ? 'dark:bg-black/40 bg-white/40'
      : ''}"
    style:background-image={bg}
  >
    <!-- DGEN wordmark, top left, plain (no circle). -->
    <a
      href={user ? `/${user.username}` : "/"}
      class="dg-header-logo"
      aria-label="DGEN Wallet home"
      data-sveltekit-preload-data="off"
    >
      <img src="/images/dgen-logo-white.svg" alt="DGEN" />
    </a>
    <nav class="dg-nav flex justify-end items-center gap-1.5 md:gap-4">
      {#if user}
        <OutClick onOutClick={closeNav} class="dg-nav-group">
          <!-- DGEN Card: compact card icon with a small label. -->
          <a
            href={DGENCardUrl}
            target="_blank"
            rel="noopener noreferrer"
            class="btn-menu dg-card-link flex-col gap-1"
            aria-label="DGEN CARD"
          >
            <span class="btn-menu dg-card-circle">
              <iconify-icon
                noobserver
                icon="ph:credit-card-bold"
                width={w > 640 ? 32 : 22}
              ></iconify-icon>
            </span>
            <span class="dg-card-label">DGEN CARD</span>
          </a>
          <div id="dg-nav-links" class="dg-nav-links" class:dg-open={navOpen}>
            {#each links as { href, icon, flip, label, reload }}
              <a
                {href}
                class="btn-menu {opacity(href)} flex-col gap-1"
                aria-label={label}
                data-sveltekit-preload-data="off"
                onclick={(event) => {
                  closeNav();
                  if (reload) handleHomeClick(event, href);
                }}
              >
                <iconify-icon noobserver {icon} width={w > 640 ? 32 : 22} {flip}
                ></iconify-icon>
                <span
                  class="hidden md:block text-xs font-semibold whitespace-nowrap"
                  >{label}</span
                >
              </a>
            {/each}
            <!-- Phones: Settings, Sign out and the website link stay in the
                 existing menu, reached from the gear at the end of the row. -->
            <div class="md:hidden">
              <Menu {opacity} {user} t={$t} {w} mode="phone" />
            </div>
          </div>
          <!-- Phones: the one button that is always there. -->
          <button
            type="button"
            class="btn-menu dg-hamburger md:!hidden"
            aria-label={navOpen ? "Close menu" : "Open menu"}
            aria-expanded={navOpen}
            aria-controls="dg-nav-links"
            onclick={toggleNav}
          >
            <iconify-icon
              noobserver
              icon={navOpen ? "ph:x-bold" : "ph:list-bold"}
              width="22"
            ></iconify-icon>
          </button>
          <!-- Desktop: the labelled buttons and Settings menu, unchanged. -->
          <div class="hidden md:block">
            <Menu {opacity} {user} t={$t} {w} mode="desktop" />
          </div>
        </OutClick>
      {:else}
        <a href={`/login?redirect=${$page.url.pathname}`}>
          <button
            class="glass backdrop-blur-xl bg-white/10 border border-white/20 px-6 py-3 !rounded-full text-white font-semibold hover:bg-white/20 transition-all duration-300"
            >{$t("nav.signIn")}</button
          >
        </a>
      {/if}
    </nav>
    {#if user}
      <div class="dg-acct" data-testid="account-chip" bind:this={acctEl}>
        <div>
          <button
            type="button"
            class="dg-acct-btn"
            aria-haspopup="true"
            aria-expanded={acctOpen}
            aria-controls="dg-acct-panel"
            onclick={toggleAcct}
          >
            <span class="dg-acct-name">Lightning Address</span>
            <iconify-icon
              noobserver
              icon="ph:caret-down-bold"
              width="11"
              class="dg-acct-caret"
              class:dg-acct-flip={acctOpen}
            ></iconify-icon>
          </button>
          <!-- The username now sits about 24px below the top of the
               button, right-aligned under it. -->
          <span class="dg-acct-user" data-testid="account-username"
            >{acctName}</span
          >
          {#if acctOpen}
            <div id="dg-acct-panel" class="dg-acct-panel">
              <div class="dg-acct-title">Lightning Address</div>
              {#if acctLnAddress}
                <div class="dg-acct-row">
                  <span class="dg-acct-addr" data-testid="account-chip-address"
                    >{acctLnAddress}</span
                  >
                  <button
                    type="button"
                    class="dg-acct-icon"
                    aria-label="Copy Lightning address"
                    onclick={() => copy(acctLnAddress)}
                  >
                    <iconify-icon noobserver icon="ph:copy-bold" width="18"
                    ></iconify-icon>
                  </button>
                  <a
                    href={`/${user.username}/receive?show=lightning-address`}
                    class="dg-acct-icon"
                    aria-label="View QR code"
                    onclick={closeAcct}
                  >
                    <iconify-icon noobserver icon="ph:qr-code-bold" width="18"
                    ></iconify-icon>
                  </a>
                </div>
              {:else if $lnAddressLoading}
                <div class="dg-acct-wait">
                  Setting up your Lightning Address...
                </div>
              {:else}
                <div class="dg-acct-wait">No Lightning Address yet</div>
              {/if}
            </div>
          {/if}
        </div>
      </div>
    {/if}
    <!-- Beta notice on every signed-in app page, centred under the top row.
         Phones: a plain gold pill. Desktop: a frosted glass pill with a BETA
         badge. -->
    {#if user}
      <p class="dg-beta-note" data-testid="beta-note">
        <span class="dg-beta-inner">
          <span class="dg-beta-badge" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M9 3h6" />
              <path
                d="M10 3v6.2L4.8 18.1A2 2 0 0 0 6.5 21h11a2 2 0 0 0 1.7-2.9L14 9.2V3"
              />
              <path d="M7.2 15h9.6" />
            </svg>
            <span>BETA</span>
          </span>
          <span class="dg-beta-text"
            >DGEN Wallet is in beta. We are still improving it, so start with
            small amounts.</span
          >
        </span>
      </p>
    {/if}
  </header>
{/if}

<style>
  .btn-menu {
    @apply flex justify-center items-center glass backdrop-blur-xl bg-black/50 border-dgen-aqua/20 border-dgen-cyan/30 border text-dgen-aqua p-2 rounded-full w-12 h-12 sm:w-16 sm:h-16 md:w-auto md:h-auto md:rounded-2xl md:px-3 md:py-2 drop-shadow-xl hover:border-dgen-aqua/50 hover:bg-dgen-aqua/10 transition-all duration-300;
  }

  header {
    z-index: 50;
    view-transition-name: header;
  }

  /* Wordmark, top left, in line with the buttons on the right. */
  .dg-header-logo {
    position: absolute;
    left: 12px;
    top: 18px;
    z-index: 2;
    display: block;
    line-height: 0;
  }
  .dg-header-logo img {
    display: block;
    height: 22px;
    width: auto;
  }

  /* Top row: padding, and the group that holds Card, the button row and the
     menu button. */
  .dg-nav {
    padding: 10px 8px 0 8px;
  }
  .dg-nav :global(.dg-nav-group) {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
  }
  .dg-nav-links {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  /* Phones and small tablets (under 768px): one menu button, the rest fold
     out to its left. Every button here is one 38px circle. */
  @media (max-width: 767px) {
    .dg-nav :global(.btn-menu) {
      width: 38px;
      height: 38px;
      min-width: 38px;
      min-height: 38px;
      padding: 0;
      border-radius: 9999px;
      flex-shrink: 0;
    }
    .dg-nav-links {
      gap: 4px;
      overflow: hidden;
      max-width: 0;
      opacity: 0;
      visibility: hidden;
      transition:
        max-width 0.22s ease,
        opacity 0.18s ease,
        visibility 0s linear 0.22s;
    }
    .dg-nav-links.dg-open {
      max-width: 260px;
      opacity: 1;
      visibility: visible;
      transition:
        max-width 0.22s ease,
        opacity 0.18s ease 0.04s,
        visibility 0s;
    }
    /* The card icon makes room while the row is open. */
    .dg-nav :global(.dg-nav-group:has(.dg-open) .dg-card-link) {
      display: none;
    }
    /* DGEN Card on phones: the same 38px glass circle as the other header
       buttons, with the icon centred and a small label under the circle. The
       label is placed below the circle without taking space, so the circle
       lines up with the hamburger and the header does not grow. */
    .dg-nav :global(.btn-menu.dg-card-link) {
      position: relative;
      display: block;
      flex: none;
      width: auto;
      height: auto;
      min-width: 0;
      min-height: 0;
      padding: 0;
      border: 0;
      border-radius: 0;
      background: transparent;
      box-shadow: none;
      filter: none;
      backdrop-filter: none;
      line-height: 0;
    }
    .dg-card-label {
      position: absolute;
      top: calc(100% + 3px);
      left: 50%;
      transform: translateX(-50%);
    }
    .dg-card-label {
      color: #74ebd5;
      font-size: 7.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      line-height: 1;
      white-space: nowrap;
    }
  }
  /* Desktop: the card button looks like the other labelled buttons. */
  @media (min-width: 768px) {
    .dg-nav {
      padding: 20px 20px 0 20px;
    }
    .dg-nav :global(.dg-nav-group) {
      gap: 16px;
    }
    .dg-nav-links {
      gap: 16px;
    }
    /* Desktop: the outer card link is a normal labelled button (icon over
       label), so the inner circle is neutralised. */
    .dg-nav :global(.btn-menu.dg-card-circle) {
      display: flex;
      width: auto;
      height: auto;
      min-width: 0;
      min-height: 0;
      padding: 0;
      border: 0;
      border-radius: 0;
      background: transparent;
      box-shadow: none;
      filter: none;
      backdrop-filter: none;
    }
    .dg-card-label {
      font-size: 12px;
      font-weight: 600;
      line-height: 1rem;
      white-space: nowrap;
    }
    .dg-header-logo {
      left: 24px;
      top: 30px;
    }
    .dg-header-logo img {
      height: 36px;
    }
  }

  /* Beta notice, centred under the top row and 24px lower than before.
     Phones: Cole's plain dark pill with a thin gold border and gold text. */
  .dg-beta-note {
    position: absolute;
    left: 0;
    right: 0;
    top: 86px;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    margin: 0;
    padding: 0 16px;
    pointer-events: none;
  }
  .dg-beta-inner {
    display: flex;
    align-items: center;
    justify-content: center;
    max-width: 300px;
    padding: 6px 12px;
    border-radius: 18px;
    text-align: center;
    text-wrap: balance;
    color: #e0bb6a;
    background: linear-gradient(
      180deg,
      rgba(34, 38, 32, 0.92) 0%,
      rgba(26, 31, 29, 0.92) 100%
    );
    border: 1px solid rgba(176, 146, 78, 0.55);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.28);
  }
  .dg-beta-text {
    font-size: 11px;
    font-weight: 600;
    line-height: 1.3;
  }
  .dg-beta-badge {
    display: none;
  }
  /* Phones: a shorter header, since there is no round avatar to make room
     for any more. */
  @media (max-width: 767px) {
    .dg-app-header {
      height: 156px;
      margin-bottom: 12px;
    }
    .dg-beta-note {
      top: 108px;
    }
  }
  /* Short phones (for example 360x640): a little tighter so the wallet panel
     and the send keypad still fit on the first screen. */
  @media (max-width: 425px) and (max-height: 700px) {
    .dg-app-header {
      height: 150px;
      margin-bottom: 8px;
    }
    .dg-beta-note {
      top: 108px;
    }
    .dg-beta-inner {
      padding: 4px 10px;
      border-radius: 14px;
    }
    .dg-beta-text {
      font-size: 10px;
      line-height: 1.2;
    }
  }
  /* Desktop beta notice: a frosted glass pill with an aqua-to-violet edge and
     a flask BETA badge, centred in the header and 24px lower than before. */
  @media (min-width: 768px) {
    .dg-beta-note {
      top: 108px;
      padding: 0;
    }
    .dg-beta-inner {
      max-width: none;
      gap: 14px;
      padding: 5px 24px 5px 6px;
      border-radius: 999px;
      border: 1.5px solid transparent;
      background:
        linear-gradient(135deg, rgba(16, 30, 36, 0.82), rgba(22, 24, 42, 0.82))
          padding-box,
        linear-gradient(90deg, #74ebd5 0%, #5fe5d0 45%, #9688dd 100%) border-box;
      -webkit-backdrop-filter: blur(14px);
      backdrop-filter: blur(14px);
      box-shadow:
        0 6px 22px rgba(0, 0, 0, 0.35),
        0 0 22px rgba(116, 235, 213, 0.18),
        0 0 26px rgba(150, 136, 221, 0.14);
      color: #a9e6e2;
    }
    .dg-beta-badge {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      height: 32px;
      padding: 0 13px;
      border-radius: 999px;
      color: #bff5ec;
      background: linear-gradient(
        135deg,
        rgba(116, 235, 213, 0.2),
        rgba(150, 136, 221, 0.24)
      );
      border: 1px solid rgba(116, 235, 213, 0.42);
    }
    .dg-beta-badge span {
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.16em;
    }
    .dg-beta-text {
      font-size: 15px;
      font-weight: 600;
      white-space: nowrap;
    }
  }

  /* Account button: small, glass, right-aligned under the Settings button. */
  .dg-acct {
    position: absolute;
    right: 8px;
    top: 62px;
    z-index: 60;
  }
  .dg-acct-btn {
    display: flex;
    align-items: center;
    gap: 5px;
    max-width: 170px;
    height: 22px;
    padding: 0 9px;
    border-radius: 999px;
    border: 1px solid rgba(116, 235, 213, 0.3);
    background: rgba(0, 0, 0, 0.45);
    -webkit-backdrop-filter: blur(12px);
    backdrop-filter: blur(12px);
    color: #bff5ec;
    font-size: 11px;
    font-weight: 600;
    line-height: 1;
    transition:
      border-color 0.2s ease,
      background 0.2s ease;
  }
  .dg-acct-btn:hover {
    border-color: rgba(116, 235, 213, 0.6);
    background: rgba(116, 235, 213, 0.1);
  }
  .dg-acct-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dg-acct-caret {
    flex: none;
    transition: transform 0.2s ease;
  }
  .dg-acct-flip {
    transform: rotate(180deg);
  }
  /* The username sits about 24px below the top of the button. */
  .dg-acct-user {
    position: absolute;
    top: 24px;
    right: 9px;
    max-width: 150px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: #bff5ec;
    font-size: 11px;
    font-weight: 600;
    line-height: 16px;
    pointer-events: none;
  }
  .dg-acct-panel {
    position: absolute;
    /* Opens below the username line, not over it. */
    top: 46px;
    right: 0;
    z-index: 70;
    /* Grow to fit the Lightning Address on one line, never past the screen. */
    width: max-content;
    min-width: 272px;
    max-width: calc(100vw - 32px);
    padding: 10px 12px;
    border-radius: 16px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    background: rgba(12, 16, 20, 0.94);
    -webkit-backdrop-filter: blur(16px);
    backdrop-filter: blur(16px);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
    color: #fff;
  }
  .dg-acct-title {
    margin-bottom: 6px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: rgba(116, 235, 213, 0.85);
  }
  .dg-acct-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .dg-acct-addr {
    flex: 0 1 auto;
    min-width: 0;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    /* Very long addresses scroll sideways inside the card instead of
       wrapping or pushing the card off the screen. */
    overflow-x: auto;
    scrollbar-width: none;
  }
  .dg-acct-addr::-webkit-scrollbar {
    display: none;
  }
  .dg-acct-icon {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    color: #bff5ec;
    transition: background 0.2s ease;
  }
  .dg-acct-icon:hover {
    background: rgba(116, 235, 213, 0.2);
  }
  .dg-acct-wait {
    font-size: 12px;
    color: rgba(255, 255, 255, 0.65);
  }
  /* Desktop: sits right under the labelled Settings button, same right edge. */
  @media (min-width: 768px) {
    .dg-acct {
      right: 20px;
      top: 94px;
    }
    .dg-acct-btn {
      height: 24px;
      max-width: 150px;
      font-size: 12px;
    }
  }

  /* Small desktop windows and tablets: the beta notice wraps to two lines so
     it stays clear of the account button under Settings. */
  @media (min-width: 768px) and (max-width: 1023px) {
    .dg-app-header {
      height: 176px;
    }
    .dg-beta-inner {
      max-width: 480px;
      border-radius: 28px;
    }
    .dg-beta-text {
      white-space: normal;
      text-wrap: balance;
    }
  }
</style>
