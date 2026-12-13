import { expect, test } from "@playwright/test";

test("find an event from the bilingual home", async ({ page }) => {
  await page.goto("/id/");
  const search = page.getByRole("searchbox", { name: "Cari peristiwa" });
  await search.fill("gérhana");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/id\/explore\/\?q=/);
  const result = page.locator('[data-event="eclipse"]:visible a');
  await expect(result).toBeVisible();
  await result.click();
  await expect(page).toHaveURL(/\/id\/event\/eclipse\//);
  await expect(page.locator("[data-attention]")).not.toBeEmpty();
  await page.goBack();
  await expect(page.getByRole("searchbox")).toHaveValue("gérhana");
  await page.getByRole("searchbox").fill("tidak-ad4-hasil");
  await expect(page.getByRole("status").first()).toContainText("Tidak ada hasil");
  await page.locator("[data-clear-filters]").click();
  await expect(result).toBeVisible();
});

test("report observed editions and preserve the edition on language change", async ({ page }) => {
  await page.goto("/event/eclipse/?edition=en");
  await expect(page.locator("[data-attention]")).toHaveText(/1 day after its peak/);
  await expect(page.locator("[data-peak-date]")).toContainText(/\d{4}-\d{2}-\d{2} UTC/);
  await expect(page.locator("[data-series-source]")).toContainText("2026-12-11");
  await expect(page.locator("[data-milestones] li")).toHaveCount(3);
  await expect(page.locator("[data-plot] svg")).toHaveCount(0);
  await page.locator("[data-chart-disclosure] summary").click();
  await expect(page.locator("[data-plot] svg")).toBeVisible();
  await page.goto("/event/artemis-ii-launch/?edition=id");
  await expect(page.locator("[data-attention]")).toHaveText("The spike in views halved 6 days after its peak.");
  await page.locator("[data-alternate]").click();
  await expect(page).toHaveURL(/\/id\/event\/artemis-ii-launch\/\?edition=id/);
  await expect(page.locator("[data-attention]")).toHaveText("Lonjakan kunjungan turun separuh dalam 6 hari setelah puncak.");
});

test("compare distinct events on one edition", async ({ page }) => {
  await page.goto("/event/eclipse/?edition=en");
  await page.locator("[data-compare-link]").click();
  await expect(page.locator('[data-case="1"]')).toHaveValue("eclipse");
  await expect(page.locator('[data-case="2"]')).toHaveValue("");
  await page.locator('[data-case="2"]').selectOption("m87-image");
  await expect(page.locator("[data-sources]")).toContainText("2 days after its peak");
  await page.locator('[data-case="3"]').selectOption("eclipse");
  await expect(page.locator("[data-sources] li")).toHaveCount(2);
  await page.locator('[data-case="3"]').selectOption("webb-first-images");
  await expect(page.locator("[data-sources] li")).toHaveCount(3);
  await page.locator("[data-chart-disclosure] summary").click();
  await expect(page.locator("[data-plot] svg")).toBeVisible();
});

test("retain the answer when chart data fails and retry", async ({ page }) => {
  await page.route("**/data/astronomy-v1/series/eclipse-en.json", route => route.abort());
  await page.goto("/event/eclipse/?edition=en");
  await page.locator("[data-chart-disclosure] summary").click();
  await expect(page.locator("[data-chart-status]")).toContainText("Could not load data");
  await expect(page.locator("[data-attention]")).toContainText("1 day");
  await page.unroute("**/data/astronomy-v1/series/eclipse-en.json");
  await page.locator("[data-retry]").click();
  await expect(page.locator("[data-plot] svg")).toBeVisible();
  await expect(page.locator("[data-retry]")).toBeHidden();
});

test("expose direct navigation in a single light theme on small screens", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/id/");
  const nav = page.getByRole("navigation", { name: "Navigasi utama" });
  const explore = nav.getByRole("link", { name: "Jelajahi" });
  await expect(nav.getByRole("link")).toHaveCount(4);
  await expect(nav.locator("details, button")).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Bandingkan" })).toBeVisible();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
  await explore.focus();
  await expect(explore).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/id\/explore\//);
  await expect(explore).toHaveAttribute("aria-current", "page");
});

test("keep retired and unrelated subjects out of the public catalog", async ({ page }) => {
  await page.goto("/explore/");
  await expect(page.locator("[data-catalog-card]")).toHaveCount(5);
  await page.locator('select[name="category"]').selectOption("sky-events");
  await expect(page.locator("[data-catalog-card]:visible")).toHaveCount(1);
  await page.goto("/compare/?a=nintendo-switch-launch&b=eclipse&edition=en");
  await expect(page.locator("[data-retired-selection]")).toBeVisible();
  await expect(page.locator("[data-sources] li")).toHaveCount(1);
  await expect(page.locator("[data-sources]")).toContainText("1 day");
});


test("story answers are available before opening the chart", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => { if (request.url().includes("/series/") || request.url().includes("charts.")) requests.push(request.url()); });
  await page.goto("/event/eclipse/?edition=en");
  await expect(page.locator("[data-attention]")).toContainText("1 day");
  await expect(page.locator("[data-milestones]")).toContainText("2024-04-09");
  expect(requests).toHaveLength(0);
  await page.locator("[data-chart-disclosure] summary").click();
  await expect(page.locator("[data-plot] svg")).toBeVisible();
  expect(requests.some(url => url.includes("/series/"))).toBeTruthy();
});
