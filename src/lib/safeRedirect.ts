/**
 * Same site redirect targets for wallet links (security review M6).
 *
 * Browsers treat a backslash like a slash, so "/\\evil.example" and
 * "//evil.example" both leave the site. Only a path that starts with exactly
 * one slash, and has no backslash or leading "/\\", stays on this wallet.
 */
export const safeSameSitePath = (path: string): string => {
  if (typeof path !== "string" || !path.startsWith("/")) return "/";
  if (path.startsWith("//") || path.startsWith("/\\")) return "/";
  if (path.includes("\\")) return "/";
  // Tabs and newlines are dropped by browsers, which can join slashes.
  if (/[\t\n\r]/.test(path)) return "/";
  return path;
};

/** Path for a bare "host/..." link, for example dev.dgentech.io//evil.example. */
export const bareHostPath = (rest: string): string =>
  safeSameSitePath("/" + rest);
