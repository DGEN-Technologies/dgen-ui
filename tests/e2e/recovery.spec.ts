import { expect } from "@playwright/test";
import {
  confirmReauth,
  gotoApp,
  importSeed,
  isFull,
  login,
  passBackupCheck,
  register,
  restoreFromSetupScreen,
  prepContext,
  test,
} from "./helpers";

// Dev site only: creates throwaway accounts with random names and passwords.
test.skip(!isFull, "creates accounts: dev only");

// The recovery phrase is on screen and typed in this file, and run artifacts
// are public, so record nothing here (no trace, video or screenshot).
test.use({ trace: "off", video: "off", screenshot: "off" });

const readPhrase = async (page, password: string) => {
  await gotoApp(page, "/settings/security");
  await page.getByRole("button", { name: "Reveal Recovery Phrase" }).click();
  await page.getByRole("button", { name: /Private Place/ }).click();
  await confirmReauth(page, password);
  await page.waitForTimeout(3_000);
  const words = [
    ...(await page.locator("body").innerText()).matchAll(
      /#\d{1,2}\s*\n\s*([a-z]+)/g,
    ),
  ].map((m) => m[1]);
  return words.slice(0, 12);
};

test("recovery phrase shows 12 words and restores on another account", async ({
  browser,
}) => {
  const a = await prepContext(await browser.newContext());
  const pa = await a.newPage();
  const credsA = await register(pa);
  await expect(pa.getByTestId("wallet-setup")).toHaveCount(0);
  await expect(
    pa
      .getByTestId("backup-banner")
      .or(pa.getByTestId("get-started-card"))
      .or(pa.getByTestId("beta-note"))
      .first(),
  ).toBeVisible();
  const words = await readPhrase(pa, credsA.password);
  expect(words).toHaveLength(12);
  await a.close();

  // Restore through Settings on a different throwaway account.
  const b = await prepContext(await browser.newContext());
  const pb = await b.newPage();
  const credsB = await register(pb);
  await importSeed(pb, words.join(" "), credsB.password);
  expect(await readPhrase(pb, credsB.password)).toEqual(words);
  await b.close();
});

// An existing account opened in a fresh browser must not get a new empty
// wallet. The restore screen is first.
test("existing account on a new device shows the restore screen", async ({
  browser,
}) => {
  const a = await prepContext(await browser.newContext());
  const pa = await a.newPage();
  const creds = await register(pa);
  const words = await readPhrase(pa, creds.password);
  expect(words).toHaveLength(12);
  await a.close();

  const b = await prepContext(await browser.newContext());
  const pb = await b.newPage();
  await login(pb, creds);
  const setup = pb.getByTestId("wallet-setup");
  await expect(setup).toBeVisible({ timeout: 30_000 });
  await expect(
    setup.getByRole("heading", { name: "Restore your wallet" }),
  ).toBeVisible();
  await restoreFromSetupScreen(pb, words.join(" "));
  await expect(setup).toHaveCount(0);
  await b.close();
});

// The words are on screen here too, so this lives in the no-recording file.
test("backup banner stays until the 12 word check is passed", async ({
  browser,
}) => {
  const ctx = await prepContext(await browser.newContext());
  const page = await ctx.newPage();
  const creds = await register(page);
  await gotoApp(page, `/${creds.username}`);
  await expect(page.getByTestId("backup-banner")).toBeVisible();
  await page.getByRole("link", { name: "Back up now" }).click();
  await confirmReauth(page, creds.password);
  await passBackupCheck(page);
  await expect(page.getByTestId("backup-status")).toContainText("Backed up");
  await gotoApp(page, `/${creds.username}`);
  await expect(page.getByTestId("backup-banner")).toHaveCount(0);
  await ctx.close();
});
