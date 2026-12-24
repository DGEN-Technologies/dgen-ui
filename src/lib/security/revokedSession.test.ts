import { describe, expect, it } from "vitest";
import {
  checkSession,
  cleanLoginRedirect,
  cleanRedirectPayload,
  shouldCheckSession,
} from "./revokedSession";

describe("revoked session check", () => {
  it("checks page loads that carry a login cookie", () => {
    expect(shouldCheckSession("GET", "/", true)).toBe(true);
    expect(shouldCheckSession("GET", "/alice", true)).toBe(true);
    expect(shouldCheckSession("GET", "/settings/security", true)).toBe(true);
    expect(shouldCheckSession("GET", "/login", true)).toBe(true);
  });

  it("skips visitors without a cookie, API calls, logout, and files", () => {
    expect(shouldCheckSession("GET", "/", false)).toBe(false);
    expect(shouldCheckSession("POST", "/login", true)).toBe(false);
    expect(shouldCheckSession("GET", "/api/backend/me", true)).toBe(false);
    expect(shouldCheckSession("GET", "/logout", true)).toBe(false);
    expect(shouldCheckSession("GET", "/_app/env.js", true)).toBe(false);
    expect(shouldCheckSession("GET", "/favicon.ico", true)).toBe(false);
  });

  const reply = (status: number) =>
    (async () => new Response("", { status })) as unknown as typeof fetch;

  it("treats 401 and 403 from the backend as a revoked session", async () => {
    expect(await checkSession(reply(401), "https://x", "t")).toBe("revoked");
    expect(await checkSession(reply(403), "https://x", "t")).toBe("revoked");
  });

  it("treats a good answer as valid", async () => {
    expect(await checkSession(reply(200), "https://x", "t")).toBe("valid");
  });

  it("does not sign people out when the backend is failing", async () => {
    expect(await checkSession(reply(429), "https://x", "t")).toBe("unknown");
    expect(await checkSession(reply(500), "https://x", "t")).toBe("unknown");
    const down = (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await checkSession(down, "https://x", "t")).toBe("unknown");
  });

  it("sends the login cookie to the backend", async () => {
    let seen: RequestInit | undefined;
    const spy = (async (_url: string, init: RequestInit) => {
      seen = init;
      return new Response("", { status: 200 });
    }) as unknown as typeof fetch;
    await checkSession(spy, "https://x", "abc");
    expect((seen?.headers as Record<string, string>).authorization).toBe(
      "Bearer abc",
    );
  });
});

describe("logout redirect address", () => {
  it("drops an empty language value", () => {
    expect(cleanLoginRedirect("/login?lang=undefined")).toBe("/login");
    expect(cleanLoginRedirect("/login?lang=null")).toBe("/login");
    expect(cleanLoginRedirect("/login?lang=")).toBe("/login");
  });

  it("keeps other query values", () => {
    expect(cleanLoginRedirect("/login?lang=undefined&redirect=%2Fswap")).toBe(
      "/login?redirect=%2Fswap",
    );
  });

  it("leaves a real language and other addresses alone", () => {
    expect(cleanLoginRedirect("/login?lang=en")).toBe(null);
    expect(cleanLoginRedirect("/login")).toBe(null);
    expect(cleanLoginRedirect("/register?lang=undefined")).toBe(null);
    expect(cleanLoginRedirect(null)).toBe(null);
  });
});

describe("logout redirect inside client-side navigation data", () => {
  it("drops an empty language value from the JSON redirect", () => {
    expect(
      cleanRedirectPayload(
        '{"type":"redirect","location":"/login?lang=undefined"}',
      ),
    ).toBe('{"type":"redirect","location":"/login"}');
  });

  it("leaves other JSON answers alone", () => {
    expect(
      cleanRedirectPayload('{"type":"redirect","location":"/login?lang=es"}'),
    ).toBe(null);
    expect(cleanRedirectPayload('{"type":"data","nodes":[]}')).toBe(null);
    expect(cleanRedirectPayload("not json lang=")).toBe(null);
  });
});
