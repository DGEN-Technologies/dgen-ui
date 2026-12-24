/**
 * Routes where the floating chat launcher stays hidden on small screens so it
 * never covers form inputs, keypads, QR codes, or 2FA code boxes.
 */
export function isChatHiddenPath(pathname: string): boolean {
  if (!pathname) return false;
  return (
    isChatHiddenOnAllViewports(pathname) ||
    /^\/(forgot|docs)(\/|$)/.test(pathname) ||
    /^\/(payments|payment)(\/|$)/.test(pathname) ||
    /^\/[^/]+\/receive(\/|$)/.test(pathname)
  );
}

/**
 * Routes where the chat widget is completely unmounted at every viewport,
 * including desktop (H-2): auth, settings, send, swap, reset, and forgot
 * screens.
 */
export function isChatHiddenOnAllViewports(pathname: string): boolean {
  if (!pathname) return false;
  return /^\/(settings|send|swap|login|register|reset|forgot)(\/|$)/.test(
    pathname,
  );
}
