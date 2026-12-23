import { error } from "@sveltejs/kit";
import {
  fetchWithRedirectValidation,
  isAllowedLnurlHost,
  isLnurlAbortError,
  LNURL_FETCH_TIMEOUT_MS,
} from "$lib/server/lnurlSecurity";

export const GET = async ({ url, fetch }) => {
  const target = url.searchParams.get("url");
  if (!target) {
    throw error(400, "Missing LNURL callback URL");
  }

  let callbackUrl: URL;
  try {
    callbackUrl = new URL(target);
  } catch {
    throw error(400, "Invalid LNURL callback URL");
  }

  if (!(await isAllowedLnurlHost(callbackUrl, fetch))) {
    throw error(400, "Unsupported LNURL callback URL");
  }

  url.searchParams.forEach((value, key) => {
    if (key === "url") return;
    callbackUrl.searchParams.set(key, value);
  });

  let response: Response;
  try {
    response = await fetchWithRedirectValidation(
      fetch,
      callbackUrl,
      LNURL_FETCH_TIMEOUT_MS,
    );
  } catch (err) {
    if (isLnurlAbortError(err)) {
      throw error(504, "LNURL callback timed out");
    }
    throw error(502, "LNURL callback request failed");
  }

  if (!response.ok) {
    const detail = await response.text();
    console.warn("[LNURL] Callback rejected", {
      status: response.status,
      detail: detail?.slice(0, 200),
    });
    return new Response(
      JSON.stringify({ status: "ERROR", reason: "LNURL callback failed" }),
      {
        status: 502,
        headers: { "content-type": "application/json" },
      },
    );
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return new Response(
      JSON.stringify({
        status: "ERROR",
        reason: "LNURL callback returned non-JSON response",
      }),
      {
        status: 502,
        headers: { "content-type": "application/json" },
      },
    );
  }

  let bodyText = "";
  try {
    bodyText = await response.text();
    const parsed = JSON.parse(bodyText);
    return new Response(JSON.stringify(parsed), {
      status: response.status,
      headers: { "content-type": "application/json" },
    });
  } catch {
    return new Response(
      JSON.stringify({
        status: "ERROR",
        reason: "LNURL callback returned invalid JSON",
      }),
      {
        status: 502,
        headers: { "content-type": "application/json" },
      },
    );
  }
};
