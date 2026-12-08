<script>
  import { env as publicEnv } from "$env/dynamic/public";
  import { browser } from "$app/environment";
  import { banner, theme, newPayment } from "$lib/store";
  import { getImageUrl } from "$lib/utils";
  import Avatar from "$comp/Avatar.svelte";
  import Menu from "$comp/Menu.svelte";
  import { loading, t } from "$lib/translations";
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";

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

  let avatarSize = $derived(
    w !== undefined && w < 426 ? 24 : 32, // mobile vs desktop
  );
</script>

<svelte:window bind:innerWidth={w} />

{#if !$loading}
  <header
    class="dg-app-header glass backdrop-blur-xl h-[175px] w-full relative mb-16 lg:mb-5 !z-30 border-b dark:border-white/10 border-gray-300/50 {bg
      ? 'dark:bg-black/40 bg-white/40'
      : ''}"
    style:background-image={bg}
  >
    <nav
      class="flex justify-end items-center space-x-2 sm:space-x-4 p-3 sm:p-5 pr-2 sm:pr-5"
    >
      {#if user}
        {#each links as { href, icon, flip, label, reload }}
          <a
            {href}
            class="btn-menu {opacity(href)} flex-col gap-1"
            aria-label={label}
            data-sveltekit-preload-data="off"
            onclick={reload
              ? (event) => handleHomeClick(event, href)
              : undefined}
          >
            <iconify-icon noobserver {icon} width={w > 640 ? 32 : 24} {flip}
            ></iconify-icon>
            <span
              class="hidden md:block text-xs font-semibold whitespace-nowrap"
              >{label}</span
            >
          </a>
        {/each}
        <Menu {opacity} {user} t={$t} {w} />
      {:else}
        <a href={`/login?redirect=${$page.url.pathname}`}>
          <button
            class="glass backdrop-blur-xl bg-white/10 border border-white/20 px-6 py-3 !rounded-full text-white font-semibold hover:bg-white/20 transition-all duration-300"
            >{$t("nav.signIn")}</button
          >
        </a>
      {/if}
    </nav>
    <!-- DGEN Card -->
    <div class="mr-2 sm:mr-5 flex justify-end">
      <a
        href={DGENCardUrl}
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex items-center gap-1 sm:gap-2 px-2 sm:px-4 py-1 sm:py-2 rounded-xl bg-gradient-to-r from-blue-600/20 to-purple-600/20 border-2 border-blue-500/30"
      >
        <div>
          <iconify-icon
            icon="ph:credit-card-bold"
            class="text-blue-400"
            width="16"
          ></iconify-icon>
        </div>
        <div class="flex flex-col items-center">
          <span class="text-xs sm:text-sm font-semibold text-blue-300"
            >DGEN Card is live</span
          >
          <span class="text-[7px] sm:text-xs font-semibold text-blue-300"
            >(click here to see it)</span
          >
        </div>
      </a>
    </div>
    <!-- Beta notice on every signed-in app page. Phones: a plain gold pill
         (Cole's pick). Desktop: a frosted glass pill with a BETA badge. -->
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
    {#if subject}
      <!--
        The avatar straddles the header's bottom edge, so its overhang is
        space the page below cannot use. That makes the two values here a
        PAIR, and they must be changed together:

            header mb-*  >  avatar -bottom-*

        Break that and the avatar lands on top of whatever follows. It did:
        mb-16 was reduced to mb-6 at lg while the overhang stayed at 64px,
        and the profile username — which is left-aligned, directly beneath
        the avatar, not centred — was overlapped.

        mobile : mb-16 (64) vs -bottom-64  -> straddles half out, unchanged
        lg+    : mb-8  (32) vs -bottom-4   -> 16px clear, content sits higher
      -->
      <div
        class="dg-header-avatar absolute md:w-[64px] md:mx-auto lg:left-[154px] xl:left-[194px] left-[calc(50vw-64px)] -bottom-[64px] lg:-bottom-4 z-30"
      >
        <Avatar user={subject} size={avatarSize} />
      </div>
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

  /* Phone beta notice: Cole's pick. A plain dark pill with a thin gold
     border and gold text, sitting in the open space at the top left of the
     "DGEN Card is live" chip. */
  .dg-beta-note {
    position: absolute;
    left: 10px;
    right: 150px;
    top: 62px;
    bottom: 62px;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    margin: 0;
    pointer-events: none;
  }
  .dg-beta-inner {
    display: flex;
    align-items: center;
    justify-content: center;
    max-width: 100%;
    padding: 6px 12px;
    border-radius: 18px;
    text-align: center;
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
  /* Small phones: a shorter header and a 72px avatar pull the wallet panel
     up so the action buttons are easier to reach. The pair rule above still
     holds: header margin-bottom (40px) equals the avatar overhang (40px),
     and the avatar top (110px) sits just under the beta note and card row. */
  @media (max-width: 425px) {
    .dg-app-header {
      height: 150px;
      margin-bottom: 40px;
    }
    .dg-header-avatar {
      bottom: -40px;
      left: calc(50vw - 48px);
    }
    .dg-header-avatar :global(a > div) {
      width: 72px;
      height: 72px;
    }
    .dg-beta-note {
      bottom: 40px;
    }
  }
  /* Short phones (for example 360x640): pull the wallet panel up so the
     Receive, Send, Swap, Buy and Scan buttons are on the first screen, above
     the price bar at the bottom. Taller phones are not changed. The note
     moves up beside the menu buttons, left of the Home button. */
  @media (max-width: 425px) and (max-height: 700px) {
    .dg-app-header {
      height: 112px;
      margin-bottom: 34px;
    }
    .dg-header-avatar {
      bottom: -34px;
    }
    .dg-header-avatar :global(a > div) {
      width: 68px;
      height: 68px;
    }
    /* Below the menu buttons, in the open space left of the centered
       avatar, so the note never covers the Home button. */
    .dg-beta-note {
      top: 64px;
      bottom: auto;
      left: 8px;
      right: auto;
      width: 124px;
    }
    .dg-beta-inner {
      width: 100%;
      padding: 4px 6px;
      border-radius: 12px;
    }
    .dg-beta-text {
      font-size: 9px;
      line-height: 1.2;
    }
  }
  /* Desktop beta notice: Cole's pick. A frosted glass pill with an
     aqua-to-violet edge and a flask BETA badge, centred in the header
     between the DGEN logo and the DGEN Card chip. The whole sentence is one
     colour. */
  @media (min-width: 768px) {
    .dg-beta-note {
      top: 84px;
      bottom: auto;
      left: 50%;
      right: auto;
      transform: translateX(-50%);
      justify-content: center;
    }
    .dg-beta-inner {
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
</style>
