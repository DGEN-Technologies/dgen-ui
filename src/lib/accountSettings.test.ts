import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

describe("account settings page", () => {
  it("shows the Application Logs section exactly once", () => {
    const page = readFileSync(
      resolve(root, "src/routes/(app)/settings/account/+page.svelte"),
      "utf8",
    );
    const titles = page.match(/>Application Logs</g) || [];
    expect(titles).toHaveLength(1);
    expect(page).toContain('data-testid="application-logs"');
  });
});
