import { describe, expect, it } from "vitest";
import { buildRumPayload, normalizeRoute } from "./rum";

describe("RUM route normalization", () => {
  it("normalizes usernames, query strings, and nested paths to static allowlisted patterns", () => {
    expect(normalizeRoute("/")).toBe("/");
    expect(normalizeRoute("/alice")).toBe("/");
    expect(normalizeRoute("/alice?tab=home")).toBe("/");
    expect(normalizeRoute("/alice/receive")).toBe("/receive");
    expect(normalizeRoute("/receive")).toBe("/receive");
    expect(normalizeRoute("/login?lang=en")).toBe("/login");
    expect(normalizeRoute("/send/liquid/lq1qq...secret")).toBe("/send");
    expect(normalizeRoute("/swap")).toBe("/swap");
    expect(normalizeRoute("/settings/security?backup=1")).toBe("/settings");
    expect(normalizeRoute("/payments")).toBe("/history");
    expect(normalizeRoute("/terms")).toBe("/other");
    expect(normalizeRoute("/register")).toBe("/other");
  });
});

describe("RUM payload sanitization", () => {
  it("emits strictly 4 sanitized fields with rounded durationMs", () => {
    const payload = buildRumPayload(
      "swap_quote_slow",
      2812.7,
      "/swap?from=btc",
      "mobile",
    );
    expect(payload).toEqual({
      route: "/swap",
      metric: "swap_quote_slow",
      durationMs: 2813,
      device: "mobile",
    });
    expect(Object.keys(payload!)).toEqual([
      "route",
      "metric",
      "durationMs",
      "device",
    ]);
  });

  it("rejects negative, non-finite, or out-of-range durations", () => {
    expect(buildRumPayload("LCP", -5, "/login", "desktop")).toBeNull();
    expect(buildRumPayload("LCP", Number.NaN, "/login", "desktop")).toBeNull();
    expect(buildRumPayload("LCP", 900_000, "/login", "desktop")).toBeNull();
  });
});
