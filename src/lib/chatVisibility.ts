/**
 * Routes where the floating chat launcher stays hidden on small screens so it
 * never covers form inputs, keypads, QR codes, or 2FA code boxes.
 */
export function isChatHiddenPath(pathname: string): boolean {
  if (!pathname) return false;
  return (
    /^\/(login|register|forgot|reset|docs)(\/|$)/.test(pathname) ||
    pathname.startsWith("/settings") ||
    /^\/(send|payments|payment)(\/|$)/.test(pathname) ||
    /^\/[^/]+\/receive(\/|$)/.test(pathname)
  );
}
