/**
 * Whether the user has backed up their 12-word recovery phrase.
 *
 * A new wallet opens and works straight away. Backing up the phrase (show
 * the 12 words, tick, type back 3 of them) can be done any time from the
 * home banner or Settings > Security, and is suggested right before money
 * first comes in (the Receive screen). This module only stores flags on this
 * device; it never stores or reads the phrase itself.
 */

const confirmedKey = (userId: string) => `dgen_backup_confirmed_${userId}`;
const laterKey = (userId: string) => `dgen_backup_later_${userId}`;
const homeLaterKey = (userId: string) => `dgen_backup_home_later_${userId}`;
const homeShowCountKey = (userId: string) => `dgen_backup_home_shows_${userId}`;
const homeShownSessionKey = (userId: string) =>
  `dgen_backup_home_shown_${userId}`;

export const MAX_HOME_BACKUP_SHOWS = 5;

const local = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

const session = (): Storage | null => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
};

/** True once the user has passed the backup check for this account here. */
export function isBackupConfirmed(userId: string | null | undefined): boolean {
  if (!userId) return false;
  return local()?.getItem(confirmedKey(userId)) === "1";
}

/** Record that the backup check was passed. Clears any "do it later". */
export function setBackupConfirmed(userId: string | null | undefined): void {
  if (!userId) return;
  try {
    local()?.setItem(confirmedKey(userId), "1");
    session()?.removeItem(laterKey(userId));
    session()?.removeItem(homeLaterKey(userId));
    session()?.removeItem(homeShownSessionKey(userId));
  } catch {}
}

/** A new or replaced wallet has not been backed up yet. */
export function clearBackupConfirmed(userId: string | null | undefined): void {
  if (!userId) return;
  try {
    local()?.removeItem(confirmedKey(userId));
    local()?.removeItem(homeShowCountKey(userId));
    session()?.removeItem(homeLaterKey(userId));
    session()?.removeItem(homeShownSessionKey(userId));
  } catch {}
}

/** "Do it later" on the Receive prompt: do not ask again this session. */
export function deferBackupPrompt(userId: string | null | undefined): void {
  if (!userId) return;
  try {
    session()?.setItem(laterKey(userId), "1");
  } catch {}
}

/** Whether the Receive screen should ask the user to back up first. */
export function shouldPromptBackup(userId: string | null | undefined): boolean {
  if (!userId || isBackupConfirmed(userId)) return false;
  return session()?.getItem(laterKey(userId)) !== "1";
}

const readCount = (userId: string): number => {
  const n = Number.parseInt(
    local()?.getItem(homeShowCountKey(userId)) || "0",
    10,
  );
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Whether the home backup card should be shown this visit. */
export function shouldShowHomeBackupBanner(
  userId: string | null | undefined,
): boolean {
  if (!userId || isBackupConfirmed(userId)) return false;
  if (readCount(userId) >= MAX_HOME_BACKUP_SHOWS) return false;
  return session()?.getItem(homeLaterKey(userId)) !== "1";
}

/** Count this visit once. Later visits in the same session do not add to the cap. */
export function recordHomeBackupBannerShown(
  userId: string | null | undefined,
): void {
  if (!userId || isBackupConfirmed(userId)) return;
  if (session()?.getItem(homeShownSessionKey(userId)) === "1") return;
  const next = Math.min(readCount(userId) + 1, MAX_HOME_BACKUP_SHOWS);
  try {
    local()?.setItem(homeShowCountKey(userId), String(next));
    session()?.setItem(homeShownSessionKey(userId), "1");
  } catch {}
}

/** Hide the home backup card for the rest of this visit only. */
export function deferHomeBackupBanner(userId: string | null | undefined): void {
  if (!userId) return;
  try {
    session()?.setItem(homeLaterKey(userId), "1");
  } catch {}
}

export function getHomeBackupBannerShows(
  userId: string | null | undefined,
): number {
  if (!userId) return 0;
  return readCount(userId);
}
