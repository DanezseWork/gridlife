import { expect, test, type Page } from "@playwright/test";

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    return (
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth
    );
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

test("demo user visits every tab at 390px without console errors or overflow", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err));
  });

  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("demo@example.com");
  await page.getByLabel("Password", { exact: true }).fill("password123");
  await page.getByRole("button", { name: "Sign in" }).click();

  // 1. Today (/tasks)
  await expect(page).toHaveURL(/\/tasks/);
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Calendar/i }),
  ).toBeVisible();
  await assertNoHorizontalOverflow(page);

  // Expand calendar disclosure and collapse back
  await page.getByRole("button", { name: /Calendar/i }).click();
  await expect(page.getByRole("button", { name: "Previous month" })).toBeVisible();
  await page.getByRole("button", { name: /Calendar/i }).click();

  // 2. Habits (/habits)
  await page.getByRole("link", { name: "Habits" }).click();
  await expect(page).toHaveURL(/\/habits/);
  await expect(page.getByRole("heading", { name: "Habits" })).toBeVisible();
  await expect(page.getByRole("button", { name: "12 weeks" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Year" })).toBeVisible();
  await assertNoHorizontalOverflow(page);

  await page.getByRole("button", { name: "Year" }).click();
  await assertNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "12 weeks" }).click();

  // 3. Study (/study)
  await page.getByRole("link", { name: "Study" }).click();
  await expect(page).toHaveURL(/\/study/);
  await expect(
    page.getByRole("heading", { name: "Study", exact: true }),
  ).toBeVisible();
  await assertNoHorizontalOverflow(page);

  // 4. Finance (/finance)
  await page.getByRole("link", { name: "Finance" }).click();
  await expect(page).toHaveURL(/\/finance/);
  await expect(page.getByRole("heading", { name: "Finance" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Overview" })).toBeVisible();
  await assertNoHorizontalOverflow(page);

  await page.getByRole("tab", { name: "Activity" }).click();
  await expect(page.getByLabel("Search transactions")).toBeVisible();
  await assertNoHorizontalOverflow(page);

  await page.getByRole("tab", { name: "Plan" }).click();
  await expect(
    page.getByRole("heading", { name: "If nothing changes" }),
  ).toBeVisible();
  await assertNoHorizontalOverflow(page);

  // Open New Transaction sheet and check Amount + Repeat row
  await page.getByRole("button", { name: "Add transaction" }).click();
  await expect(
    page.getByRole("heading", { name: "New transaction" }),
  ).toBeVisible();
  await expect(page.getByLabel("Amount")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Repeat \/ schedule/i }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  // 5. Settings (/settings)
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Money/i })).toBeVisible();
  await assertNoHorizontalOverflow(page);

  await page.getByRole("button", { name: /Money/i }).click();
  await expect(page.getByRole("heading", { name: "Money" })).toBeVisible();
  await assertNoHorizontalOverflow(page);
  await page.getByRole("button", { name: "Back to Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
