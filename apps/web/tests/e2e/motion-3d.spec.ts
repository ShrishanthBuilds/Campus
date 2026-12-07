import { expect, test } from "@playwright/test";

test.describe("3D motion tiers and guardrails", () => {
  test("reduced-motion forces low tier and blocks WebGL canvas", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/signin");

    const attrs = await page.evaluate(() => ({
      perf: document.documentElement.dataset.perf,
      motion: document.documentElement.dataset.motion,
      canvases: document.querySelectorAll("canvas").length,
    }));

    expect(attrs.motion).toBe("reduce");
    expect(attrs.perf).toBe("low");
    expect(attrs.canvases).toBe(0);
  });

  test("high tier mounts at most 1 canvas on /signin and 0 on /timetable", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("sc_perf", "high");
      window.localStorage.setItem("sc_theme", "dark");
    });

    await page.goto("/signin");
    await page.waitForTimeout(800);

    const signinState = await page.evaluate(() => ({
      perf: document.documentElement.dataset.perf,
      theme: document.documentElement.dataset.theme,
      webglCanvases: document.querySelectorAll("canvas[data-webgl-scene]").length,
    }));

    expect(signinState.perf).toBe("high");
    expect(signinState.theme).toBe("dark");
    expect(signinState.webglCanvases).toBeLessThanOrEqual(1);

    await page.goto("/timetable");
    await page.waitForTimeout(500);
    const timetableWebglCanvases = await page.evaluate(
      () => document.querySelectorAll("canvas[data-webgl-scene]").length,
    );
    expect(timetableWebglCanvases).toBe(0);
  });

  test("low tier swaps 3D canvas for static CSS poster fallback", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("sc_perf", "low");
    });

    await page.goto("/signin");
    await page.waitForTimeout(400);

    const lowState = await page.evaluate(() => ({
      perf: document.documentElement.dataset.perf,
      canvases: document.querySelectorAll("canvas").length,
      cosmicBg: document.querySelectorAll(".sc-global-cosmic-bg").length,
    }));

    expect(lowState.perf).toBe("low");
    expect(lowState.canvases).toBe(0);
    expect(lowState.cosmicBg).toBeGreaterThanOrEqual(1);
  });
});
