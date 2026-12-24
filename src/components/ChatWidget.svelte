<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/stores";
  import {
    isChatHiddenPath,
    isChatHiddenOnAllViewports,
  } from "$lib/chatVisibility";
  import { renderSafeMarkdown } from "$lib/safeMarkdown";
  import { detectSensitiveChatInput } from "$lib/security/chatGuard";
  import {
    chatErrorCodeForStatus,
    chatErrorMessage,
  } from "$lib/chatWidgetErrors";

  // Types
  type ChatRole = "user" | "assistant";

  interface ChatMessage {
    id: string;
    role: ChatRole;
    content: string;
    createdAt: number;
    html?: string;
  }

  interface ChatResponse {
    user_id?: string;
    session_token?: string;
    answer?: string;
  }

  // Props
  interface Props {
    apiBase: string;
    userId?: string;
  }

  let { apiBase, userId }: Props = $props();

  const formPath = $derived(isChatHiddenPath($page.url.pathname));
  const hideChatEverywhere = $derived(
    isChatHiddenOnAllViewports($page.url.pathname),
  );

  // Landing page: on short phones the launcher moves up to the right side,
  // because its usual bottom corner covers Create Account or Sign In.
  const landingPath = $derived($page.url.pathname === "/");
  // Only park the launcher beside the logo while the hero is on screen.
  // After the visitor scrolls down, it returns to its usual bottom corner.
  let pageScrolled = $state(false);

  // Config
  const MAX_MESSAGE_LENGTH = 1000;
  const SEND_COOLDOWN_MS = 300;
  const REQUEST_TIMEOUT_MS = 60000;
  const REASSURE_DELAY_MS = 30000; // switch label after 30s to reassure the user
  const MAX_MESSAGES_STORED = 200;
  const LABEL_THINKING = "Thinking…";
  const LABEL_REASSURE = "Still thinking, please wait…";
  let lastSendTime = 0;

  // State
  let isOpen = $state(false);
  let sessionToken = $state("");
  let sessionUserId = $state<string | undefined>(userId);
  let messages = $state<ChatMessage[]>([]);
  let input = $state("");
  let isReady = $state(false);
  let isSending = $state(false);
  let error = $state<string | null>(null);
  let showPrompt = $state(true);
  let showDisclaimer = $state(false);
  let disclaimerAgreed = $state(false);
  let isApiBaseValid = $state(true);
  let sendingLabel = $state(LABEL_THINKING);
  // On phones the on-screen keyboard shrinks the visual viewport; these keep
  // the panel (and its input) above it.
  let keyboardInset = $state(0);
  let viewportHeight = $state(0);

  // Ref
  let bottomRef = $state<HTMLDivElement>();
  let textareaRef = $state<HTMLTextAreaElement>();
  let disclaimerWindowRef = $state<HTMLDivElement>();
  let disclaimerCloseRef = $state<HTMLButtonElement>();
  let abortController: AbortController | null = null;
  let mounted = false;

  // Helpers for storage keys
  const buildKey = (suffix: string, userId?: string) =>
    `dgen_${suffix}_${userId ?? "anon"}`;
  const userKeyFor = (userId?: string) => buildKey("user", userId);
  const tokenKeyFor = (userId?: string) => buildKey("token", userId);

  // UI helpers
  function toggleOpen() {
    isOpen = !isOpen;
    if (isOpen && !disclaimerAgreed) {
      showDisclaimer = true;
    } else if (!isOpen) {
      showDisclaimer = false;
    }
  }

  function appendMessage(message: ChatMessage) {
    messages = [...messages, message].slice(-MAX_MESSAGES_STORED);
  }

  function closeDisclaimer() {
    disclaimerAgreed = true;
    error = null;
    showDisclaimer = false;
  }

  function declineDisclaimer() {
    disclaimerAgreed = false;
    showDisclaimer = false;
    isOpen = false;
    error = null;
  }

  function trapDisclaimerFocus(event: KeyboardEvent) {
    if (event.key !== "Tab" || !disclaimerWindowRef) return;

    const focusables = disclaimerWindowRef.querySelectorAll<
      HTMLButtonElement | HTMLInputElement
    >(
      "button, input, [href], select, textarea, [tabindex]:not([tabindex='-1'])",
    );
    if (!focusables.length) return;

    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    if (event.shiftKey) {
      if (document.activeElement === first) {
        event.preventDefault();
        (last as HTMLElement).focus();
      }
    } else if (document.activeElement === last) {
      event.preventDefault();
      (first as HTMLElement).focus();
    }
  }

  function handleGlobalKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    if (showDisclaimer) {
      declineDisclaimer();
      return;
    }
    if (isOpen) {
      isOpen = false;
    }
  }

  // Perform a single POST attempt with a given timeout. Throws on any error.
  // Throws Error("UNMOUNT") when the widget is torn down mid-request.
  async function doFetch(
    text: string,
    timeoutMs: number,
  ): Promise<ChatMessage> {
    abortController = new AbortController();
    const timeoutId = window.setTimeout(() => {
      abortController?.abort(new Error("TIMEOUT"));
    }, timeoutMs);

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (sessionToken) {
        headers["X-Session-Token"] = sessionToken;
      }

      const res = await fetch(apiBase, {
        method: "POST",
        headers,
        signal: abortController.signal,
        body: JSON.stringify({ message: text }),
      });

      if (!res.ok) {
        const code = chatErrorCodeForStatus(res.status);
        if (code === "AUTH_EXPIRED") {
          sessionToken = "";
          sessionUserId = undefined;
        }
        throw new Error(code);
      }

      let data: ChatResponse;
      try {
        data = (await res.json()) as ChatResponse;
      } catch {
        throw new Error("INVALID_JSON");
      }

      if (data.user_id) {
        sessionUserId = data.user_id;
        window.sessionStorage.setItem(userKeyFor(sessionUserId), sessionUserId);
      }
      if (data.session_token) {
        sessionToken = data.session_token;
        window.sessionStorage.setItem(
          tokenKeyFor(sessionUserId),
          data.session_token,
        );
      }

      const answer: string =
        data.answer ??
        "I did not receive a response. Please try again in a moment.";

      return {
        id: `assistant-${Date.now()}`,
        role: "assistant",
        content: answer,
        createdAt: Date.now(),
        html: await renderSafeMarkdown(answer).catch((err) => {
          // Fail closed: drop HTML if markdown render or sanitize fails
          console.warn("renderSafeMarkdown failed", err);
          return undefined;
        }),
      };
    } catch (err) {
      // Re-raise unmount aborts as a named error so sendMessage can silently exit.
      // Must be checked here while abortController is still set (before finally clears it).
      if (err instanceof Error && err.name === "AbortError") {
        const reason = abortController?.signal?.reason;
        if (reason instanceof Error && reason.message === "UNMOUNT") {
          throw new Error("UNMOUNT");
        }
      }
      throw err;
    } finally {
      abortController = null;
      window.clearTimeout(timeoutId);
    }
  }

  async function sendMessage() {
    if (!isReady) return;
    if (!disclaimerAgreed) {
      error = "Please agree to the disclaimer before using the chat.";
      showDisclaimer = true;
      return;
    }

    // Enforce a cooldown period to prevent message spamming
    const now = Date.now();
    if (now - lastSendTime < SEND_COOLDOWN_MS) {
      return;
    }
    lastSendTime = now;

    const text = input.trim();
    if (!text || isSending) return;
    const guard = detectSensitiveChatInput(text);
    if (guard.blocked) {
      error =
        guard.message ||
        "For your security, do not enter recovery phrases or PINs in chat.";
      return;
    }
    if (text.length > MAX_MESSAGE_LENGTH) {
      error = `Messages are limited to ${MAX_MESSAGE_LENGTH} characters. Please shorten your message.`;
      return;
    }

    if (!isApiBaseValid) {
      error = "Chat is not configured correctly. Please try again later.";
      return;
    }

    error = null;
    isSending = true;
    sendingLabel = LABEL_THINKING;

    appendMessage({
      id: `user-${Date.now()}`,
      role: "user",
      content: text,
      createdAt: Date.now(),
    });
    input = "";

    const reassureTimer = window.setTimeout(() => {
      sendingLabel = LABEL_REASSURE;
    }, REASSURE_DELAY_MS);

    try {
      const assistantMessage = await doFetch(text, REQUEST_TIMEOUT_MS);
      if (!mounted) return;
      appendMessage(assistantMessage);
    } catch (err) {
      if (err instanceof Error && err.message === "UNMOUNT") {
        return; // Silent cleanup on unmount
      }

      if (err instanceof Error && err.message === "AUTH_EXPIRED") {
        window.sessionStorage.removeItem(userKeyFor(sessionUserId));
        window.sessionStorage.removeItem(tokenKeyFor(sessionUserId));
        sessionToken = "";
        sessionUserId = undefined;
      }
      const message = chatErrorMessage(err);

      appendMessage({
        id: `assistant-error-${Date.now()}`,
        role: "assistant",
        content: message,
        createdAt: Date.now(),
      });
    } finally {
      window.clearTimeout(reassureTimer);
      isSending = false;
      sendingLabel = LABEL_THINKING;
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isSending) sendMessage();
    }
  }

  function handleInput(e: Event) {
    const target = e.target as HTMLTextAreaElement;
    let value = target.value;

    if (value.length > MAX_MESSAGE_LENGTH) {
      value = value.slice(0, MAX_MESSAGE_LENGTH);
    }

    input = value;
    target.value = value;

    target.style.height = "auto";
    target.style.height = `${target.scrollHeight}px`;
  }

  // Lifecycle - Initialize session and messages
  onMount(() => {
    const onScroll = () => {
      pageScrolled = window.scrollY > 40;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    // Validate apiBase once on mount
    try {
      const target = new URL(apiBase);
      if (target.protocol !== "https:" && target.hostname !== "localhost") {
        isApiBaseValid = false;
      }
    } catch {
      isApiBaseValid = false;
    }

    // Warm-up ping: fire a GET to wake the Cloud Run instance while the user
    // reads the disclaimer and types their first message. Errors are ignored.
    if (isApiBaseValid) {
      fetch(apiBase, {
        method: "GET",
        signal: AbortSignal.timeout(10000),
      }).catch(() => {});
    }

    const storage = window.sessionStorage;

    const storedUserId =
      storage.getItem(userKeyFor(sessionUserId)) ??
      storage.getItem(userKeyFor());
    if (storedUserId) {
      sessionUserId = storedUserId;
    } else if (sessionUserId) {
      storage.setItem(userKeyFor(sessionUserId), sessionUserId);
    }

    const storedToken =
      storage.getItem(tokenKeyFor(sessionUserId)) ??
      storage.getItem(tokenKeyFor());
    if (storedToken) {
      sessionToken = storedToken;
    }

    const intro =
      "Hello! I'm DGEN AI Assistant, your guide to this DGEN app. How can I help you today?";

    // Set intro synchronously so the message appears immediately (no empty-state flash),
    // then patch in the rendered HTML once markdown resolves.
    const introMessage: ChatMessage = {
      id: "assistant-intro",
      role: "assistant",
      content: intro,
      createdAt: Date.now(),
    };
    messages = [introMessage];
    renderSafeMarkdown(intro)
      .then((html) => {
        messages = messages.map((m) =>
          m.id === introMessage.id ? { ...m, html } : m,
        );
      })
      .catch((err) => {
        // Fail closed: leave html undefined so plain text renders instead
        console.warn("renderSafeMarkdown failed", err);
      });

    mounted = true;
    isReady = true;
    const promptTimer = window.setTimeout(() => {
      showPrompt = false;
    }, 3000);
    window.addEventListener("keydown", handleGlobalKeydown);

    const vv = window.visualViewport;
    const updateViewport = () => {
      if (!vv) return;
      viewportHeight = Math.round(vv.height);
      // Space at the bottom of the layout viewport hidden by the keyboard.
      const hidden = window.innerHeight - vv.height - vv.offsetTop;
      keyboardInset = hidden > 80 ? Math.round(hidden) : 0;
    };
    updateViewport();
    vv?.addEventListener("resize", updateViewport);
    vv?.addEventListener("scroll", updateViewport);

    return () => {
      mounted = false;
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", handleGlobalKeydown);
      vv?.removeEventListener("resize", updateViewport);
      vv?.removeEventListener("scroll", updateViewport);

      // Abort any in-flight requests on unmount
      if (abortController) {
        abortController.abort(new Error("UNMOUNT"));
      }
      window.clearTimeout(promptTimer);
    };
  });

  // Let other fixed bars (the install banner) step aside while chat is open.
  $effect(() => {
    document.body.classList.toggle("dgen-chat-open", isOpen);
    return () => document.body.classList.remove("dgen-chat-open");
  });

  // Auto-scroll to bottom
  $effect(() => {
    if (isOpen && messages.length > 0) {
      bottomRef?.scrollIntoView({ behavior: "smooth" });
    }
  });

  // Focus Handling
  $effect(() => {
    if (isOpen && textareaRef) {
      textareaRef.focus();
    }
  });

  $effect(() => {
    if (showDisclaimer) {
      if (disclaimerAgreed) {
        disclaimerCloseRef?.focus();
      } else {
        disclaimerWindowRef?.focus();
      }
    }
  });
</script>

<!-- Floating button -->
{#if showPrompt && !formPath && !hideChatEverywhere}
  <div class="prompt-bubble" role="status" aria-live="polite">
    Ask me anything
  </div>
{/if}
<button
  class="floating-button"
  class:chat-hide-on-phone-form={formPath && !isOpen}
  class:chat-hide-always={hideChatEverywhere && !isOpen}
  class:chat-landing-short={landingPath && !isOpen && !pageScrolled}
  onclick={() => {
    toggleOpen();
    showPrompt = false;
  }}
  aria-label={isOpen ? "Close DGEN chat" : "Open DGEN chat"}
  aria-haspopup="dialog"
  aria-expanded={isOpen}
  aria-controls="dgen-chat-widget"
>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 64 64"
    width="48"
    height="48"
    aria-hidden="true"
    focusable="false"
  >
    <!-- White circular button -->
    <circle cx="32" cy="32" r="32" fill="#FFFFFF" />

    <!-- Blue chat bubble -->
    <rect x="16" y="16" width="32" height="32" rx="4" ry="4" fill="#1E6AE1" />
    <path d="M32 48 L44 56 L44 48 Z" fill="#1E6AE1" />
    <path
      d="M22 36 C28 44 36 44 42 36"
      fill="none"
      stroke="#FFFFFF"
      stroke-width="3"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</button>

<!-- Chat window -->
{#if isOpen}
  <div
    class="widget-container"
    class:keyboard-open={keyboardInset > 0}
    style:--widget-keyboard-inset={`${keyboardInset}px`}
    style:--widget-viewport-height={viewportHeight
      ? `${viewportHeight}px`
      : undefined}
    id="dgen-chat-widget"
    role="dialog"
    aria-modal="true"
    aria-label="DGEN support chat"
  >
    <!-- Header -->
    <div class="header">
      <div class="header-text">
        <div class="chatbot-title">DGEN Chatbot</div>
        <button
          type="button"
          class="disclaimer-link"
          onclick={() => {
            showDisclaimer = true;
          }}
        >
          Disclaimer: Read First Before Using This DGEN Chatbot
        </button>
      </div>
      <div>
        <button
          type="button"
          onclick={toggleOpen}
          class="close-button"
          aria-label="Close chat"
        >
          ✕
        </button>
      </div>
    </div>

    <!-- Messages -->
    <div class="messages-container">
      {#if messages.length === 0}
        <div class="empty-state" class:ready={isReady}>
          👋 Hi! I'm your AI assistant.<br />
          Ask me a question to get started.
        </div>
      {/if}

      {#each messages as m (m.id)}
        <div class="message-row" class:user={m.role === "user"}>
          <div class="bubble {m.role}">
            {#if m.role === "assistant" && m.html}
              {@html m.html}
            {:else}
              {m.content} <!-- user -->
            {/if}
          </div>
        </div>
      {/each}

      {#if isSending}
        <div class="message-row">
          <div class="bubble assistant">
            <span class="sending-label">{sendingLabel}</span>
          </div>
        </div>
      {/if}

      <div bind:this={bottomRef}></div>
    </div>

    <!-- Error -->
    {#if error}
      <div class="error">{error}</div>
    {/if}

    <!-- Input -->
    <div class="input-container">
      <textarea
        bind:this={textareaRef}
        bind:value={input}
        onkeydown={handleKeyDown}
        oninput={handleInput}
        placeholder={isReady ? "Type your message..." : "Initializing..."}
        rows="1"
        class="textarea"
        disabled={!isReady || !disclaimerAgreed}
      ></textarea>
      <button
        onclick={sendMessage}
        disabled={!isReady || isSending || !input.trim() || !disclaimerAgreed}
        class="send-button"
      >
        ➤
      </button>
    </div>
  </div>
{/if}

{#if showDisclaimer}
  <div
    class="disclaimer-overlay"
    role="dialog"
    aria-modal="true"
    tabindex="-1"
    onkeydown={trapDisclaimerFocus}
  >
    <!-- tabindex="-1" allows programmatic focus without adding the element to the tab order -->
    <div
      class="disclaimer-window"
      bind:this={disclaimerWindowRef}
      tabindex="-1"
    >
      <div class="disclaimer-header">
        <div>
          <p class="disclaimer-eyebrow">DGEN A.I. Chatbot Disclaimer</p>
          <h2>Read Before You Use The DGEN Chatbot</h2>
        </div>
      </div>
      <div class="disclaimer-body">
        <p class="important">
          <strong>IMPORTANT DISCLAIMER:</strong> This is not financial, investment,
          or legal advice.
        </p>
        <p>
          You are interacting with an artificial intelligence (the "Chatbot").
          The Chatbot is currently in BETA stage and may generate inaccurate,
          incomplete, outdated, or fabricated information (hallucinations). You
          must independently verify and fact-check every statement, figure, or
          claim made by the Chatbot before relying on it. DGEN cannot and does
          not take responsibility for any misinformation, errors, or omissions
          produced by the A.I.
        </p>
        <p>
          The information provided is for informational and entertainment
          purposes only. DGEN, its affiliates, officers, directors, employees,
          agents, and representatives make no representations or warranties
          regarding accuracy, completeness, or reliability.
        </p>
        <p>
          <strong>Not Financial Advice:</strong> Nothing here constitutes financial,
          investment, tax, accounting, legal, or professional advice. Do not use
          the Chatbot for financial decisions.
        </p>
        <p>
          <strong>No Liability:</strong> DGEN shall not be liable for any losses
          or damages arising from your use of or reliance on the Chatbot, including
          misinformation.
        </p>
        <p>
          <strong>Consult Professionals:</strong> Always consult qualified, licensed
          advisors in your jurisdiction for important matters.
        </p>
        <p class="acknowledge">
          By continuing, you acknowledge and agree to this disclaimer. If you do
          not agree, stop using the Chatbot immediately.
        </p>
      </div>
      <div class="disclaimer-actions">
        <button
          type="button"
          class="decline-button"
          onclick={declineDisclaimer}
        >
          Decline and close chat
        </button>
        <button
          type="button"
          class="back-button"
          bind:this={disclaimerCloseRef}
          onclick={closeDisclaimer}
        >
          Agree and continue
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  :root {
    /* Clears the wallet's fixed bottom price bar (about 57px tall) plus the
       phone's home indicator / Android nav inset. */
    --widget-safe-bottom: max(
      env(safe-area-inset-bottom, 0px),
      var(--safe-area-inset-bottom, 0px)
    );
    --widget-bottom-bar-clearance: 72px;
    --widget-floating-bottom: calc(
      var(--widget-bottom-bar-clearance) + var(--widget-safe-bottom)
    );
    --widget-floating-right: 27px;
    --widget-floating-size: 78px;

    --widget-container-width: 320px;
    --widget-container-height: 500px;
    --widget-container-mobile-gap: 24px;
    --widget-container-mobile-height: 65dvh;

    --widget-bg: #111827;
    --widget-bg-assistant: #1f2937;
    --widget-bg-input: #030712;
    --widget-bg-user: #2563eb;

    --widget-text-color: #f9fafb;
  }

  .floating-button {
    position: fixed;
    bottom: var(--widget-floating-bottom);
    right: var(--widget-floating-right);
    width: var(--widget-floating-size);
    height: var(--widget-floating-size);
    border-radius: 999px;
    border: none;
    background: transparent;
    padding: 0;
    box-shadow: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 999999;
    outline: none;
    -webkit-tap-highlight-color: transparent;
  }

  .prompt-bubble {
    position: fixed;
    bottom: calc(
      var(--widget-floating-bottom) + (var(--widget-floating-size) * 0.4)
    );
    right: calc(
      var(--widget-floating-right) + var(--widget-floating-size) + 6px
    );
    background: #ffffff;
    color: #111827;
    padding: 8px 12px;
    border-radius: 12px;
    font-size: 14px;
    font-family: inherit;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.2);
    white-space: nowrap;
    z-index: 999999;
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .prompt-bubble::after {
    content: "";
    position: absolute;
    right: -6px;
    top: 50%;
    width: 14px;
    height: 14px;
    background: #ffffff;
    transform: translateY(-50%) rotate(45deg);
    border-radius: 2px;
  }

  @media (max-width: 768px) {
    .prompt-bubble {
      display: none;
    }

    .floating-button {
      width: 48px;
      height: 48px;
      right: 12px;
      bottom: calc(56px + var(--widget-safe-bottom));
    }

    .chat-hide-on-phone-form {
      display: none;
    }

    /* Get-started sits in the page flow; hide the launcher so it cannot
       cover that card's Buy / Receive buttons on a short phone screen. */
    :global(body.dgen-get-started-open) .floating-button,
    :global(body.dgen-get-started-open) .prompt-bubble {
      display: none;
    }

    /* Swap screens: hide the launcher on phones so it never covers an
       option row, an input or the Continue button. */
    :global(body.dgen-swap-open) .floating-button,
    :global(body.dgen-swap-open) .prompt-bubble {
      display: none;
    }
  }

  /* Password reset pages: hide the launcher on desktop and phones alike. */
  .chat-hide-always {
    display: none;
  }

  /* Short phones: the bottom corner launcher overlaps the landing page
     Create Account or Sign In button, so park it on the right beside the
     hero logo instead. */
  @media (max-width: 768px) and (max-height: 760px) {
    .floating-button.chat-landing-short {
      top: 240px;
      bottom: auto;
      right: 8px;
    }
  }

  /* Narrow short phones: beside the hero logo there is not enough room on
     the right, so the launcher sat on the logo. Park it lower instead, on
     the right beside the hero title, clear of the logo and the buttons. */
  @media (max-width: 420px) and (max-height: 760px) {
    .floating-button.chat-landing-short {
      top: 410px;
    }
  }

  /* FAQ page: the launcher sits in the reserved Back bar at the bottom,
     level with the Back button, so it never covers a question. */
  :global(body.dgen-faq-open) .floating-button {
    bottom: calc(18px + var(--widget-safe-bottom));
  }

  /* Hide the launcher while the install card is on screen or waiting for
     clear space (any size). */
  :global(body.dgen-install-pending) .floating-button,
  :global(body.dgen-install-pending) .prompt-bubble {
    display: none;
  }

  .widget-container {
    position: fixed;
    bottom: calc(
      var(--widget-floating-bottom) + var(--widget-floating-size) + 10px
    );
    right: var(--widget-floating-right);
    width: var(--widget-container-width);
    height: var(--widget-container-height);
    max-height: calc(
      var(--widget-viewport-height, 100dvh) - var(--widget-floating-bottom) -
        var(--widget-floating-size) - 24px
    );
    background: var(--widget-bg);
    color: var(--widget-text-color);
    border-radius: 16px;
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.35);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    z-index: 999998;
    transition: all 0.25s ease;
    font-family:
      -apple-system, BlinkMacSystemFont, system-ui, "SF Pro Text", sans-serif;
  }

  .header {
    padding: 12px 16px;
    border-bottom: 1px solid rgba(249, 250, 251, 0.08);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .header-text {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }

  .close-button {
    border: none;
    background: transparent;
    color: #9ca3af;
    cursor: pointer;
    font-size: 16px;
  }

  .disclaimer-link {
    display: inline-block;
    margin-top: 4px;
    font-size: 13px;
    color: #facc15;
    text-decoration: underline;
    background: transparent;
    border: none;
    padding: 0;
    cursor: pointer;
    text-align: left;
  }

  .messages-container {
    flex: 1;
    padding: 12px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .chatbot-title {
    font-weight: 600;
  }

  .message-row {
    display: flex;
  }

  .message-row.user {
    justify-content: flex-end;
  }

  .sending-label {
    opacity: 0.7;
  }

  .bubble {
    border-radius: 14px;
    padding: 8px 12px;
    font-size: 14px;
    line-height: 1.4;
    max-width: 80%;
    word-break: break-word;
  }

  .bubble.user {
    background: var(--widget-bg-user);
    color: var(--widget-text-color);
    white-space: pre-wrap;
  }

  .bubble.assistant {
    background: var(--widget-bg-assistant);
    color: #e5e7eb;
  }

  .empty-state {
    font-size: 14px;
    text-align: center;
    margin-top: 24px;
    opacity: 0;
    transform: translateY(10px);
    transition:
      opacity 0.4s ease,
      transform 0.4s ease;
  }

  .error {
    padding: 4px 12px;
    color: #fecaca;
    background: rgba(220, 38, 38, 0.2);
    font-size: 12px;
  }

  .input-container {
    display: flex;
    align-items: flex-end;
    gap: 8px;
    padding: 8px 10px;
    border-top: 1px solid rgba(249, 250, 251, 0.08);
  }

  .textarea {
    flex: 1;
    border-radius: 12px;
    padding: 8px 12px;
    border: none;
    outline: none;
    /* 16px stops iOS Safari zooming in when the input is focused. */
    font-size: 16px;
    background: var(--widget-bg-input);
    color: var(--widget-text-color);
    resize: none;
    overflow: hidden;
    line-height: 1.4;
    font-family: inherit;
    max-height: 100px;
    overflow-y: auto;
  }

  .send-button {
    border-radius: 999px;
    border: none;
    padding: 8px 12px;
    font-size: 14px;
    background: var(--widget-bg-user);
    color: var(--widget-text-color);
    cursor: pointer;
  }

  .send-button:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  @media (max-width: 600px) {
    .widget-container {
      left: var(--widget-container-mobile-gap);
      right: var(--widget-container-mobile-gap);
      width: calc(100% - (var(--widget-container-mobile-gap) * 2));
      max-width: 100%;
      height: 65vh;
      height: var(--widget-container-mobile-height);
      bottom: calc(
        var(--widget-floating-bottom) + var(--widget-floating-size) + 8px
      );
    }

    /* Keyboard open: sit just above it and fit the visible area, so the
       input is never covered. */
    .widget-container.keyboard-open {
      bottom: calc(var(--widget-keyboard-inset) + 8px);
      height: auto;
      max-height: calc(var(--widget-viewport-height, 100dvh) - 16px);
      top: calc(var(--safe-area-inset-top, 0px) + 8px);
    }

    .floating-button {
      bottom: var(--widget-floating-bottom);
      right: 16px;
    }
  }

  .empty-state.ready {
    opacity: 0.8;
    transform: translateY(0);
  }

  .textarea:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .disclaimer-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000000;
    padding: 20px;
  }

  .disclaimer-window {
    background: linear-gradient(145deg, #1a1f2d, #0f131d);
    border: 1px solid rgba(140, 169, 255, 0.3);
    border-radius: 16px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    max-width: 620px;
    width: min(92vw, 640px);
    max-height: 80vh;
    padding: 20px;
    color: #f9fafb;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
  }

  .disclaimer-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
  }

  .disclaimer-eyebrow {
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-size: 11px;
    color: #8ca9ff;
    margin: 0 0 4px;
  }

  .disclaimer-window h2 {
    margin: 0;
    font-size: clamp(22px, 3vw, 28px);
    color: #e5e7eb;
  }

  .disclaimer-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding-right: 6px;
    line-height: 1.55;
    color: #d1d5db;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
  }

  .disclaimer-body p {
    margin: 10px 0;
  }

  .disclaimer-body .important {
    color: #fef3c7;
    background: rgba(255, 255, 255, 0.04);
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.06);
  }

  .disclaimer-body strong {
    color: #fef08a;
  }

  .disclaimer-body .acknowledge {
    font-weight: 600;
    color: #f9fafb;
  }

  .disclaimer-actions {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 12px;
  }

  .disclaimer-actions .back-button {
    margin-top: 0;
    padding: 10px 14px;
    border-radius: 10px;
    border: 1px solid rgba(140, 169, 255, 0.4);
    background: linear-gradient(135deg, #1e6ae1, #3b82f6);
    color: #f9fafb;
    font-weight: 600;
    cursor: pointer;
    transition:
      transform 0.1s ease,
      box-shadow 0.2s ease,
      opacity 0.2s ease;
  }

  .disclaimer-actions .back-button:hover {
    transform: translateY(-1px);
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.25);
  }

  .disclaimer-actions .back-button:active {
    transform: translateY(0);
    opacity: 0.9;
  }

  .decline-button {
    margin-right: auto;
    background: transparent;
    color: #d1d5db;
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 10px;
    padding: 9px 12px;
    cursor: pointer;
    transition:
      opacity 0.15s ease,
      border-color 0.15s ease;
  }

  .decline-button:hover {
    opacity: 0.85;
    border-color: rgba(255, 255, 255, 0.3);
  }

  @media (max-width: 480px) {
    .disclaimer-actions {
      flex-direction: column-reverse;
      align-items: stretch;
    }

    .disclaimer-actions .back-button,
    .decline-button {
      width: 100%;
      margin-right: 0;
    }
  }

  :global(body.hide-chat-widget) .floating-button,
  :global(body.hide-chat-widget) .prompt-bubble {
    display: none !important;
  }
</style>
