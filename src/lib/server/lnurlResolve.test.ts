import { describe, it, expect, vi } from "vitest";
import { GET as resolve } from "../../routes/api/lnurl/resolve/+server";
import { GET as callback } from "../../routes/api/lnurl/callback/+server";
import {
  fetchWithRedirectValidation,
  LnurlRedirectNotAllowedError,
  LnurlResponseTooLargeError,
} from "./lnurlSecurity";

const PAY_REQUEST = {
  tag: "payRequest",
  callback: "https://8.8.8.8/cb",
  minSendable: 1000,
  maxSendable: 100000000,
  metadata: '[["text/plain","pay"]]',
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const redirect = (location: string, status = 302) =>
  new Response(null, { status, headers: { location } });

// Fake fetch keyed by exact URL. Records every requested URL and the
// redirect mode it was called with.
const fakeFetch = (routes: Record<string, () => Response>) => {
  const calls: { url: string; redirect?: string }[] = [];
  const fn = vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, redirect: init?.redirect });
    const handler = routes[url];
    if (!handler) throw new Error(`unexpected fetch ${url}`);
    return handler();
  });
  return { fn: fn as unknown as typeof fetch, calls };
};

const statusOf = async (promise: Promise<unknown>) => {
  try {
    const res = (await promise) as Response;
    return res.status;
  } catch (e: any) {
    return e?.status ?? -1;
  }
};

const resolveUrl = (address: string) =>
  new URL(
    `https://wallet.example/api/lnurl/resolve?address=${encodeURIComponent(address)}`,
  );

const START = "https://8.8.8.8/.well-known/lnurlp/alice";

describe("/api/lnurl/resolve redirect handling (H-2)", () => {
  it("resolves a valid HTTPS LNURL endpoint", async () => {
    const { fn, calls } = fakeFetch({
      [START]: () => jsonResponse(PAY_REQUEST),
    });
    const res = await resolve({
      url: resolveUrl("https://8.8.8.8/.well-known/lnurlp/alice"),
      fetch: fn,
    } as any);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.callback).toContain("/api/lnurl/callback?url=");
    expect(body.minSendable).toBe(1000);
    expect(calls[0].redirect).toBe("manual");
  });

  it("follows a redirect to another safe HTTPS host", async () => {
    const { fn, calls } = fakeFetch({
      [START]: () => redirect("https://1.1.1.1/lnurlp/alice", 301),
      "https://1.1.1.1/lnurlp/alice": () => jsonResponse(PAY_REQUEST),
    });
    const res = await resolve({
      url: resolveUrl("https://8.8.8.8/.well-known/lnurlp/alice"),
      fetch: fn,
    } as any);
    expect(res.status).toBe(200);
    expect(calls.map((c) => c.url)).toEqual([
      START,
      "https://1.1.1.1/lnurlp/alice",
    ]);
  });

  it("follows a safe relative redirect", async () => {
    const { fn } = fakeFetch({
      [START]: () => redirect("/p/alice"),
      "https://8.8.8.8/p/alice": () => jsonResponse(PAY_REQUEST),
    });
    const res = await resolve({
      url: resolveUrl("https://8.8.8.8/.well-known/lnurlp/alice"),
      fetch: fn,
    } as any);
    expect(res.status).toBe(200);
  });

  const blocked = [
    "https://127.0.0.1/latest/meta-data",
    "https://169.254.169.254/latest/meta-data",
    "https://10.0.0.5/internal",
    "https://192.168.1.1/admin",
    "https://[::1]/",
    "https://localhost/internal",
    "https://metadata.internal/",
    "http://1.1.1.1/plain",
  ];

  for (const target of blocked) {
    it(`blocks a redirect to ${target}`, async () => {
      const { fn, calls } = fakeFetch({
        [START]: () => redirect(target),
        [target]: () => jsonResponse({ secret: true }),
      });
      const status = await statusOf(
        resolve({
          url: resolveUrl("https://8.8.8.8/.well-known/lnurlp/alice"),
          fetch: fn,
        } as any),
      );
      expect(status).toBe(502);
      expect(calls.map((c) => c.url)).toEqual([START]);
    });
  }

  it("blocks a redirect to a disallowed host later in the chain", async () => {
    const { fn, calls } = fakeFetch({
      [START]: () => redirect("https://1.1.1.1/a"),
      "https://1.1.1.1/a": () => redirect("https://169.254.169.254/"),
    });
    const status = await statusOf(
      resolve({
        url: resolveUrl("https://8.8.8.8/.well-known/lnurlp/alice"),
        fetch: fn,
      } as any),
    );
    expect(status).toBe(502);
    expect(calls.map((c) => c.url)).toEqual([START, "https://1.1.1.1/a"]);
  });

  it("stops after too many redirects", async () => {
    const { fn } = fakeFetch({
      [START]: () => redirect("https://8.8.8.8/loop"),
      "https://8.8.8.8/loop": () => redirect("https://8.8.8.8/loop"),
    });
    const status = await statusOf(
      resolve({
        url: resolveUrl("https://8.8.8.8/.well-known/lnurlp/alice"),
        fetch: fn,
      } as any),
    );
    expect(status).toBe(502);
  });

  it("rejects an oversized response", async () => {
    const { fn } = fakeFetch({
      [START]: () =>
        new Response("x".repeat(300 * 1024), {
          headers: { "content-type": "application/json" },
        }),
    });
    const status = await statusOf(
      resolve({
        url: resolveUrl("https://8.8.8.8/.well-known/lnurlp/alice"),
        fetch: fn,
      } as any),
    );
    expect(status).toBe(502);
  });

  it("still rejects a disallowed starting host", async () => {
    const { fn, calls } = fakeFetch({});
    const status = await statusOf(
      resolve({
        url: resolveUrl("https://127.0.0.1/.well-known/lnurlp/alice"),
        fetch: fn,
      } as any),
    );
    expect(status).toBe(400);
    expect(calls.length).toBe(0);
  });
});

describe("/api/lnurl/callback redirect handling", () => {
  const cb = (target: string) =>
    new URL(
      `https://wallet.example/api/lnurl/callback?url=${encodeURIComponent(target)}&amount=1000`,
    );

  it("returns the invoice from a valid callback", async () => {
    const { fn } = fakeFetch({
      "https://8.8.8.8/cb?amount=1000": () => jsonResponse({ pr: "lnbc1..." }),
    });
    const res = await callback({
      url: cb("https://8.8.8.8/cb"),
      fetch: fn,
    } as any);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ pr: "lnbc1..." });
  });

  it("blocks a callback redirect to a private host", async () => {
    const { fn, calls } = fakeFetch({
      "https://8.8.8.8/cb?amount=1000": () =>
        redirect("https://169.254.169.254/"),
    });
    const status = await statusOf(
      callback({ url: cb("https://8.8.8.8/cb"), fetch: fn } as any),
    );
    expect(status).toBe(502);
    expect(calls.length).toBe(1);
  });
});

describe("fetchWithRedirectValidation", () => {
  it("throws a typed error for blocked redirects", async () => {
    const { fn } = fakeFetch({
      "https://8.8.8.8/a": () => redirect("https://10.1.2.3/"),
    });
    await expect(
      fetchWithRedirectValidation(fn, new URL("https://8.8.8.8/a")),
    ).rejects.toBeInstanceOf(LnurlRedirectNotAllowedError);
  });

  it("throws a typed error when content-length is too large", async () => {
    const { fn } = fakeFetch({
      "https://8.8.8.8/a": () =>
        new Response("{}", { headers: { "content-length": "999999" } }),
    });
    await expect(
      fetchWithRedirectValidation(fn, new URL("https://8.8.8.8/a")),
    ).rejects.toBeInstanceOf(LnurlResponseTooLargeError);
  });

  it("aborts a slow response", async () => {
    let sawSignal = false;
    const fn = vi.fn(
      (_input: any, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          sawSignal = !!init?.signal;
          init?.signal?.addEventListener("abort", () =>
            reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
          );
        }),
    ) as unknown as typeof fetch;
    await expect(
      fetchWithRedirectValidation(fn, new URL("https://8.8.8.8/a"), 30),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(sawSignal).toBe(true);
  });
});
