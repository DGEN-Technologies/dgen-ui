import {
  test as base,
  expect,
  type Page,
  type BrowserContext,
} from "@playwright/test";
import { randomBytes } from "node:crypto";

/** Netlify deploy previews add a feedback toolbar over the bottom of every page,
 * which covers buttons like "Save settings". Real visitors never see it, so
 * hide it in every page the tests open. */
const HIDE_NETLIFY_DRAWER = `
  (() => {
    const css = '[data-netlify-deploy-id], iframe[title="Netlify Drawer"], netlify-drawer { display: none !important; pointer-events: none !important; }';
    const add = () => {
      if (document.getElementById("e2e-hide-netlify")) return;
      const s = document.createElement("style");
      s.id = "e2e-hide-netlify";
      s.textContent = css;
      (document.head || document.documentElement).appendChild(s);
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", add);
    else add();
  })();
`;

export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(HIDE_NETLIFY_DRAWER);
    await use(context);
  },
});

/** For contexts the tests create themselves with browser.newContext(). */
export const prepContext = async (ctx: BrowserContext) => {
  await ctx.addInitScript(HIDE_NETLIFY_DRAWER);
  return ctx;
};

export const MODE = process.env.E2E_MODE || "full"; // "full" (dev) or "smoke" (live)
export const isFull = MODE === "full";

/** Throwaway credentials, generated fresh for each run. Never reused. */
export const newCreds = () => ({
  username: "qa" + randomBytes(5).toString("hex"),
  password: randomBytes(18).toString("base64url"),
});

/** Collect uncaught page errors so every test can assert none happened. */
export const watchErrors = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
  return errors;
};

/** The wallet runs in one tab at a time. If a previous page load still holds
 * the lock, take it over so the test page is not stuck in view-only mode. */
export const takeTab = async (page: Page) => {
  const use = page.getByRole("button", { name: "Use This Tab" }).first();
  if (await use.isVisible().catch(() => false)) {
    await use.click();
    const yes = page.getByRole("button", { name: "Yes, Use This Tab" });
    if (await yes.isVisible({ timeout: 3_000 }).catch(() => false))
      await yes.click();
    await page.waitForTimeout(3_000);
  }
};

export const gotoApp = async (page: Page, path: string) => {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(6_000); // wallet SDK start-up
  await takeTab(page);
};

/** The wallet setup screen shows whenever this browser has no usable wallet
 * for the account. Nothing is created automatically any more. */
const setupScreen = (page: Page) => page.getByTestId("wallet-setup");

/** On a fresh account: create a new wallet and pass the backup check by
 * typing back the requested words. Throwaway wallets only. */
export const createWalletWithBackup = async (page: Page) => {
  const setup = setupScreen(page);
  await setup.waitFor({ state: "visible", timeout: 90_000 });
  await page.getByRole("button", { name: "Create a new wallet" }).click();
  const list = page.getByTestId("new-recovery-phrase");
  await expect(list.locator("li")).toHaveCount(12, { timeout: 30_000 });
  const words: string[] = [];
  for (let i = 1; i <= 12; i++) {
    words.push(
      (
        await list.locator(`li[data-word-index="${i}"] span`).nth(1).innerText()
      ).trim(),
    );
  }
  await page.check("input[name=backed-up]");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const inputs = page.locator("input[name^=verify-word-]");
  await expect(inputs.first()).toBeVisible();
  for (const input of await inputs.all()) {
    const n = parseInt(
      ((await input.getAttribute("name")) || "").replace("verify-word-", ""),
      10,
    );
    await input.fill(words[n - 1]);
  }
  await page.getByRole("button", { name: "Confirm and finish" }).click();
  await setup.waitFor({ state: "detached", timeout: 90_000 });
};

/** If the setup screen asks for a restore (account wallet not in this
 * browser), restore from the phrase there. Returns true when it did. */
export const restoreFromSetupScreen = async (page: Page, phrase: string) => {
  const setup = setupScreen(page);
  if (!(await setup.isVisible().catch(() => false))) return false;
  const restore = page.getByRole("button", {
    name: /Restore with recovery phrase|I have a recovery phrase/,
  });
  await restore.click();
  await page.fill("textarea[name=recovery-phrase]", phrase.trim());
  await page.getByRole("button", { name: "Restore my wallet" }).click();
  await setup.waitFor({ state: "detached", timeout: 90_000 });
  await page.waitForTimeout(25_000); // SDK sync
  return true;
};

export const register = async (page: Page, creds = newCreds()) => {
  await page.goto("/register", { waitUntil: "domcontentloaded" });
  await page.fill("input[name=username]", creds.username);
  await page.fill("#password", creds.password);
  await page.fill("#confirmPassword", creds.password);
  await page.check("#termsAcceptedCheckbox");
  await page.click("button[type=submit]");
  await page.waitForURL(new RegExp(`/${creds.username}$`), { timeout: 90_000 });
  await createWalletWithBackup(page);
  return creds;
};

export const login = async (
  page: Page,
  creds: { username: string; password: string },
) => {
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.fill("input[name=username]", creds.username);
  await page.fill("#password", creds.password);
  await page.click("button[type=submit]");
  await page.waitForURL(new RegExp(`/${creds.username}$`), { timeout: 90_000 });
};

/** Type a number on the in-app keypad (digits and "."), then press Ok. */
export const keypad = async (page: Page, value: string) => {
  const clear = page.getByRole("button", { name: "Clear", exact: true });
  if (await clear.isVisible().catch(() => false)) await clear.click();
  for (const ch of value)
    await page.getByRole("button", { name: ch, exact: true }).first().click();
  await page.getByRole("button", { name: "Ok", exact: true }).click();
};

/** Create a Lightning invoice on the Receive page for a USD amount. */
export const createInvoice = async (
  page: Page,
  username: string,
  usd: string,
) => {
  await gotoApp(page, `/${username}/receive`);
  await page.getByRole("button", { name: /Set amount/ }).click();
  await keypad(page, usd);
  await expect
    .poll(async () => (await page.content()).match(/lnbc[0-9a-z]{50,}/i)?.[0], {
      timeout: 90_000,
    })
    .toBeTruthy();
  return (await page.content()).match(/lnbc[0-9a-z]{50,}/i)![0];
};

/** Replace the browser's wallet with the one from a recovery phrase. */
/** Answer the "Confirm it's you" prompt shown before recovery phrase
 * actions. Test accounts have a password and no PIN. */
export const confirmReauth = async (
  page: Page,
  password: string,
  confirmText?: string,
) => {
  const prompt = page.getByTestId("reauth-prompt");
  await prompt.waitFor({ state: "visible", timeout: 15_000 });
  await prompt.locator("input[name=reauth-password]").fill(password);
  if (confirmText)
    await prompt.locator("input[name=reauth-confirm]").fill(confirmText);
  await prompt.getByRole("button", { name: "Confirm" }).click();
  await prompt.waitFor({ state: "detached", timeout: 30_000 });
};

export const importSeed = async (
  page: Page,
  phrase: string,
  password: string,
) => {
  await page.goto("/settings/security", { waitUntil: "domcontentloaded" });
  // A fresh browser for an existing account lands on the restore screen.
  if (
    await setupScreen(page)
      .waitFor({ state: "visible", timeout: 15_000 })
      .then(() => true)
      .catch(() => false)
  ) {
    await restoreFromSetupScreen(page, phrase);
    return;
  }
  await gotoApp(page, "/settings/security");
  await page.getByRole("button", { name: "Import from Seed Phrase" }).click();
  await page.locator("textarea[placeholder*='12 words']").fill(phrase.trim());
  await page.getByRole("button", { name: "Restore Wallet" }).click();
  await page.getByRole("button", { name: "YES, REPLACE MY WALLET" }).click();
  await confirmReauth(page, password, "I HAVE MY BACKUP");
  await page.waitForTimeout(25_000); // SDK sync
};

/** Read the wallet balance in sats from the home screen. */
export const balanceSats = async (page: Page, username: string) => {
  await gotoApp(page, `/${username}`);
  await page.getByRole("button", { name: "sats", exact: true }).first().click();
  await page.waitForTimeout(2_000);
  const text = await page.locator("body").innerText();
  const m = text.match(/([\d,]+)\s*\n?\s*sats/i) || text.match(/⚡\s*([\d,]+)/);
  return m ? parseInt(m[1].replace(/,/g, ""), 10) : NaN;
};
