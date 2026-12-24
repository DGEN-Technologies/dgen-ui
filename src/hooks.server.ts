import type { Handle } from "@sveltejs/kit";
import {
  filterPublicEnvInHtml,
  filterPublicEnvInScript,
  isPublicEnvScript,
} from "$lib/publicEnvFilter";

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

  const response = await resolve(event, {
    transformPageChunk: ({ html }) => filterPublicEnvInHtml(html),
  });
  return withSecurityHeaders(
    await filterEnvScript(event.url.pathname, response),
  );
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
