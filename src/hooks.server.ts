import type { Handle } from "@sveltejs/kit";
import {
  filterPublicEnvInHtml,
  filterPublicEnvInScript,
  isPublicEnvScript,
} from "$lib/publicEnvFilter";
import {
  SESSION_COOKIES,
  checkSession,
  cleanLoginRedirect,
  cleanRedirectPayload,
  shouldCheckSession,
} from "$lib/security/revokedSession";

export const handle: Handle = async ({ event, resolve }) => {
  // During SSR in Netlify, ensure fetch can use relative URLs properly
  // by providing a patched fetch that prepends the origin
  if (!event.platform && event.url.origin) {
    const originalFetch = event.fetch;
    event.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof input === "string" && input.startsWith("/")) {
        // Convert relative URL to absolute for SSR
        input = `${event.url.origin}${input}`;
      }
      return originalFetch(input, init);
    };
  }

  // Stale or revoked login cookie: clear it and go to sign-in instead of
  // letting the wallet layout fail with the "Internal Error" screen.
  const sessionToken = event.cookies.get("token");
  if (
    sessionToken &&
    shouldCheckSession(event.request.method, event.url.pathname, true)
  ) {
    const state = await checkSession(
      event.fetch,
      event.url.origin,
      sessionToken,
    );
    if (state === "revoked") {
      // Cookies set through event.cookies are not attached to a response
      // returned directly from the hook, so write the clearing headers here.
      const secure = event.url.protocol === "https:" ? "; Secure" : "";
      const headers = new Headers({
        location: "/login",
        "cache-control": "no-store",
      });
      for (const name of SESSION_COOKIES) {
        headers.append(
          "set-cookie",
          `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
        );
      }
      return withSecurityHeaders(new Response(null, { status: 303, headers }));
    }
  }

  const response = await resolve(event, {
    transformPageChunk: ({ html }) => filterPublicEnvInHtml(html),
  });
  let finalResponse = await filterEnvScript(event.url.pathname, response);

  // Logout with no language cookie redirects to "/login?lang=undefined".
  // Drop the empty language value so the address is a clean "/login".
  // Full page loads carry the redirect in the Location header.
  if (finalResponse.status >= 300 && finalResponse.status < 400) {
    const cleaned = cleanLoginRedirect(finalResponse.headers.get("location"));
    if (cleaned) {
      const headers = new Headers(finalResponse.headers);
      headers.set("location", cleaned);
      finalResponse = new Response(finalResponse.body, {
        status: finalResponse.status,
        headers,
      });
    }
  }

  if (
    finalResponse.status === 200 &&
    (finalResponse.headers.get("content-type") || "").includes(
      "application/json",
    )
  ) {
    try {
      const text = await finalResponse.clone().text();
      const cleaned = cleanRedirectPayload(text);
      if (cleaned) {
        const headers = new Headers(finalResponse.headers);
        headers.delete("content-length");
        headers.delete("etag");
        finalResponse = new Response(cleaned, {
          status: finalResponse.status,
          headers,
        });
      }
    } catch {
      // Leave the response unchanged if it cannot be read.
    }
  }

  return withSecurityHeaders(finalResponse);
};

/** Keeps unused public settings out of the SvelteKit settings scripts. */
async function filterEnvScript(
  pathname: string,
  response: Response,
): Promise<Response> {
  if (!isPublicEnvScript(pathname) || response.status !== 200) return response;
  try {
    const body = await response.clone().text();
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    headers.delete("etag");
    return new Response(filterPublicEnvInScript(body), {
      status: response.status,
      headers,
    });
  } catch {
    return response;
  }
}

/**
 * Security headers on every page and API answer. netlify.toml's [[headers]]
 * only reach static files, so server-rendered pages (the home page, sign-in,
 * the wallet) went out without them (audit finding). The CSP itself is set by
 * SvelteKit (svelte.config.js).
 */
export const SECURITY_HEADERS: Record<string, string> = {
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy":
    "geolocation=(), microphone=(), camera=(self), usb=(), bluetooth=(), hid=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "credentialless",
  "Cross-Origin-Resource-Policy": "same-origin",
  // Keep the wallet out of search engines.
  "X-Robots-Tag":
    "noindex, nofollow, noarchive, nosnippet, noimageindex, nocache",
};

export function withSecurityHeaders(response: Response): Response {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    try {
      if (!response.headers.has(k)) response.headers.set(k, v);
    } catch {
      // Some responses (for example redirects from fetch) have fixed headers.
    }
  }
  return response;
}
