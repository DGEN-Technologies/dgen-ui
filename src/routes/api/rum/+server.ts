import { PUBLIC_DGEN_URL } from "$env/static/public";

const BACKEND_URL = (PUBLIC_DGEN_URL || "http://localhost:3119").replace(
  /\/+$/,
  "",
);

/**
 * Privacy-safe RUM proxy: forwards only the sanitized JSON payload to
 * dgen-server POST /rum without forwarding cookies or authorization headers.
 */
export async function POST({ request }) {
  try {
    const text = await request.text();
    if (!text || text.length > 1024) {
      return new Response(null, { status: 400 });
    }
    const res = await fetch(`${BACKEND_URL}/rum`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: text,
      signal: AbortSignal.timeout(3000),
    });
    return new Response(null, {
      status: res.status === 204 ? 204 : res.status,
    });
  } catch {
    return new Response(null, { status: 204 });
  }
}
