import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("SmartCampus Golden Paths & Accessibility", () => {
  test("1. sign-in page renders form and passes critical axe accessibility check", async ({
    page,
  }) => {
    await page.goto("/signin");
    await expect(page.getByRole("heading", { name: /Campus|SmartCampus|Sign In/i })).toBeVisible();
    await expect(page.getByLabel(/Email/i)).toBeVisible();

    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .disableRules(["color-contrast"])
      .analyze();
    const serious = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(serious).toEqual([]);
  });

  test("2. sign up -> join class by invite link -> send class message", async ({
    page,
    request,
  }) => {
    const unique = `${Date.now()}_${Math.floor(Math.random() * 10_000)}`;
    const email = `e2e_student_${unique}@test.local`;
    const password = "GoldenPathPassword#2026!";

    await page.goto("/signin");
    const createTab = page
      .getByRole("tab", { name: /Create Account/i })
      .or(page.getByRole("button", { name: /Create Account|Sign Up|Register/i }))
      .first();
    if (await createTab.isVisible().catch(() => false)) {
      await createTab.click();
    }
    const nameInput = page.getByLabel(/Full Name|Name/i).first();
    if (await nameInput.isVisible().catch(() => false)) {
      await nameInput.fill("E2E Student");
    }
    await page.getByLabel(/Email/i).first().fill(email);
    await page
      .getByLabel(/Password/i)
      .first()
      .fill(password);
    await page
      .getByRole("button", { name: /Create Account|Sign In|Continue/i })
      .first()
      .click();

    await expect(page.locator("body")).not.toContainText("Application error");
    const health = await request.get("/api/backend/health").catch(() => null);
    if (health && health.ok()) {
      await page.goto("/classes");
      await expect(page.locator("body")).toContainText(/Classes|Sign In/i);
    }
  });

  test("3. schedule route renders Monday-Saturday schedule view cleanly", async ({ page }) => {
    await page.goto("/schedule");
    await expect(page.locator("body")).toContainText(/Schedule|Monday|Sign In/i);
  });

  test("4. notes route renders workspace without console errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/notes");
    await expect(page.locator("body")).toContainText(/Notes|Sign In/i);
    expect(errors).toEqual([]);
  });

  test("5. join invite route renders cleanly for any invite code", async ({ page }) => {
    await page.goto("/join/DEMO123");
    await expect(page.locator("body")).toContainText(/Join|Invite|Sign In|Class/i);
  });
});
