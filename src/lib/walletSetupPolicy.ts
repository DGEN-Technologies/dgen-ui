// Decides what to do when the stored wallet is not ready. Kept free of app
// imports so the rules are easy to test.

export type LocalWalletStatus =
  | "ready"
  | "none"
  | "missing"
  | "unreadable"
  | "unavailable";

export type SetupDecision =
  | "open"
  | "auto-create"
  | "restore"
  | "unreadable"
  | "unavailable";

export type WatchOnlyAction = "post" | "skip-clear" | "skip-keep";

// Auto-create only for a brand new registration, and only when the server
// has not already linked a watch-only wallet to the account. An existing
// account on a new device always gets a restore-first screen.
export const decideWalletSetup = (input: {
  localStatus: LocalWalletStatus;
  serverInitialized: boolean | null;
  justRegistered: boolean;
}): SetupDecision => {
  const { localStatus, serverInitialized, justRegistered } = input;
  if (localStatus === "ready") return "open";
  if (localStatus === "unreadable") return "unreadable";
  if (localStatus === "unavailable") return "unavailable";
  if (localStatus === "missing" || serverInitialized === true) {
    return "restore";
  }
  if (justRegistered && localStatus === "none") return "auto-create";
  return "restore";
};

// After a wallet is saved locally, the app may register public info with
// the server. A newly created wallet must not replace an account that is
// already linked. A restore may update that link.
export const watchOnlyRegistration = (input: {
  pendingKind: string | null;
  serverInitialized: boolean | null;
}): WatchOnlyAction => {
  if (input.pendingKind === "restored") return "post";
  if (input.pendingKind === "created") {
    if (input.serverInitialized === false) return "post";
    if (input.serverInitialized === true) return "skip-clear";
    return "skip-keep";
  }
  return "skip-clear";
};
