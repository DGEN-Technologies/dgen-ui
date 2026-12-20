import { describe, expect, it } from "vitest";
import {
  filterPublicEnvInHtml,
  filterPublicEnvInScript,
  isPublicEnvScript,
} from "./publicEnvFilter";

const leftover = "PUBLIC_" + "OLD_WIDGET_URL";

describe("public settings sent to the browser", () => {
  it("drops unused settings from a rendered page and keeps the ones in use", () => {
    const html =
      '<script>{__sveltekit_x = {base: "", env: {"PUBLIC_DGEN_URL":"https://api.example","' +
      leftover +
      '":"https://old.example/widget/1","PUBLIC_DOMAIN":"example"}};<\/script>';
    const out = filterPublicEnvInHtml(html);
    expect(out).not.toContain(leftover);
    expect(out).not.toContain("old.example");
    expect(out).toContain('"PUBLIC_DGEN_URL":"https://api.example"');
    expect(out).toContain('"PUBLIC_DOMAIN":"example"');
    expect(out.endsWith(";<\/script>")).toBe(true);
  });

  it("drops unused settings from the settings script", () => {
    const js =
      'export const env={PUBLIC_SOCKET:"wss://api.example/ws",' +
      leftover +
      ':"https://old.example/widget/1",PUBLIC_DOMAIN:"example"}';
    expect(filterPublicEnvInScript(js)).toBe(
      'export const env={PUBLIC_SOCKET:"wss://api.example/ws",PUBLIC_DOMAIN:"example"}',
    );
  });

  it("leaves text alone when every setting is in use or cannot be read", () => {
    const js = 'export const env={PUBLIC_DOMAIN:"example"}';
    expect(filterPublicEnvInScript(js)).toBe(js);
    const odd = "env: {a: 1, " + leftover + ": 2}";
    expect(filterPublicEnvInHtml(odd)).toBe(odd);
  });

  it("handles escaped quotes inside values", () => {
    const js = "export const env={" + leftover + ':"a\\"b",PUBLIC_DOMAIN:"x"}';
    expect(filterPublicEnvInScript(js)).toBe(
      'export const env={PUBLIC_DOMAIN:"x"}',
    );
  });

  it("drops unused settings from the service worker settings script", () => {
    const js =
      'globalThis.__sveltekit_sw={env:{PUBLIC_SOCKET:"wss://api.example/ws",' +
      leftover +
      ':"https://old.example/widget/1",PUBLIC_DOMAIN:"example"}}';
    expect(filterPublicEnvInScript(js)).toBe(
      'globalThis.__sveltekit_sw={env:{PUBLIC_SOCKET:"wss://api.example/ws",PUBLIC_DOMAIN:"example"}}',
    );
  });

  it("recognises the settings script paths", () => {
    expect(isPublicEnvScript("/_app/env.js")).toBe(true);
    expect(isPublicEnvScript("/_app/env.script.js")).toBe(true);
    expect(isPublicEnvScript("/_app/other.js")).toBe(false);
  });
});
