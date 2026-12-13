/**
 * Anti-phishing protection.
 *
 * 1. Official address check: the wallet only treats its own hosts as real and
 *    shows a red warning anywhere else (copied or framed pages).
 * 2. Anti-phishing code: a short phrase the user picks. It is kept in this
 *    browser's storage for the official address only, so a look-alike site on
 *    any other address cannot show it. If the phrase is missing on the sign-in
 *    or PIN screen, the user should stop.
 */

export const OFFICIAL_URL = "wallet.dgentech.io";

const OFFICIAL_HOSTS = new Set([
  "wallet.dgentech.io",
  "dgentech-staging.netlify.app",
  "dgentech-dev.netlify.app",
  "localhost",
  "127.0.0.1",
]);

export function isOfficialHost(hostname: string): boolean {
  const h = (hostname || "").toLowerCase();
  if (OFFICIAL_HOSTS.has(h)) return true;
  // Test previews of the dev site.
  return /^deploy-preview-\d{1,6}--dgentech-dev\.netlify\.app$/.test(h);
}

const KEY = "dgen.antiPhishingCode";
export const CODE_MAX = 32;

/** Letters, numbers, spaces and simple punctuation, 3 to 32 characters. */
export function cleanCode(input: string): string | null {
  const v = (input || "").replace(/\s+/g, " ").trim();
  if (v.length < 3 || v.length > CODE_MAX) return null;
  if (!/^[\p{L}\p{N} .,!?'@#&*+_-]+$/u.test(v)) return null;
  return v;
}

export function getCode(): string {
  try {
    return localStorage.getItem(KEY) || "";
  } catch {
    return "";
  }
}

export function setCode(input: string | null): boolean {
  try {
    if (input === null) {
      localStorage.removeItem(KEY);
      return true;
    }
    const v = cleanCode(input);
    if (!v) return false;
    localStorage.setItem(KEY, v);
    return true;
  } catch {
    return false;
  }
}
