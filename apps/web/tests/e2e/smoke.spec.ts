import { expect, test } from "@playwright/test";

test("sign-in page renders authentication form", async ({ page }) => {
  await page.goto("/signin");
  await expect(page.getByRole("heading", { name: /Campus|SmartCampus|Sign In/i })).toBeVisible();
  await expect(page.getByLabel(/Email/i)).toBeVisible();
});

test("timetable page renders timetable shell", async ({ page }) => {
  await page.goto("/timetable");
  await expect(page.locator("body")).toContainText(/Schedule|Timetable|Sign In/i);
});

test("notes upload page renders notes workspace", async ({ page }) => {
  await page.goto("/notes");
  await expect(page.locator("body")).toContainText(/Notes|Sign In/i);
});
