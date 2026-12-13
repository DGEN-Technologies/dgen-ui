import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS, withSecurityHeaders } from "./hooks.server";

describe("security headers", () => {
  it("adds every header to server-rendered answers", () => {
    const res = withSecurityHeaders(new Response("ok"));
    for (const [k, v] of Object.entries(SECURITY_HEADERS))
      expect(res.headers.get(k)).toBe(v);
  });
  it("keeps a header a route set on purpose", () => {
    const res = withSecurityHeaders(
      new Response("ok", { headers: { "Referrer-Policy": "same-origin" } }),
    );
    expect(res.headers.get("Referrer-Policy")).toBe("same-origin");
  });
});
