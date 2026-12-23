<script lang="ts">
  import {
    getPasswordStrength,
    MIN_PASSWORD_LENGTH,
    PASSWORD_STRENGTH_LABELS,
    PASSWORD_STRENGTH_SUGGESTION,
  } from "$lib/passwordPolicy";

  let { value = "" }: { value?: string | null } = $props();

  let strength = $derived(getPasswordStrength(value ?? ""));
  let filled = $derived(
    strength === "strong"
      ? 3
      : strength === "medium"
        ? 2
        : strength === "weak"
          ? 1
          : 0,
  );
</script>

<div
  class="password-strength mt-2 px-1 w-full max-w-full min-w-0"
  aria-live="polite"
>
  <p class="text-xs text-secondary break-words">
    Use at least {MIN_PASSWORD_LENGTH} characters.
  </p>
  {#if strength}
    <div class="flex items-center gap-2 mt-1.5 min-w-0">
      <div class="flex flex-1 gap-1 min-w-0" aria-hidden="true">
        {#each [1, 2, 3] as segment}
          <span
            class="strength-segment h-1.5 flex-1 min-w-0 rounded-full"
            class:weak={segment <= filled && strength === "weak"}
            class:medium={segment <= filled && strength === "medium"}
            class:strong={segment <= filled && strength === "strong"}
          ></span>
        {/each}
      </div>
      <span
        class="strength-label text-xs font-semibold shrink-0"
        class:weak={strength === "weak"}
        class:medium={strength === "medium"}
        class:strong={strength === "strong"}
        data-testid="password-strength"
      >
        {PASSWORD_STRENGTH_LABELS[strength]}
      </span>
    </div>
    {#if strength !== "strong"}
      <p class="text-xs text-secondary mt-1 break-words">
        {PASSWORD_STRENGTH_SUGGESTION}
      </p>
    {/if}
  {/if}
</div>

<style>
  .strength-segment {
    background: rgba(255, 255, 255, 0.12);
    transition: background-color 0.2s ease;
  }
  .strength-segment.weak,
  .strength-label.weak {
    color: #f87171;
  }
  .strength-segment.weak {
    background: #f87171;
  }
  .strength-segment.medium {
    background: #fbbf24;
  }
  .strength-label.medium {
    color: #fbbf24;
  }
  .strength-segment.strong {
    background: #74ebd5;
  }
  .strength-label.strong {
    color: #74ebd5;
  }
</style>
