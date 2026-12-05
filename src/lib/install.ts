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
  // Phones and tablets only. The install card stays hidden on desktop.
  isMobile: boolean;
  // iOS version number (Safari 26 is iOS 26). 0 when not iOS or unknown.
  iosMajor: number;
};

// "Add to home screen" is for phones and tablets, not desktop browsers,
// even when Chrome offers a native install prompt.
export const MOBILE_INSTALL_VIEWPORT_MAX = 1024;

export const isMobileInstallTarget = (input: {
  isIOS: boolean;
  isAndroid: boolean;
  userAgent?: string;
  pointerCoarse: boolean;
  viewportWidth: number;
}): boolean => {
  if (input.isIOS || input.isAndroid) return true;
  const ua = input.userAgent || "";
  if (
    /iPad|iPhone|iPod|Android|webOS|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i.test(
      ua,
    )
  ) {
    return true;
  }
  return (
    input.pointerCoarse && input.viewportWidth <= MOBILE_INSTALL_VIEWPORT_MAX
  );
};

export const detectInstallEnv = (): InstallEnv => {
  if (!browser) {
    return {
      isIOS: false,
      isAndroid: false,
      isSafari: false,
      isStandalone: false,
      isIPad: false,
      isMobile: false,
      iosMajor: 0,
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
  // Safari's version matches the iOS version (Safari 26 is iOS 26), and its
  // "OS 18_6" token stays frozen on newer iOS, so read Version/ first.
  const match = isIOS
    ? ua.match(/Version\/(\d+)/) || ua.match(/OS (\d+)[_.]/)
    : null;
  const iosMajor = match ? Number.parseInt(match[1], 10) : 0;
  const pointerCoarse =
    window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const viewportWidth = window.innerWidth || 0;
  const isMobile = isMobileInstallTarget({
    isIOS,
    isAndroid,
    userAgent: ua,
    pointerCoarse,
    viewportWidth,
  });
  return {
    isIOS,
    isAndroid,
    isSafari,
    isStandalone,
    isIPad,
    isMobile,
    iosMajor,
  };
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
