/**
 * Only the public settings the wallet actually reads are sent to the browser.
 * SvelteKit puts every PUBLIC_ setting into each page and into /_app/env.js,
 * even ones nothing uses any more, so an old leftover setting would otherwise
 * show up in the page source for anyone who looks.
 */
export const PUBLIC_ENV_ALLOWLIST: ReadonlySet<string> = new Set([
  "PUBLIC_CREDITCARD_IS_LIVE_URL",
  "PUBLIC_DGENCARD_IS_LIVE_URL",
  "PUBLIC_DGEN_NETWORK",
  "PUBLIC_DGEN_PUBKEY",
  "PUBLIC_DGEN_RELAY",
  "PUBLIC_DGEN_URL",
  "PUBLIC_DOMAIN",
  "PUBLIC_EXPLORER",
  "PUBLIC_LIQUID_EXPLORER",
  "PUBLIC_ORG_ID",
  "PUBLIC_RECAPTCHA_SITE_KEY",
  "PUBLIC_SOCKET",
  "PUBLIC_VAPID_PUBKEY",
  "PUBLIC_WIDGET_API_BASE",
]);

/**
 * Reads one flat object literal of string values starting at "start"
 * (which must point at "{"). Returns the entries and the index after "}".
 * Returns null if the text is not a flat object of plain string values.
 */
function readFlatObject(text: string, start: number) {
  const entries: { key: string; raw: string }[] = [];
  let i = start + 1;
  const skipSpace = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  skipSpace();
  if (text[i] === "}") return { entries, end: i + 1 };
  while (i < text.length) {
    skipSpace();
    let key = "";
    if (text[i] === '"' || text[i] === "'") {
      const q = text[i++];
      while (i < text.length && text[i] !== q) {
        if (text[i] === "\\") return null;
        key += text[i++];
      }
      if (text[i] !== q) return null;
      i++;
    } else {
      const m = /^[A-Za-z_$][\w$]*/.exec(text.slice(i));
      if (!m) return null;
      key = m[0];
      i += key.length;
    }
    skipSpace();
    if (text[i] !== ":") return null;
    i++;
    skipSpace();
    const q = text[i];
    if (q !== '"' && q !== "'") return null;
    let j = i + 1;
    while (j < text.length && text[j] !== q) {
      if (text[j] === "\\") j++;
      j++;
    }
    if (j >= text.length) return null;
    entries.push({ key, raw: text.slice(i, j + 1) });
    i = j + 1;
    skipSpace();
    if (text[i] === ",") {
      i++;
      skipSpace();
      if (text[i] === "}") return { entries, end: i + 1 };
      continue;
    }
    if (text[i] === "}") return { entries, end: i + 1 };
    return null;
  }
  return null;
}

const isIdent = (k: string) => /^[A-Za-z_$][\w$]*$/.test(k);

function rewriteObjects(
  text: string,
  marker: RegExp,
  quoteKeys: boolean,
): string {
  let out = "";
  let last = 0;
  const re = new RegExp(marker.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const brace = m.index + m[0].length - 1;
    const parsed = readFlatObject(text, brace);
    if (!parsed) continue;
    const kept = parsed.entries.filter((e) => PUBLIC_ENV_ALLOWLIST.has(e.key));
    if (kept.length === parsed.entries.length) {
      re.lastIndex = parsed.end;
      continue;
    }
    const body = kept
      .map((e) => {
        const key =
          quoteKeys || !isIdent(e.key) ? JSON.stringify(e.key) : e.key;
        return key + ":" + e.raw;
      })
      .join(",");
    out += text.slice(last, brace) + "{" + body + "}";
    last = parsed.end;
    re.lastIndex = parsed.end;
  }
  return out + text.slice(last);
}

/** Removes settings that are not on the allowlist from a rendered page. */
export function filterPublicEnvInHtml(html: string): string {
  return rewriteObjects(html, /\benv:\s*\{/, true);
}

/** Removes settings that are not on the allowlist from /_app/env.js. */
export function filterPublicEnvInScript(js: string): string {
  return rewriteObjects(js, /\benv\s*[=:]\s*\{/, false);
}

/** True for the SvelteKit public settings scripts. */
export function isPublicEnvScript(pathname: string): boolean {
  return /^\/_app\/env(\.script)?\.js$/.test(pathname);
}
