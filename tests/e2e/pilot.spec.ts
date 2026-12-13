import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
  test("layout " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 810 });
    await page.goto("/");
    await expect(page.locator("#half")).toHaveText("1 day");
    await page.evaluate(() => document.fonts.ready);
    for (const mode of ["en", "id"]) {
      if (mode === "id") {
        await page.locator("#lang").click();
        await page.locator("#theme").click();
      }
      await expect(page.locator("html")).toHaveAttribute("lang", mode);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBeTruthy();
    }
  });
}
test("curves, journal and editions", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#peak")).toHaveText("491,270");
  await page.locator('button[data-days="3"]').click();
  await expect(page.locator("#reply")).toContainText("187,325");
  await page.selectOption("#topic", "gpt4");
  await expect(page.locator("#half")).toHaveText("—");
  await page.selectOption("#edition", "id");
  await expect(page.locator("#half")).toHaveText("3 days");
  await page.locator("#save").click();
  await page.reload();
  await page.locator("summary").last().click();
  await page.locator("#book button").click();
  await expect(page.locator("#topic")).toHaveValue("gpt4");
  await page.selectOption("#range", "all");
  await expect(page.locator("tbody tr")).toHaveCount(456);
  await page.locator("#scrub").press("ArrowRight");
  await expect(page.locator("#day")).toContainText("2023-03-15");
  await page.locator("#reset").click();
  await expect(page.locator("#book button")).toHaveCount(0);
});
test("touch and reduced motion", async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  await page.goto("http://127.0.0.1:4391/");
  await expect(page.locator("#peak")).toHaveText("491,270");
  const animation = await page.locator(".hero figure svg").evaluate(element => getComputedStyle(element).animationName);
  expect(animation).toBe("none");
  await page.locator("#plot").tap({ position: { x: 190, y: 60 } });
  await expect(page.locator("#scrub")).not.toHaveValue("0");
  await page.close();
});
test("automated accessibility scan", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#peak")).toHaveText("491,270");
  for (const mode of ["en", "id"]) {
    if (mode === "id") {
      await page.locator("#lang").click();
      await page.locator("#theme").click();
    }
    const scan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      scan.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    ).toEqual([]);
  }
});
