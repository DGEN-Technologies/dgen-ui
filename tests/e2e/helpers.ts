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

/** A random 6-digit PIN. */
export const newPin = () =>
  String(100000 + (randomBytes(4).readUInt32BE(0) % 900000));

/** Throwaway credentials, generated fresh for each run. Never reused. */
export const newCreds = () => ({
  username: "qa" + randomBytes(5).toString("hex"),
  password: randomBytes(18).toString("base64url"),
  pin: newPin(),
});

type Creds = {
  username: string;
  password: string;
  pin?: string;
  pinUnknown?: boolean;
};

/** The PIN and password each test page is signed in with. */
const pageCreds = new WeakMap<Page, Creds>();
export const pinFor = (page: Page) => pageCreds.get(page)?.pin;

/**
 * The wallet asks for the PIN every time it opens (server-assisted unlock).
 * Answers whichever PIN screen is shown: "Set a PIN" for accounts without
 * one, "Enter your PIN" otherwise. An account whose PIN this run does not
 * know (an existing test wallet) gets a new one through "Forgot PIN?" with
 * its password. Returns true when a PIN screen was answered.
 */
export const unlockIfAsked = async (page: Page, timeout = 20_000) => {
  const gate = page.getByTestId("wallet-unlock");
  const shown = await gate
    .waitFor({ state: "visible", timeout })
    .then(() => true)
    .catch(() => false);
  if (!shown) return false;
  const creds = pageCreds.get(page);
  if (!creds) throw new Error("PIN screen shown but no test credentials set");

  if (
    await page
      .getByTestId("create-pin")
      .isVisible()
      .catch(() => false)
  ) {
    creds.pin ||= newPin();
    await page.getByTestId("create-pin").fill(creds.pin);
    await page.getByTestId("create-pin-confirm").fill(creds.pin);
    await page.getByTestId("create-pin-submit").click();
  } else if (creds.pin && !creds.pinUnknown) {
    await page.getByTestId("unlock-pin").fill(creds.pin);
  } else {
    creds.pin = newPin();
    await page.getByTestId("forgot-pin").click();
    await page.getByTestId("forgot-password").fill(creds.password);
    await page.getByTestId("forgot-new-pin").fill(creds.pin);
    await page.getByTestId("forgot-new-pin-confirm").fill(creds.pin);
    await page.getByTestId("forgot-submit").click();
  }
  creds.pinUnknown = false;
  await gate.waitFor({ state: "detached", timeout: 30_000 });
  return true;
};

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
  await unlockIfAsked(page, 8_000);
  await page.waitForTimeout(6_000); // wallet SDK start-up
  await takeTab(page);
  await unlockIfAsked(page, 1_000);
};

/** The wallet setup screen shows when this browser has no usable wallet
 * and the account was not just registered (new sign-ups create a wallet
 * on their own and land on the home screen). */
const setupScreen = (page: Page) => page.getByTestId("wallet-setup");

/** On a fresh account: wait for the wallet to be ready on the home screen.
 * New registrations create a wallet automatically. If the setup screen
 * still appears, create a wallet from there. Throwaway wallets only. */
export const createWallet = async (page: Page) => {
  const setup = setupScreen(page);
  const home = page
    .getByTestId("get-started-card")
    .or(page.getByTestId("backup-banner"))
    .or(page.getByTestId("beta-note"));
  const setupVisible = await setup
    .waitFor({ state: "visible", timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  if (setupVisible) {
    // New sign-ups auto-create and only show this dialog while that runs.
    const creating = setup.getByText("Creating your Bitcoin wallet");
    const createInstead = page.getByRole("button", {
      name: "Create a new wallet instead",
    });
    const create = page.getByRole("button", {
      name: "Create a new wallet",
      exact: true,
    });
    if (await creating.isVisible().catch(() => false)) {
      // Wait for auto-create to finish. Do not click anything.
    } else if (await createInstead.isVisible().catch(() => false)) {
      await createInstead.click();
      await page
        .locator("input[name=start-over-confirm]")
        .fill("START A NEW WALLET");
      await page.getByRole("button", { name: "Start a new wallet" }).click();
    } else if (await create.isVisible().catch(() => false)) {
      await create.click();
    }
    await setup.waitFor({ state: "detached", timeout: 90_000 });
  }
  await home.first().waitFor({ state: "visible", timeout: 60_000 });
};

/** Pass the backup check (show the 12 words, tick, type back 3 of them) on
 * the wallet setup screen when it is showing them. Throwaway wallets only. */
export const passBackupCheck = async (page: Page) => {
  const setup = setupScreen(page);
  await setup.waitFor({ state: "visible", timeout: 30_000 });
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
  await setup.waitFor({ state: "detached", timeout: 30_000 });
};

/** The Receive screen asks for a backup before money first comes in.
 * Choose "Do it later" (it then stays away for this browser session). */
export const skipBackupPrompt = async (page: Page) => {
  const prompt = page.getByTestId("backup-prompt");
  if (
    await prompt
      .waitFor({ state: "visible", timeout: 3_000 })
      .then(() => true)
      .catch(() => false)
  ) {
    await prompt.getByRole("button", { name: "Do it later" }).click();
    await prompt.waitFor({ state: "detached", timeout: 5_000 });
  }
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
  await unlockIfAsked(page);
  await page.waitForTimeout(25_000); // SDK sync
  return true;
};

export const register = async (page: Page, creds: Creds = newCreds()) => {
  pageCreds.set(page, creds);
  await page.goto("/register", { waitUntil: "domcontentloaded" });
  await page.fill("input[name=username]", creds.username);
  await page.fill("#password", creds.password);
  await page.fill("#confirmPassword", creds.password);
  await page.check("#termsAcceptedCheckbox");
  await page.click("button[type=submit]");
  await page.waitForURL(new RegExp(`/${creds.username}$`), { timeout: 90_000 });
  // New accounts set their PIN before the wallet opens.
  await unlockIfAsked(page, 60_000);
  await createWallet(page);
  return creds;
};

export const login = async (page: Page, creds: Creds) => {
  // Accounts this run did not create may have a PIN it does not know.
  if (!pageCreds.has(page)) {
    const known = { ...creds };
    if (!known.pin) known.pinUnknown = true;
    pageCreds.set(page, known);
  }
  // Wait for the page to finish loading: typing before it is ready can be
  // wiped when the form takes over, which sends an empty password.
  await page.goto("/login", { waitUntil: "load" });
  await page.waitForTimeout(1_500);
  await page.fill("input[name=username]", creds.username);
  await page.fill("#password", creds.password);
  await page.click("button[type=submit]");
  await page.waitForURL(new RegExp(`/${creds.username}$`), { timeout: 90_000 });
  await unlockIfAsked(page, 60_000);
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
  await skipBackupPrompt(page);
  // "Add amount" on the simple view, "Set amount" in merchant mode.
  await page
    .getByRole("button", { name: /Add amount|Set amount/ })
    .first()
    .click();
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
 * actions. Every account has a PIN now, so it asks for the PIN; the
 * password is used if a password field is shown instead. */
export const confirmReauth = async (
  page: Page,
  password: string,
  confirmText?: string,
) => {
  const prompt = page.getByTestId("reauth-prompt");
  await prompt.waitFor({ state: "visible", timeout: 15_000 });
  const pwd = prompt.locator("input[name=reauth-password]");
  if (await pwd.isVisible().catch(() => false)) {
    await pwd.fill(password);
  } else {
    const pin = pinFor(page);
    if (!pin) throw new Error("No PIN known for this test page");
    await prompt.locator("input[placeholder='_ _ _ _ _ _']").fill(pin);
  }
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
  await page
    .getByRole("button", { name: "Restore wallet from recovery phrase" })
    .click();
  await page.locator("textarea#restore-mnemonic").fill(phrase.trim());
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
