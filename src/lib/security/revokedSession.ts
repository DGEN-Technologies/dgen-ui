/**
 * Session helpers used by the server hook.
 *
 * 1. When a browser still holds a login cookie that the backend no longer
 *    accepts (expired, revoked by logout on another device, or invalid), page
 *    loads used to fail inside the wallet layout and show the black
 *    "Internal Error" screen. The hook checks the cookie first, clears it, and
 *    sends the visitor to the sign-in page instead.
 * 2. Logout redirects to "/login?lang=<cookie>". When no language cookie is
 *    set the address became "/login?lang=undefined". The hook drops that empty
 *    language value so logout lands on a clean "/login".
 */

/** Pages that must keep working while a stale cookie is being cleared. */
const SKIP_PREFIXES = ["/api/", "/logout", "/_app/", "/.netlify/"];

export function shouldCheckSession(
  method: string,
  pathname: string,
  hasToken: boolean,
): boolean {
  if (!hasToken) return false;
  if (method !== "GET" && method !== "HEAD") return false;
  if (
    SKIP_PREFIXES.some(
      (p) => pathname === p.replace(/\/$/, "") || pathname.startsWith(p),
    )
  )
    return false;
  // Static files such as /favicon.ico or /fonts/x.woff2.
  const last = pathname.split("/").pop() || "";
  if (/\.[a-z0-9]+$/i.test(last)) return false;
  return true;
}

/**
 * Ask the backend whether the login cookie is still valid.
 * Returns "revoked" only when the backend clearly rejects it (401 or 403).
 * Network errors, rate limits, and server errors return "unknown" so a
 * backend hiccup never signs people out.
 */
export async function checkSession(
  fetchFn: typeof fetch,
  origin: string,
  token: string,
  timeoutMs = 5000,
): Promise<"valid" | "revoked" | "unknown"> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${origin}/api/backend/me`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) return "revoked";
    if (res.ok) return "valid";
    return "unknown";
  } catch {
    return "unknown";
  } finally {
    clearTimeout(timer);
  }
}

/** Cookies that belong to a signed-in session and are cleared on revocation. */
export const SESSION_COOKIES = ["token", "pin", "sid"] as const;

/**
 * Remove an empty "lang" value (undefined, null, or blank) from a login
 * redirect address. Returns the cleaned address, or null when nothing changed.
 */
export function cleanLoginRedirect(location: string | null): string | null {
  if (!location) return null;
  let url: URL;
  try {
    url = new URL(location, "http://local");
  } catch {
    return null;
  }
  if (url.pathname !== "/login") return null;
  const lang = url.searchParams.get("lang");
  if (lang === null) return null;
  const value = lang.trim().toLowerCase();
  if (value !== "" && value !== "undefined" && value !== "null") return null;
  url.searchParams.delete("lang");
  const search = url.searchParams.toString();
  const cleaned = url.pathname + (search ? `?${search}` : "") + url.hash;
  const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(location);
  return absolute ? url.origin + cleaned : cleaned;
}

/**
 * Client-side navigations receive a redirect as JSON:
 * {"type":"redirect","location":"/login?lang=undefined"}.
 * Returns the cleaned JSON text, or null when nothing changed.
 */
export function cleanRedirectPayload(body: string): string | null {
  if (!body.includes('"type":"redirect"') || !body.includes("lang="))
    return null;
  try {
    const data = JSON.parse(body);
    if (!data || data.type !== "redirect") return null;
    const cleaned = cleanLoginRedirect(data.location);
    if (!cleaned) return null;
    return JSON.stringify({ ...data, location: cleaned });
  } catch {
    return null;
  }
}
