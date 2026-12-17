import { TERMS_VERSION } from "$lib/termsVersion";

/**
 * Decides whether a signed-in user must accept the current Terms.
 *
 * The server returns "termsVersion" from /me only if it supports terms
 * tracking. An updated server returns an empty string for accounts that have
 * not accepted any version yet.
 *
 * field missing entirely: the server is older and cannot save acceptance,
 *   so do not prompt (otherwise the prompt could never be cleared).
 * empty or older version: prompt.
 * current or newer version: do not prompt.
 */
export function needsTermsAcceptance(
  user: Record<string, unknown> | null | undefined,
  currentVersion: string = TERMS_VERSION,
): boolean {
  if (!user || typeof user !== "object") return false;
  if (!Object.prototype.hasOwnProperty.call(user, "termsVersion")) return false;
  const saved = user.termsVersion;
  if (typeof saved !== "string" || saved.trim() === "") return true;
  return saved.trim() < currentVersion;
}
