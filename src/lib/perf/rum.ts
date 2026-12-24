/**
 * Privacy-safe Real User Monitoring (RUM) reporter.
 *
 * Strictly normalizes routes to static patterns and reports only coarse
 * performance timings (route, metric, durationMs, device). Never collects
 * usernames, wallet addresses, balances, or cookies.
 */

export type ClientRoute =
  | "/"
  | "/login"
  | "/send"
  | "/swap"
  | "/receive"
  | "/settings"
  | "/history"
  | "/other";

export type RumMetric =
  | "LCP"
  | "INP"
  | "long_task"
  | "api_slow"
  | "swap_quote_slow"
  | "home_balance_ready"
  | "unlock_ms";

export type RumDevice = "desktop" | "mobile";

export interface RumPayload {
  route: ClientRoute;
  metric: RumMetric;
  durationMs: number;
  device: RumDevice;
}

const MAX_EVENTS_PER_PAGE = 25;
let sentCount = 0;
let observerStarted = false;

export function normalizeRoute(pathname: string): ClientRoute {
  const clean =
    (pathname || "/").split("?")[0].split("#")[0].replace(/\/+$/, "") || "/";
  if (clean === "/") return "/";
  if (clean === "/login" || clean.startsWith("/login/")) return "/login";
  if (clean === "/send" || clean.startsWith("/send/")) return "/send";
  if (clean === "/swap" || clean.startsWith("/swap/")) return "/swap";
  if (
    clean === "/receive" ||
    clean.startsWith("/receive/") ||
    /^\/[^/]+\/receive(\/|$)/.test(clean)
  ) {
    return "/receive";
  }
  if (clean === "/settings" || clean.startsWith("/settings/"))
    return "/settings";
  if (
    clean === "/payments" ||
    clean.startsWith("/payments/") ||
    clean === "/history" ||
    clean.startsWith("/history/")
  ) {
    return "/history";
  }
  // Single-segment profile/home route (/<username>) maps to "/".
  if (
    /^\/[^/]+$/.test(clean) &&
    ![
      "/register",
      "/reset",
      "/terms",
      "/privacy",
      "/logout",
      "/scan",
      "/wallet",
    ].includes(clean)
  ) {
    return "/";
  }
  return "/other";
}

export function getDeviceBucket(): RumDevice {
  if (typeof window === "undefined") return "desktop";
  return window.innerWidth <= 768 ? "mobile" : "desktop";
}

export function buildRumPayload(
  metric: RumMetric,
  durationMs: number,
  pathname?: string,
  device?: RumDevice,
): RumPayload | null {
  if (!Number.isFinite(durationMs) || durationMs < 0 || durationMs > 600_000) {
    return null;
  }
  const route = normalizeRoute(
    pathname ??
      (typeof window !== "undefined" ? window.location.pathname : "/"),
  );
  return {
    route,
    metric,
    durationMs: Math.round(durationMs),
    device: device ?? getDeviceBucket(),
  };
}

export function reportRumMetric(
  metric: RumMetric,
  durationMs: number,
  pathname?: string,
): void {
  if (typeof window === "undefined") return;
  if (sentCount >= MAX_EVENTS_PER_PAGE) return;
  const payload = buildRumPayload(metric, durationMs, pathname);
  if (!payload) return;
  sentCount++;

  const body = JSON.stringify(payload);
  try {
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.sendBeacon === "function"
    ) {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon("/api/rum", blob)) return;
    }
    void fetch("/api/rum", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
      credentials: "omit",
    }).catch(() => {});
  } catch {
    // Never affect user experience on telemetry failure.
  }
}

export function initRumObserver(): void {
  if (
    observerStarted ||
    typeof window === "undefined" ||
    typeof PerformanceObserver === "undefined"
  ) {
    return;
  }
  observerStarted = true;

  let latestLcp = 0;
  let lcpReported = false;
  let worstInp = 0;
  let inpReported = false;
  let longTasksReported = 0;

  try {
    const lcpObs = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last && last.startTime > 0) latestLcp = last.startTime;
    });
    lcpObs.observe({ type: "largest-contentful-paint", buffered: true });
  } catch {}

  try {
    const ltObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration > 200 && longTasksReported < 5) {
          longTasksReported++;
          reportRumMetric("long_task", entry.duration);
        }
      }
    });
    ltObs.observe({ type: "longtask", buffered: true });
  } catch {}

  try {
    const inpObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration > worstInp) worstInp = entry.duration;
      }
    });
    inpObs.observe({
      type: "event",
      buffered: true,
      durationThreshold: 200,
    } as PerformanceObserverInit);
  } catch {}

  const flushPageVitals = () => {
    if (!lcpReported && latestLcp > 0) {
      lcpReported = true;
      reportRumMetric("LCP", latestLcp);
    }
    if (!inpReported && worstInp > 0) {
      inpReported = true;
      reportRumMetric("INP", worstInp);
    }
  };

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPageVitals();
  });
  window.addEventListener("pagehide", flushPageVitals);
}
