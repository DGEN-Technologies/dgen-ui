import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(
  resolve(process.cwd(), "src/components/AppHeader.svelte"),
  "utf8",
);

function block(selector: string) {
  const start = source.indexOf(selector + " {");
  expect(start).toBeGreaterThan(-1);
  const rule = source.slice(start);
  return rule.slice(0, rule.indexOf("}"));
}

describe("header Lightning Address dropdown card", () => {
  it("grows to fit the address and stays inside the screen", () => {
    const panel = block(".dg-acct-panel");
    expect(panel).toContain("width: max-content");
    expect(panel).toContain("max-width: calc(100vw - 32px)");
    expect(panel).not.toMatch(/(^|\s)width: 272px/);
  });

  it("keeps the Lightning Address on one line", () => {
    const addr = block(".dg-acct-addr");
    expect(addr).toContain("white-space: nowrap");
    expect(addr).not.toContain("overflow-wrap: anywhere");
  });

  it("lets a very long address scroll sideways inside the card", () => {
    const addr = block(".dg-acct-addr");
    expect(addr).toContain("min-width: 0");
    expect(addr).toContain("overflow-x: auto");
  });

  it("uses one shared card for desktop and phones", () => {
    expect(source.match(/class="dg-acct-panel"/g)?.length).toBe(1);
    expect(source.match(/data-testid="account-chip-address"/g)?.length).toBe(1);
  });
});
