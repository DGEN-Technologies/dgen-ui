import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

describe("first-load boot splash", () => {
  it("paints a branded splash in the HTML shell before JavaScript runs", () => {
    const html = readFileSync(resolve(root, "src/app.html"), "utf8");
    expect(html).toContain('id="dgen-boot-splash"');
    expect(html).toContain("DGEN Wallet");
    expect(html).toContain("background: #0d0f14");
    expect(html).toContain('aria-label="Loading DGEN Wallet"');
    expect(html).toContain("/images/dgen-logo-white.svg");
    expect(html).not.toContain("M36 72C55.8823");
    expect(html).not.toContain("12.8008 23.1868");
    // The splash must sit outside %sveltekit.body% so it is visible in SPA mode
    // before the client bundle mounts.
    const splashAt = html.indexOf('id="dgen-boot-splash"');
    const bodyAt = html.indexOf("%sveltekit.body%");
    expect(splashAt).toBeGreaterThan(-1);
    expect(bodyAt).toBeGreaterThan(splashAt);
  });

  it("hides the splash once the root layout is ready to render", () => {
    const layout = readFileSync(
      resolve(root, "src/routes/+layout.svelte"),
      "utf8",
    );
    expect(layout).toContain("hideBootSplash");
    expect(layout).toContain("dgen-boot-splash");
    expect(layout).toContain("appReady");
  });
});
