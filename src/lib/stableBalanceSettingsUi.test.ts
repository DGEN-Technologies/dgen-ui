import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(
  resolve(process.cwd(), "src/components/StableBalanceSettings.svelte"),
  "utf8",
);

describe("USD Stable Balance settings card", () => {
  it("draws the USDB switch as a fixed horizontal pill", () => {
    expect(source).toContain('class="usdb-switch"');
    expect(source).not.toContain("toggle toggle-success");
    const rule = source.slice(source.indexOf(".usdb-switch {"));
    const block = rule.slice(0, rule.indexOf("}"));
    expect(block).toContain("width: 44px !important");
    expect(block).toContain("height: 24px !important");
    expect(block).toContain("min-height: 24px !important");
  });

  it("does not call the conversion limits probe when the card loads", () => {
    expect(source).not.toContain("fetchUsdbConversionLimits");
    expect(source).toContain("About $0.80 USD");
  });
});
