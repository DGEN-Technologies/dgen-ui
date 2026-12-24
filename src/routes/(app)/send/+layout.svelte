<script>
  import { onDestroy } from "svelte";
  import { goto } from "$app/navigation";
  import Pin from "$comp/Pin.svelte";
  import { pin } from "$lib/store";

  let { data, children } = $props();

  let { user } = data;
  let cancel = () => goto(`/${user.username}`);

  // Never keep the PIN cached in memory after leaving the send flow.
  onDestroy(() => {
    pin.set(undefined);
  });
</script>

{#if user?.haspin && (!$pin || $pin?.length !== 6)}
  <Pin bind:value={$pin} {cancel} />
{:else}
  {@render children?.()}
{/if}
