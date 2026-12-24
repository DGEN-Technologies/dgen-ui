import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { BUNDLED_ICON_NAMES } from "./bundledIcons";

// Icon sets the app draws with <iconify-icon>.
const PREFIXES = [
  "ph",
  "mdi",
  "tabler",
  "lucide",
  "lucide-lab",
  "uiw",
  "logos",
  "cryptocurrency",
  "heroicons",
  "solar",
  "ri",
  "bi",
  "ion",
  "material-symbols",
  "ic",
  "uil",
  "mingcute",
  "octicon",
  "simple-icons",
];

const ICON_RE = new RegExp(
  "(?<![\\w:/.@-])(" +
    PREFIXES.join("|") +
    "):([a-z0-9]+(?:-[a-z0-9]+)*)(?![\\w/-])",
  "g",
);

const SRC = path.resolve(__dirname, "../..");

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else if (
      /\.(svelte|ts|js|html)$/.test(entry.name) &&
      !/\.test\.ts$/.test(entry.name)
    )
      out.push(full);
  }
  return out;
}

function referencedIcons(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of sourceFiles(SRC)) {
    if (file.endsWith(path.join("lib", "icons", "bundledIcons.ts"))) continue;
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(ICON_RE)) {
      const name = `${m[1]}:${m[2]}`;
      const list = found.get(name) ?? [];
      list.push(path.relative(SRC, file));
      found.set(name, list);
    }
  }
  return found;
}

// Icons registered one by one at startup in src/routes/+layout.ts.
function startupIcons(): string[] {
  const text = fs.readFileSync(path.join(SRC, "routes", "+layout.ts"), "utf8");
  return [...text.matchAll(/addIcon\("([a-z0-9-]+:[a-z0-9-]+)"/g)].map(
    (m) => m[1],
  );
}

describe("local icon bundle", () => {
  it("contains every icon referenced in src so no icon CDN request is made", () => {
    const local = new Set([...BUNDLED_ICON_NAMES, ...startupIcons()]);
    const missing = [...referencedIcons().entries()]
      .filter(([name]) => !local.has(name))
      .map(([name, files]) => `${name} (${[...new Set(files)].join(", ")})`);
    expect(missing).toEqual([]);
  });

  it("finds the icons the staging check reported missing", () => {
    const refs = referencedIcons();
    for (const name of [
      "ph:arrow-up-right-bold",
      "ph:arrow-left-bold",
      "tabler:bolt",
      "ph:swap-bold",
    ]) {
      expect(refs.has(name)).toBe(true);
      expect(BUNDLED_ICON_NAMES).toContain(name);
    }
  });

  it("registers the bundled icons at startup", () => {
    const layout = fs.readFileSync(
      path.join(SRC, "routes", "+layout.svelte"),
      "utf8",
    );
    expect(layout).toContain("registerBundledIcons()");
  });
});
