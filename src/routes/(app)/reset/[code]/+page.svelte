<script>
  import { t } from "$lib/translations";
  import PasswordInput from "$comp/PasswordInput.svelte";
  import PasswordStrength from "$comp/PasswordStrength.svelte";
  import Icon from "$comp/Icon.svelte";
  import Spinner from "$comp/Spinner.svelte";
  import { fly } from "svelte/transition";
  import { password } from "$lib/store";
  import {
    isPasswordLongEnough,
    PASSWORD_TOO_SHORT_MESSAGE,
  } from "$lib/passwordPolicy";

  let { form } = $props();
  let loading = $state(false);
  let clientError = $state("");
  let token = $state("");

  let checkPassword = (e) => {
    if (!isPasswordLongEnough($password)) {
      e.preventDefault();
      clientError = PASSWORD_TOO_SHORT_MESSAGE;
      return;
    }
    clientError = "";
    loading = true;
  };
</script>

<div class="pt-10">
  <div class="w-[243px] mx-auto mb-10">
    <a href="/">
      <Icon icon="logo" />
    </a>
  </div>

  <div class="flex justify-center items-center">
    <div
      class="shadow-xl rounded-3xl p-10 pb-12 space-y-5 w-full mx-5 md:mx-0 md:w-[400px]"
    >
      <h1 class="text-2xl font-bold text-center">{$t("login.reset")}</h1>

      {#if clientError || form?.error}
        <div class="text-red-600 text-center" in:fly>
          {clientError || form.error}
        </div>
      {/if}

      <form class="space-y-5" method="POST" onsubmit={checkPassword}>
        <div class="reset-password">
          <PasswordInput
            bind:value={$password}
            placeholder={$t("login.password")}
          />
          <PasswordStrength value={$password} />
        </div>

        <div>
          <label for="token" class="block text-sm text-secondary mb-2 px-1">
            Authenticator code (if 2FA is enabled)
          </label>
          <input
            id="token"
            name="token"
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="6"
            pattern="[0-9]*"
            bind:value={token}
            class="input w-full"
            placeholder="6-digit code"
          />
        </div>

        <div class="text-secondary">
          A new seed phrase will be generated for your account. You'll need to
          import your old 12-word recovery phrase if you want to restore your
          previous wallet.
        </div>

        <button
          type="submit"
          class="bg-black text-white w-full rounded-2xl p-4 font-semibold hover:opacity-80"
          disabled={loading}
        >
          {#if loading}
            <Spinner />
          {:else}
            {$t("login.submit")}
          {/if}
        </button>
      </form>
    </div>
  </div>
</div>

<style>
  /* Match the password field to the rounded translucent authenticator input. */
  .reset-password :global(label.input) {
    height: 54px;
    min-height: 54px;
    border-radius: 16px !important;
    background: rgba(255, 255, 255, 0.04) !important;
    border: 1px solid rgba(255, 255, 255, 0.12) !important;
    box-shadow: none !important;
  }
  .reset-password :global(label.input:focus-within) {
    outline: none;
    border-color: rgba(125, 227, 207, 0.55) !important;
    background: rgba(255, 255, 255, 0.06) !important;
  }
</style>
