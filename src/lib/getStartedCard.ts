// A small home-screen card for new wallets: add Bitcoin, or back up the
// 12 words. Dismissing it is remembered per account on this device.

const dismissedKey = (userId: string) => `dgen_get_started_dismissed_${userId}`;

const local = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

export const isGetStartedDismissed = (
  userId: string | null | undefined,
): boolean => {
  if (!userId) return false;
  return local()?.getItem(dismissedKey(userId)) === "1";
};

export const dismissGetStarted = (userId: string | null | undefined): void => {
  if (!userId) return;
  try {
    local()?.setItem(dismissedKey(userId), "1");
  } catch {}
};

export const shouldShowGetStarted = (input: {
  dismissed: boolean;
  balanceKnown: boolean;
  balanceSat: number;
  backupConfirmed: boolean;
  backupBannerVisible?: boolean;
}): boolean => {
  if (input.dismissed) return false;
  const needsAdd = input.balanceKnown && input.balanceSat <= 0;
  // The in-flow backup card takes priority. The floating card can still
  // offer Receive and Buy when the balance is zero.
  if (input.backupBannerVisible) return needsAdd;
  if (!input.backupConfirmed) return true;
  return needsAdd;
};

export const getStartedOffersBackup = (input: {
  backupConfirmed: boolean;
  backupBannerVisible?: boolean;
}): boolean => !input.backupConfirmed && !input.backupBannerVisible;
