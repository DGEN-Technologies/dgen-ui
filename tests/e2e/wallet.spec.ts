import { expect, type Page } from "@playwright/test";
import {
  createInvoice,
  gotoApp,
  isFull,
  register,
  skipBackupPrompt,
  watchErrors,
  prepContext,
  test,
} from "./helpers";

// Every main wallet screen, logged in with one fresh throwaway account.
// Dev site only. Never sends money: the send test stops at the confirm screen.
test.skip(!isFull, "creates accounts: dev only");

let page: Page;
let username = "";
let errors: string[] = [];

test.beforeAll(async ({ browser }) => {
  page = await (await prepContext(await browser.newContext())).newPage();
  errors = watchErrors(page);
  username = (await register(page)).username;
});
test.afterAll(async () => page.context().close());

test("home shows balance and unit switches", async () => {
  await gotoApp(page, `/${username}`);
  for (const name of ["Receive", "Send", "Swap", "Buy Bitcoin", "Scan"])
    await expect(page.getByRole("button", { name }).first()).toBeVisible();
  for (const unit of ["BTC", "sats"]) {
    await page.getByRole("button", { name: unit, exact: true }).first().click();
    await expect(page.locator("body")).toContainText(
      unit === "sats" ? "sats" : "BTC",
    );
  }
});

test("receive: creates a Lightning invoice", async () => {
  const invoice = await createInvoice(page, username, "1");
  expect(invoice).toMatch(/^lnbc/i);
  await expect(
    page.getByRole("button", { name: "Copy" }).first(),
  ).toBeVisible();
});

test("receive: simple view shows the Lightning address and options", async () => {
  await gotoApp(page, `/${username}/receive`);
  await skipBackupPrompt(page);
  await expect(page.getByTestId("receive-simple")).toBeVisible();
  for (const opt of [/Add amount/, /^Bitcoin address$/, /Liquid \(L-BTC/])
    await expect(page.getByRole("button", { name: opt })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("from an exchange");
  await page.getByRole("button", { name: /^Bitcoin address$/ }).click();
  await expect
    .poll(async () => /\bbc1[a-z0-9]{20,}/i.test(await page.content()), {
      timeout: 60_000,
    })
    .toBe(true);
});

test("receive: merchant mode shows the invoice flow and is remembered", async () => {
  await gotoApp(page, `/${username}/receive`);
  await skipBackupPrompt(page);
  await page.getByTestId("merchant-mode").check();
  await expect(
    page.getByRole("button", { name: /Set amount/ }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: /More deposit options/ }).click();
  for (const opt of [/Liquid Network/, /Bitcoin address/, /Lightning Address/])
    await expect(
      page
        .getByRole("button", { name: opt })
        // The header account button is also labelled "Lightning Address".
        .and(page.locator(":not(.dg-acct-btn)")),
    ).toBeVisible();
  await gotoApp(page, `/${username}/receive`);
  await expect(page.getByTestId("merchant-mode")).toBeChecked();
  await page.getByTestId("merchant-mode").uncheck();
  await expect(page.getByTestId("receive-simple")).toBeVisible();
});

test("send: reads an invoice and stops at the confirm screen", async () => {
  const invoice = await createInvoice(page, username, "1");
  await gotoApp(page, "/send");
  await page.fill("textarea[name=text]", invoice);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/\/send\/lightning\//);
  await expect(
    page.getByRole("button", { name: "Send Payment" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click(); // never pays
});

test("send: rejects nonsense input", async () => {
  await gotoApp(page, "/send");
  await page.fill("textarea[name=text]", "this-is-not-a-payment");
  await page.getByRole("button", { name: "Next" }).click();
  await page.waitForTimeout(4_000);
  await expect(page).toHaveURL(/\/send$/);
});

test("transaction history loads", async () => {
  await gotoApp(page, "/payments");
  await expect(page.getByRole("button", { name: "Date Range" })).toBeVisible();
});

test("settings: account currency saves", async () => {
  await gotoApp(page, "/settings/account");
  const sel = page.locator("select[name=currency]");
  await sel.selectOption("CAD");
  await page.getByRole("button", { name: /Save settings/ }).click();
  await page.waitForTimeout(3_000);
  await gotoApp(page, "/settings/account");
  await expect(page.locator("select[name=currency]")).toHaveValue("CAD");
});

test("settings: profile display name saves", async () => {
  await gotoApp(page, "/settings/profile");
  const name = "QA " + Date.now().toString().slice(-6);
  await page.fill("input[name=display]", name);
  await page.getByRole("button", { name: /Save settings/ }).click();
  await page.waitForTimeout(3_000);
  await gotoApp(page, "/settings/profile");
  await expect(page.locator("input[name=display]")).toHaveValue(name);
});

test("settings: lightning address page", async () => {
  await gotoApp(page, "/settings/lightning-address");
  await expect(
    page.getByText("Here you can modify your Lightning Address"),
  ).toBeVisible();
  // Either a registration form or the user's existing address is shown.
  await expect(
    page
      .getByRole("button", { name: /Register Lightning Address/ })
      .or(page.getByText(/@[a-z0-9.-]+\.[a-z]{2,}/i).first()),
  ).toBeVisible();
});

test("settings: security tools open", async () => {
  await gotoApp(page, "/settings/security");
  await page.getByRole("button", { name: "Set up 2FA" }).click();
  await expect(
    page.getByRole("button", { name: "Confirm Setup" }),
  ).toBeVisible();
  await gotoApp(page, "/settings/security");
  // Every account has a PIN now: it can be changed, not turned off.
  await page.getByRole("button", { name: "Change PIN" }).click();
  await expect(
    page.getByRole("heading", { name: "Change your PIN" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
});

test("swap: native screen loads coins with no third-party frame", async () => {
  await gotoApp(page, "/swap");
  await expect(page.getByTestId("swap-page")).toBeVisible();
  // No embedded swap provider (the support chat may still use its own frame).
  await expect(page.getByTestId("swap-page").locator("iframe")).toHaveCount(0);
  // The swap provider's name must never show. Kept in a repo variable so it
  // is not written in this public code.
  const hidden = process.env.E2E_HIDDEN_PROVIDER_NAME;
  if (hidden)
    await expect(page.locator("body")).not.toContainText(
      new RegExp(hidden, "i"),
    );
  await expect(page.getByTestId("swap-card-button")).toBeEnabled({
    timeout: 30_000,
  });
  for (const name of [
    /Swap BTC to another coin/,
    /Swap another coin into BTC/,
    /Swap 2,500\+ coins/,
  ])
    await expect(page.getByRole("button", { name })).toBeVisible();
});

test("swap: Send to DGEN Card quotes BTC to USDC on Solana and checks the address", async () => {
  await gotoApp(page, "/swap");
  await page.getByTestId("swap-card-button").click();
  await expect(
    page.getByRole("heading", { name: "Send to DGEN Card" }),
  ).toBeVisible();
  await expect(page.locator("body")).toContainText("USDC (Solana)");
  await page.getByTestId("swap-amount").fill("0.0005");
  // A live quote from the provider, or a clear reason there is none.
  await expect
    .poll(
      async () =>
        (await page.getByTestId("swap-receive").innerText()).match(/\d/) ||
        (await page.getByTestId("swap-quote-error").count()),
      { timeout: 45_000 },
    )
    .toBeTruthy();
  const quoteError = page.getByTestId("swap-quote-error");
  if (await quoteError.count()) {
    const text = await quoteError.innerText();
    test.skip(/busy/i.test(text), `swap provider busy: ${text}`);
    expect(text, "swap quote failed").not.toMatch(
      /not set up|refused|went wrong/i,
    );
  }
  const dest = page.getByTestId("swap-destination");
  await dest.fill("0xnotasolanaaddress");
  await expect(page.locator("body")).toContainText("not a valid");
  await expect(page.getByTestId("swap-continue")).toBeDisabled();
  await dest.fill("7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV");
  await expect(page.locator("body")).not.toContainText("not a valid");
});

test("swap: Private Send uses a private route and the coin picker searches", async () => {
  await gotoApp(page, "/swap");
  await page.getByTestId("swap-private-button").click();
  await expect(
    page.getByRole("heading", { name: "Private Send" }),
  ).toBeVisible();
  await page.getByTestId("swap-to-coin").click();
  await page.getByLabel("Search coin or network").fill("usdt");
  const list = page.getByTestId("coin-list");
  await expect(list).toContainText("USDT");
  await list.getByRole("button", { name: /USDT/ }).first().click();
  await expect(page.getByTestId("swap-private-toggle")).toBeChecked();
  await expect(page.getByLabel(/Recipient's USDT/)).toBeVisible();
});

test("swap: coin into BTC asks for a refund address, not a destination", async () => {
  await gotoApp(page, "/swap");
  await page
    .getByRole("button", { name: /Swap another coin into BTC/ })
    .click();
  await page.getByTestId("swap-from-coin").click();
  await page.getByLabel("Search coin or network").fill("eth");
  await page.getByTestId("coin-list").getByRole("button").first().click();
  await expect(page.getByLabel(/Refund address/)).toBeVisible();
  await expect(page.getByTestId("swap-destination")).toHaveCount(0);
});

test("pro mode is off in the logged-in wallet", async () => {
  await gotoApp(page, `/${username}`);
  await expect(page.locator("main.pro-mode")).toHaveCount(0);
  await expect(page.getByText(/pro mode/i)).toHaveCount(0);
  await gotoApp(page, "/settings/profile");
  await expect(page.getByText(/pro mode/i)).toHaveCount(0);
});

test("buy: the home Buy button is available", async () => {
  await gotoApp(page, `/${username}`);
  const buy = page.getByTestId("home-buy-bitcoin");
  await expect(buy).toBeVisible();
  await buy.click();
  await expect(
    page.getByText("Buy Bitcoin", { exact: true }).first(),
  ).toBeVisible();
});

test("scan page opens", async () => {
  const res = await page.goto("/scan");
  expect(res?.status()).toBeLessThan(400);
});

test("no uncaught errors on any wallet screen", async () => {
  expect(errors).toEqual([]);
});
