import { browser } from "$app/environment";
import { writable } from "svelte/store";
import { installPrompt } from "$lib/store";

// What the install sheet should explain. null means the sheet is closed.
export type InstallSheetKind = "ios-safari" | "ios-other" | "android" | null;

export const installSheet = writable<InstallSheetKind>(null);

export type InstallEnv = {
  isIOS: boolean;
  isAndroid: boolean;
  isSafari: boolean;
  isStandalone: boolean;
  isIPad: boolean;
};

export const detectInstallEnv = (): InstallEnv => {
  if (!browser) {
    return {
      isIOS: false,
      isAndroid: false,
      isSafari: false,
      isStandalone: false,
      isIPad: false,
    };
  }
  const ua = navigator.userAgent || "";
  // iPadOS 13+ reports itself as a Mac, so look for a touch screen too.
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isIPad =
    /iPad/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  // Chrome, Firefox, Edge, Opera and others on iOS carry their own tokens.
  const isSafari =
    isIOS && !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA\//i.test(ua);
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as any).standalone === true;
  return { isIOS, isAndroid, isSafari, isStandalone, isIPad };
};

export const sheetKindFor = (env: InstallEnv): InstallSheetKind => {
  if (env.isIOS) return env.isSafari ? "ios-safari" : "ios-other";
  if (env.isAndroid) return "android";
  return null;
};

// Chrome, Edge and Samsung Internet fire this once, often before the page has
// finished loading. Catch it at app start (see hooks.client.ts) and keep it,
// so the Install button can show the native one-tap prompt later.
export const captureInstallPrompt = () => {
  if (!browser) return;
  const w = window as any;
  if (w.__dgenInstallCapture) return;
  w.__dgenInstallCapture = true;
  // The offer may already have fired before the app started.
  if (w.__dgenInstallEvent) installPrompt.set(w.__dgenInstallEvent);
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt.set(event);
  });
  window.addEventListener("appinstalled", () => {
    w.__dgenInstallEvent = null;
    installPrompt.set(null);
  });
};
