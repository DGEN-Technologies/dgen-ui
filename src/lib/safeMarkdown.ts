import { browser } from "$app/environment";

type MarkedModule = typeof import("marked");
type DomPurifyModule = typeof import("dompurify");

let depsPromise: Promise<{
  marked: MarkedModule["marked"];
  DOMPurify: DomPurifyModule["default"];
}> | null = null;
let domPurifyHooksRegistered = false;

async function loadMarkdownDeps() {
  if (!depsPromise) {
    depsPromise = Promise.all([import("marked"), import("dompurify")]).then(
      ([{ marked }, { default: DOMPurify }]) => {
        marked.setOptions({
          breaks: true, // render single \n as <br>
          gfm: true, // GitHub-style markdown
        });
        return { marked, DOMPurify };
      },
    );
  }
  return depsPromise;
}

function ensureDomPurifyHooks(DOMPurify: DomPurifyModule["default"]) {
  if (!browser || domPurifyHooksRegistered) return;

  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.nodeName !== "A") return;

    node.setAttribute("rel", "noopener noreferrer nofollow");

    if (node.hasAttribute("target")) {
      const target = node.getAttribute("target")?.toLowerCase();
      if (target === "_blank") {
        node.setAttribute("target", "_blank");
      } else {
        node.removeAttribute("target");
      }
    }
  });

  domPurifyHooksRegistered = true;
}

// Convert markdown to sanitized HTML, enforcing tight link hygiene for the assistant output.
export async function renderSafeMarkdown(markdown: string): Promise<string> {
  // SSR safety: never return unsanitized markdown/HTML
  if (!browser) return "";

  const { marked, DOMPurify } = await loadMarkdownDeps();
  ensureDomPurifyHooks(DOMPurify);

  const rawHtml = await marked.parse(markdown); // safe future-proof
  const cleanHtml = DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS: [
      "p",
      "br",
      "strong",
      "em",
      "a",
      "ul",
      "ol",
      "li",
      "code",
      "pre",
    ],
    ALLOWED_ATTR: ["href", "target", "rel"],
    ALLOWED_URI_REGEXP: /^https:\/\//i,
  });

  return cleanHtml;
}
