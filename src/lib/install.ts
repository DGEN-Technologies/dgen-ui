import { browser } from "$app/environment";
import { writable } from "svelte/store";

// What the install sheet should explain. null means the sheet is closed.
export type InstallSheetKind = "ios-safari" | "ios-other" | "android" | null;

export const installSheet = writable<InstallSheetKind>(null);

const INSTALLED_KEY = "dgen-install-installed";
const HIDDEN_UNTIL_KEY = "dgen-install-hidden-until";
// How long the install banner stays away after "Not now".
export const INSTALL_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

export type InstallEnv = {
  isIOS: boolean;
  isAndroid: boolean;
  isSafari: boolean;
  isStandalone: boolean;
};

export const detectInstallEnv = (): InstallEnv => {
  if (!browser) {
    return {
      isIOS: false,
      isAndroid: false,
      isSafari: false,
      isStandalone: false,
    };
  }
  const ua = navigator.userAgent || "";
  // iPadOS 13+ reports itself as a Mac, so look for a touch screen too.
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  // Chrome, Firefox, Edge, Opera and others on iOS carry their own tokens.
  const isSafari =
    isIOS && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA\//i.test(ua);
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as any).standalone === true;
  return { isIOS, isAndroid, isSafari, isStandalone };
};

export const sheetKindFor = (env: InstallEnv): InstallSheetKind => {
  if (env.isIOS) return env.isSafari ? "ios-safari" : "ios-other";
  if (env.isAndroid) return "android";
  return null;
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

export const isInstallSnoozed = (): boolean => {
  if (!browser) return true;
  if (read(INSTALLED_KEY) === "true") return true;
  const until = Number.parseInt(read(HIDDEN_UNTIL_KEY) || "0", 10);
  return !Number.isNaN(until) && Date.now() < until;
};

export const snoozeInstall = () => {
  write(HIDDEN_UNTIL_KEY, String(Date.now() + INSTALL_SNOOZE_MS));
};

export const markInstalled = () => {
  write(INSTALLED_KEY, "true");
};
