import { filterPublicEnvInScript } from "../../src/lib/publicEnvFilter.ts";

/**
 * SvelteKit answers /_app/env.js before the app's server hooks run, so unused
 * public settings are removed here instead.
 */
export default async function (
  _request: Request,
  context: { next: () => Promise<Response> },
) {
  const response = await context.next();
  if (response.status !== 200) return response;
  const body = await response.text();
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.delete("etag");
  return new Response(filterPublicEnvInScript(body), {
    status: response.status,
    headers,
  });
}

export const config = { path: ["/_app/env.js", "/_app/env.script.js"] };
