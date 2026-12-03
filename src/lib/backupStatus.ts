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
  } catch {}
}

/** A new or replaced wallet has not been backed up yet. */
export function clearBackupConfirmed(userId: string | null | undefined): void {
  if (!userId) return;
  try {
    local()?.removeItem(confirmedKey(userId));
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
