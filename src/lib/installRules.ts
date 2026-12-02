// When to show the "install the app" card. Pure rules plus tiny storage
// helpers, kept free of app imports so they are easy to test.

export const MAX_DISMISSALS = 5;
// After a dismissal, stay quiet for this long.
export const COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;

const KEYS = {
  installed: "dgen-install-installed",
  never: "dgen-install-never",
  dismissals: "dgen-install-dismissals",
  hiddenUntil: "dgen-install-hidden-until",
} as const;

export type InstallState = {
  installed: boolean;
  never: boolean;
  dismissals: number;
  hiddenUntil: number;
};

// "public" is the landing, register and sign-in pages (kept gentle: only
// people who have never dismissed the card). "home" is the signed-in home.
export type InstallArea = "public" | "home";

export const canShowInstall = (
  state: InstallState,
  now: number,
  area: InstallArea,
): boolean => {
  if (state.installed || state.never) return false;
  if (state.dismissals >= MAX_DISMISSALS) return false;
  if (now < state.hiddenUntil) return false;
  if (area === "public" && state.dismissals > 0) return false;
  return true;
};

export const afterDismissal = (
  state: InstallState,
  now: number,
): InstallState => {
  const dismissals = state.dismissals + 1;
  return {
    ...state,
    dismissals,
    hiddenUntil: now + COOLDOWN_MS,
    never: state.never || dismissals >= MAX_DISMISSALS,
  };
};

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {}
};

const toInt = (value: string | null) => {
  const n = Number.parseInt(value || "0", 10);
  return Number.isNaN(n) ? 0 : n;
};

export const readInstallState = (): InstallState => ({
  installed: read(KEYS.installed) === "true",
  never: read(KEYS.never) === "true",
  dismissals: toInt(read(KEYS.dismissals)),
  hiddenUntil: toInt(read(KEYS.hiddenUntil)),
});

const saveInstallState = (state: InstallState) => {
  write(KEYS.dismissals, String(state.dismissals));
  write(KEYS.hiddenUntil, String(state.hiddenUntil));
  if (state.never) write(KEYS.never, "true");
};

export const recordDismissal = (now = Date.now()): InstallState => {
  const next = afterDismissal(readInstallState(), now);
  saveInstallState(next);
  return next;
};

export const markInstalled = () => write(KEYS.installed, "true");
export const neverShowAgain = () => write(KEYS.never, "true");
