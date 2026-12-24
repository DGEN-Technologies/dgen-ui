import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  REGISTER_TOAST_TOP_CLASS,
  REGISTER_TOAST_TOP_MAX_WIDTH,
  isRegisterPath,
  shouldMoveRegisterToastToTop,
} from "./registerToastPosition";

describe("register toast position", () => {
  it("matches only the /register path", () => {
    expect(isRegisterPath("/register")).toBe(true);
    expect(isRegisterPath("/register/")).toBe(true);
    expect(isRegisterPath("/register?lang=en")).toBe(true);
    expect(isRegisterPath("/login")).toBe(false);
    expect(isRegisterPath("/registered")).toBe(false);
  });

  it("moves the toast to the top only on /register at 480px wide or less", () => {
    expect(REGISTER_TOAST_TOP_MAX_WIDTH).toBe(480);
    expect(shouldMoveRegisterToastToTop("/register", 390)).toBe(true);
    expect(shouldMoveRegisterToastToTop("/register", 360)).toBe(true);
    expect(shouldMoveRegisterToastToTop("/register", 480)).toBe(true);
    expect(shouldMoveRegisterToastToTop("/register", 481)).toBe(false);
    expect(shouldMoveRegisterToastToTop("/register", 1440)).toBe(false);
    expect(shouldMoveRegisterToastToTop("/login", 390)).toBe(false);
  });

  it("scopes the top placement to the register class and narrow screens", () => {
    const layout = readFileSync(
      "src/routes/(static)/register/+layout.svelte",
      "utf8",
    );
    expect(layout).toContain("@media (max-width: 480px)");
    expect(layout).toContain(`:global(html.${REGISTER_TOAST_TOP_CLASS})`);
    expect(layout).toContain("--toastContainerBottom: auto");
    expect(layout).toContain("classList.add(REGISTER_TOAST_TOP_CLASS)");
    expect(layout).toContain("classList.remove(REGISTER_TOAST_TOP_CLASS)");
  });
});
