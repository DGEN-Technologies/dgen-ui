import { expect } from "@playwright/test";
import { gotoApp, isFull, login, register, watchErrors, test } from "./helpers";

// Dev site only: creates throwaway accounts with random names and passwords.
test.skip(!isFull, "creates accounts: dev only");

test("register, log out, log back in", async ({ page }) => {
  const errors = watchErrors(page);
  const creds = await register(page);
  await expect(page.getByText(creds.username).first()).toBeVisible();
  await page.goto("/logout");
  await page.waitForTimeout(4_000);
  await expect(page).not.toHaveURL(new RegExp(`/${creds.username}$`));
  await login(page, creds);
  await expect(page.getByText(creds.username).first()).toBeVisible();
  expect(errors).toEqual([]);
});
