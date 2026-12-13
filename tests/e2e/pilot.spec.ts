import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const width of [320, 390, 768, 1440]) {
  test(`atlas layout at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/", "/id/", "/id/explore/", "/event/eclipse/", "/id/event/eclipse/", "/id/compare/"]) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (info.project.name === "chromium" && path !== "/id/explore/") {
        if (path.includes("/event/") || path.includes("/compare/")) {
          await expect(page.locator("[data-chart-disclosure]")).not.toHaveAttribute("open", "");
          await expect(page.locator("[data-plot] svg")).toHaveCount(0);
        }
        await page.evaluate(() => document.fonts.ready);
        const name = path.replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "") || "home";
        await page.screenshot({ path: info.outputPath(`${name}-${width}.png`) });
      }
    }
  });
}

test("scan atlas pages for automated accessibility violations", async ({ page }) => {
  for (const path of ["/id/", "/explore/", "/event/eclipse/", "/compare/"]) {
    await page.goto(path);
    const report = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(report.violations).toEqual([]);
  }
});
