import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("align header controls and keep every destination reachable", async ({ page }) => {
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    await page.goto("/id/explore/");
    const header = page.locator(".product-header");
    const menu = header.locator("summary");
    const language = header.locator("#lang-route");
    const theme = header.locator("#theme");
    const targets = await Promise.all([menu.boundingBox(), language.boundingBox(), theme.boundingBox()]);
    expect(targets.every(box => box && box.width >= 44 && box.height >= 44)).toBeTruthy();
    const centers = targets.map(box => box!.y + box!.height / 2);
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(2);
    await menu.press("Enter");
    const menuLinks = header.locator(".site-menu > div a:visible");
    await expect(menuLinks).toHaveCount(width <= 940 ? 8 : 4);
    await menuLinks.first().focus();
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test("ship both languages and production downloads", async ({ page, request }) => {
  for (const lang of ["en", "id"]) {
    const base = lang === "en" ? "/" : "/id/";
    for (const segment of ["", "explore/", "event/eclipse/", "compare/", "experiments/", "research/", "dataset/", "journal/", "about/"]) {
      const response = await page.goto(base + segment);
      expect(response?.ok()).toBeTruthy();
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      await expect(page.locator("h1")).toHaveCount(1);
    }
  }
  for (const path of ["/research/STUDY-REPORT.pdf", "/research/STUDY.ipynb", "/research/STUDY-PROTOCOL.md", "/data/extension-v1/manifest.json"]) {
    expect((await request.get(path)).ok()).toBeTruthy();
  }
});

test("filter and reset the catalog and load on-demand aligned small charts", async ({ page }) => {
  await page.goto("/explore/");
  await expect(page.locator("[data-result-count]")).toContainText("32 matching events");
  await page.getByLabel("Find an event").fill("No observation matches this");
  await expect(page.locator("[data-result-count]")).toContainText("No matching events");
  await expect(page.locator("[data-random]")).toBeDisabled();
  await page.locator("[data-clear-filters]").click();
  await page.locator("[name=category]").selectOption("gaming");
  await page.locator("[name=edition]").selectOption("id");
  await expect(page.locator("[data-catalog-card][data-event=nintendo-switch-launch]")).toBeHidden();
  await page.locator("[data-multiples]").click();
  await expect(page.locator("[data-small-charts] svg").first()).toBeVisible();
  await page.locator("[data-random]").click();
  await expect(page).toHaveURL(/\/event\/[a-z0-9-]+\/\?edition=id/);
});

test("preserve detail parameters and enforce a maximum of three comparisons", async ({ page }) => {
  await page.goto("/event/nintendo-switch-launch/?edition=id");
  await expect(page.locator("[data-chart-status]")).toContainText("No observations");
  await page.locator("[data-edition]").selectOption("en");
  await expect(page.locator("[data-plot] svg")).toBeVisible();
  await page.locator("[data-window]").selectOption("all");
  await page.locator("#lang-route").click();
  await expect(page).toHaveURL(/\/id\/event\/nintendo-switch-launch\/\?edition=en&window=all/);
  await expect(page.locator("html")).toHaveAttribute("lang", "id");
  await expect(page.locator("[data-plot] svg")).toBeVisible();
  await page.locator("[data-rows] summary").click();
  await expect(page.locator("[data-rows] tbody tr")).toHaveCount(40);
  await page.locator("[data-next]").click();
  await expect(page.locator("[data-page-description]")).toContainText("-50");
  const svg = page.waitForEvent("download");
  await page.locator("[data-export=svg]").click();
  expect((await svg).suggestedFilename()).toBe("echoes-chart.svg");
  const png = page.waitForEvent("download");
  await page.locator("[data-export=png]").click();
  expect((await png).suggestedFilename()).toBe("echoes-chart.png");
  await page.goto("/compare/?a=eclipse&b=apollo-50&c=artemis-ii-launch&d=gpt4&mode=excess");
  await expect(page.locator("[data-legend] li")).toHaveCount(3);
  await expect(page.locator("[data-share]")).not.toHaveAttribute("href", /d=gpt4/);
  await page.locator("[data-case='3']").selectOption("eclipse");
  await expect(page.locator("[data-chart-status]")).toContainText("Duplicate choices");
  await expect(page.locator("[data-legend] li")).toHaveCount(2);
  await page.locator("[data-preset-name]").fill("Regression trio");
  await page.locator("[data-save-preset]").click();
  await expect(page.locator("[data-preset-status]")).toContainText("saved");
  await page.goto("/journal/");
  await expect(page.locator("[data-presets] li")).toHaveCount(1);
  await page.locator("[data-presets] li a").click();
  await expect(page).toHaveURL(/\/compare\/\?a=/);
  await expect(page.locator("[data-case='1']")).toHaveValue("eclipse");
});

test("learn from four experiments and manage individual local results", async ({ page }) => {
  await page.goto("/experiments/");
  await expect(page.locator("[data-forecast-model] option").first()).toBeAttached();
  await page.locator("[data-guess='3']").click();
  await expect(page.locator("[data-guess-result]")).toContainText("1 day");
  await page.locator("[data-draw='4']").press("ArrowRight");
  await page.locator("[data-draw-reveal]").click();
  await expect(page.locator("[data-draw-result]")).toContainText("MAE");
  await page.locator("[data-draw-reset]").click();
  await expect(page.locator("[data-draw-table]")).toBeHidden();
  await page.locator("[data-lab-model]").selectOption("stretched");
  await page.locator("[data-lab-save]").click();
  await expect(page.locator("[data-lab-saved]")).toContainText("recorded");
  await expect(page.locator("[data-forecast-table]")).toBeHidden();
  await page.locator("[data-forecast-reveal]").click();
  await expect(page.locator("[data-forecast-result]")).toContainText("RMSE");
  await page.locator("[data-forecast-reset]").click();
  await expect(page.locator("[data-forecast-table]")).toBeHidden();
  await page.goto("/event/eclipse/");
  await expect(page.locator("[data-plot] svg")).toBeVisible();
  await page.locator("[data-bookmark]").click();
  await page.goto("/journal/");
  await expect(page.locator("[data-results] li")).toHaveCount(4);
  await expect(page.locator("[data-bookmarks] li")).toHaveCount(1);
  await page.locator("[data-results] li button").first().click();
  await expect(page.locator("[data-results] li")).toHaveCount(3);
  await page.locator("[data-clear-journal]").click();
  await expect(page.locator("[data-results] li")).toHaveCount(0);
  await expect(page.locator("[data-bookmarks] li")).toHaveCount(0);
});

test("journal recovers from invalid storage and handles quota per page", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("eoa.pilot.v1", "{");
    Storage.prototype.setItem = () => { throw new DOMException("Quota", "QuotaExceededError"); };
  });
  await page.goto("/event/eclipse/");
  await expect(page.locator("[data-plot] svg")).toBeVisible();
  await page.locator("[data-bookmark]").click();
  await expect(page.locator("[data-bookmark]")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-bookmark]")).toHaveAttribute("title", "Changes last for this page.");
  await page.locator("[data-bookmark]").click();
  await expect(page.locator("[data-bookmark]")).toHaveAttribute("aria-pressed", "false");
});

test("recover from live failure and load Unicode search with bounded series", async ({ page }) => {
  await page.route("**/api/search?**", async route => {
    const query = new URL(route.request().url()).searchParams.get("q");
    if (query === "quota") return route.fulfill({ status: 429, json: { error: "rate_limited" } });
    if (query === "outage") return route.fulfill({ status: 503, json: { error: "live_disabled" } });
    if (query === "stale") {
      await new Promise(resolve => setTimeout(resolve, 760));
      return route.fulfill({ json: { pages: ["Old result"] } }).catch(() => {});
    }
    return route.fulfill({ json: { pages: query === "empty" ? [] : ["Éclipse totale"] } });
  });
  await page.route("**/api/series?**", async route => {
    const params = new URL(route.request().url()).searchParams;
    const anchor = params.get("anchor") ?? "2024-04-08";
    if (anchor === "2024-04-08") {
      await new Promise(resolve => setTimeout(resolve, 750));
      return route.fulfill({ json: {
        edition: "en", title: "Éclipse totale", anchor, retrieved: "2024-04-09T10:00:00Z",
        source: "https://wikimedia.org/example",
        daily: [{ date: "2024-04-08", day: 0, views: 999 }, { date: "2024-04-09", day: 1, views: 999 }],
      } }).catch(() => {});
    }
    return route.fulfill({ json: {
      edition: "en", title: "Éclipse totale", anchor, retrieved: "2024-04-10T10:00:00Z",
      source: "https://wikimedia.org/example",
      daily: [{ date: "2024-04-09", day: 0, views: 0 }, { date: "2024-04-10", day: 1, views: null }],
    } });
  });
  await page.goto("/explore/");
  await page.locator("[data-live] > summary").click();
  const query = page.locator("[data-live-query]");
  const status = page.locator("[data-live-status]");
  await query.fill("quota");
  await expect(status).toContainText("live budget is busy");
  await query.fill("outage");
  await expect(status).toContainText("Live Wikimedia access is disabled");
  await expect(page.locator("[data-catalog-card]:visible")).toHaveCount(32);
  await query.fill("empty");
  await expect(status).toContainText("No title matches");
  await query.fill("stale");
  await expect(status).toContainText("Searching");
  await query.fill("Éclipse");
  await page.getByRole("button",{name:"Éclipse totale"}).click();
  await expect(page.getByText("Old result")).toHaveCount(0);
  await page.locator("[data-live-date]").fill("2024-04-08");
  await page.getByRole("button",{name:"Load daily visits"}).click();
  await page.locator("[data-live-date]").fill("2024-04-09");
  await page.getByRole("button",{name:"Load daily visits"}).click();
  await expect(page.locator("[data-live-plot] svg")).toBeVisible();
  await page.locator("[data-live-table] summary").click();
  await expect(page.locator("[data-live-table] tbody tr").first()).toContainText("2024-04-09");
  await expect(page.locator("[data-live-table] tbody tr").last()).toContainText("—");
  await expect(page.locator("[data-live-table] tbody")).not.toContainText("999");
});

test("check product pages in desktop/mobile layouts and automated accessibility", async ({ page }) => {
  const targets = ["/id/explore/", "/id/compare/", "/experiments/", "/research/", "/id/event/eclipse/"];
  for (const [index, target] of targets.entries()) {
    const width = index % 2 === 0 ? 320 : 1440;
    await page.setViewportSize({ width, height: 850 });
    await page.goto(target);
    if (index % 2 === 0) await page.locator("#theme").click();
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const scans = await new AxeBuilder({ page }).withTags(["wcag2a","wcag2aa","wcag21aa","wcag22aa"]).analyze();
    expect(scans.violations.map(v => [v.id,v.nodes.map(node => node.target)])).toEqual([]);
  }
});
