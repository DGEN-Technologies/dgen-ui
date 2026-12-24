<script>
  // Keeps short-password error toasts clear of the terms checkbox on narrow
  // phones by moving the toast container to the top while /register is open.
  import { onMount } from "svelte";
  import { REGISTER_TOAST_TOP_CLASS } from "$lib/registerToastPosition";

  let { children } = $props();

  onMount(() => {
    document.documentElement.classList.add(REGISTER_TOAST_TOP_CLASS);
    return () => {
      document.documentElement.classList.remove(REGISTER_TOAST_TOP_CLASS);
    };
  });
</script>

{@render children()}

<style>
  @media (max-width: 480px) {
    :global(html.dgen-register-toast-top) {
      --toastContainerTop: 5.5rem;
      --toastContainerBottom: auto;
    }
  }
</style>
