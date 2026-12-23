const blockedHostSuffixes = [
  ".localhost",
  ".local",
  ".internal",
  ".intranet",
  ".lan",
  ".home",
];

const isPrivateIpv4 = (ip: string): boolean => {
  const parts = ip.split(".").map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part)))
    return true;
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 0) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
};

const isPrivateIpv6 = (ip: string): boolean => {
  const normalized = ip.toLowerCase();
  if (normalized === "::1") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // unique local
  if (
    normalized.startsWith("fe8") ||
    normalized.startsWith("fe9") ||
    normalized.startsWith("fea") ||
    normalized.startsWith("feb")
  ) {
    return true; // link-local fe80::/10
  }
  if (normalized.startsWith("::ffff:")) {
    const v4 = normalized.replace("::ffff:", "");
    return isPrivateIpv4(v4);
  }
  return false;
};

const isIpv4Literal = (value: string): boolean => {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const num = Number.parseInt(part, 10);
    return num >= 0 && num <= 255;
  });
};

const isIpv6Literal = (value: string): boolean => {
  if (!value.includes(":")) return false;
  if (!/^[0-9a-fA-F:]+$/.test(value)) return false;
  return true;
};

const isIpLiteral = (value: string): boolean => {
  return isIpv4Literal(value) || isIpv6Literal(value);
};

const isPrivateIp = (ip: string): boolean => {
  if (isIpv4Literal(ip)) return isPrivateIpv4(ip);
  if (isIpv6Literal(ip)) return isPrivateIpv6(ip);
  return true;
};

const isAbortError = (err: unknown): boolean => {
  return (
    !!err &&
    typeof err === "object" &&
    "name" in err &&
    (err as { name?: string }).name === "AbortError"
  );
};

const fetchWithTimeout = async (
  fetchFn: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number,
): Promise<Response> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
};

const resolveIpAddresses = async (
  hostname: string,
  fetchFn: typeof fetch,
): Promise<string[]> => {
  const addresses = new Set<string>();
  const fetchDns = async (type: "A" | "AAAA") => {
    const dnsUrl = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(
      hostname,
    )}&type=${type}`;
    let resp: Response;
    try {
      resp = await fetchWithTimeout(
        fetchFn,
        dnsUrl,
        { headers: { accept: "application/dns-json" } },
        5000,
      );
    } catch (err) {
      if (isAbortError(err)) {
        throw new Error("DNS lookup timed out");
      }
      throw err;
    }
    if (!resp.ok) return;
    const data = await resp.json();
    if (!Array.isArray(data?.Answer)) return;
    for (const answer of data.Answer) {
      if (typeof answer?.data === "string" && isIpLiteral(answer.data)) {
        addresses.add(answer.data);
      }
    }
  };
  await Promise.all([fetchDns("A"), fetchDns("AAAA")]);
  return Array.from(addresses);
};

const resolveSystemIpAddresses = async (
  hostname: string,
): Promise<string[]> => {
  try {
    const dns = await import(/* @vite-ignore */ "node:dns");
    const records = await dns.promises.lookup(hostname, { all: true });
    return records.map((record) => record.address).filter(isIpLiteral);
  } catch (error) {
    console.warn("[LNURL] System DNS lookup failed:", error);
    return [];
  }
};

const resolvesToPrivateIp = async (
  hostname: string,
  fetchFn: typeof fetch,
): Promise<boolean> => {
  try {
    const [dohAddresses, systemAddresses] = await Promise.all([
      resolveIpAddresses(hostname, fetchFn),
      resolveSystemIpAddresses(hostname),
    ]);

    const candidates = Array.from(
      new Set([...systemAddresses, ...dohAddresses]),
    );

    if (candidates.length === 0) return true;
    if (candidates.some((address) => isPrivateIp(address))) return true;

    return false;
  } catch {
    return true;
  }
};

export const isAllowedLnurlHost = async (
  target: URL,
  fetchFn: typeof fetch,
): Promise<boolean> => {
  if (target.protocol !== "https:") return false;
  // URL.hostname keeps the brackets around IPv6 literals ("[::1]"), so strip
  // them before the IP checks or loopback IPv6 would be treated as a name.
  const hostname = target.hostname.replace(/^\[(.+)\]$/, "$1");
  if (!hostname) return false;
  const lowered = hostname.toLowerCase();
  if (lowered === "localhost") return false;
  if (blockedHostSuffixes.some((suffix) => lowered.endsWith(suffix))) {
    return false;
  }
  if (isIpLiteral(hostname)) {
    return !isPrivateIp(hostname);
  }
  return !(await resolvesToPrivateIp(hostname, fetchFn));
};

// Shared outbound fetch for LNURL lookups and callbacks (security audit H-2).
// Redirects are followed by hand so every hop is checked with
// isAllowedLnurlHost() before it is requested. Each hop has a timeout and the
// final body is capped, so a hostile host cannot stall or flood the function.

export const LNURL_FETCH_TIMEOUT_MS = 8000;
export const LNURL_MAX_REDIRECTS = 3;
export const LNURL_MAX_RESPONSE_BYTES = 256 * 1024;

export class LnurlRedirectNotAllowedError extends Error {
  constructor(message = "Redirected LNURL URL not allowed") {
    super(message);
    this.name = "LnurlRedirectNotAllowedError";
  }
}

export class LnurlResponseTooLargeError extends Error {
  constructor(message = "LNURL response too large") {
    super(message);
    this.name = "LnurlResponseTooLargeError";
  }
}

export const isLnurlAbortError = (err: unknown): boolean => isAbortError(err);

const readBodyWithLimit = async (
  response: Response,
  maxBytes: number,
): Promise<Uint8Array | null> => {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    try {
      await response.body?.cancel();
    } catch {}
    throw new LnurlResponseTooLargeError();
  }
  if (!response.body) return null;

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {}
      throw new LnurlResponseTooLargeError();
    }
    chunks.push(value);
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
};

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

export const fetchWithRedirectValidation = async (
  fetchFn: typeof fetch,
  startUrl: URL,
  timeoutMs: number = LNURL_FETCH_TIMEOUT_MS,
  maxRedirects: number = LNURL_MAX_REDIRECTS,
  maxBytes: number = LNURL_MAX_RESPONSE_BYTES,
): Promise<Response> => {
  let currentUrl = startUrl;
  for (let i = 0; i <= maxRedirects; i += 1) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchFn(currentUrl.toString(), {
        headers: { accept: "application/json" },
        redirect: "manual",
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        try {
          await response.body?.cancel();
        } catch {}
        if (!location) {
          throw new Error("Redirect missing location header");
        }
        let nextUrl: URL;
        try {
          nextUrl = new URL(location, currentUrl);
        } catch {
          throw new LnurlRedirectNotAllowedError(
            "Redirected LNURL URL is invalid",
          );
        }
        if (nextUrl.username || nextUrl.password) {
          throw new LnurlRedirectNotAllowedError();
        }
        if (!(await isAllowedLnurlHost(nextUrl, fetchFn))) {
          throw new LnurlRedirectNotAllowedError();
        }
        currentUrl = nextUrl;
        continue;
      }

      // Keep the timeout running while the body is read.
      const body = NULL_BODY_STATUSES.has(response.status)
        ? null
        : await readBodyWithLimit(response, maxBytes);
      return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw new Error("Too many redirects");
};
