import type { Page } from "@playwright/test";
import { plural } from "../src/i18n/config";
import ru from "../src/i18n/ru";
import { withCycleDays } from "../src/lib/data/cycle-copy";
import { DEFAULT_CYCLE_DAYS } from "../src/lib/data/types";
import uz from "../src/i18n/uz";
import { expect, test } from "./fixtures";

/**
 * «Из чего готовим» on the program page (docs/plans/ingredient-catalogue-program-cards.md, slice 5), on the demo build:
 * the demo levels' ingredient lists of src/lib/data/demo.ts, worked out from the demo menu. LIGHT 1200 has four meals
 * a day (no second snack), so its list lacks what only the second snacks hold (quinoa, avocado, apples); LIGHT 1500 has
 * them. PROTEIN 2500 has no list, so it has no chip. The section's absence without any data is checked on the account
 * build, whose program has none (e2e/program-ingredients-empty.spec.ts).
 */
const ti = ru.ingredients;
const tab = (page: Page, kcal: number) => page.getByRole("tab", { name: `${kcal} ${ru.programs.kcal}` });
const panel = (page: Page) => page.getByRole("tabpanel");
const cards = (page: Page) => panel(page).getByRole("listitem");
// The demo build has no settings: the default 30-day cycle.
const countLine = (n: number) =>
  withCycleDays(ti.count.replace("{n}", String(n)).replace("{products}", plural(n, ti.productForms)), DEFAULT_CYCLE_DAYS, ru.menu.dayForms, "ru");

async function expectCountMatchesCards(page: Page) {
  const n = await cards(page).count();
  expect(n).toBeGreaterThan(10);
  await expect(panel(page).getByText(countLine(n), { exact: true })).toBeVisible();
}

test("the program page shows the first level's ingredients, and a chip swaps them", async ({ page }) => {
  await page.goto("/ru/programs/light");
  const section = page.getByRole("region", { name: ti.title });
  await expect(section.getByRole("heading", { level: 2, name: ti.title })).toBeVisible();
  await expect(section.getByRole("tablist", { name: ru.programs.levels }).getByRole("tab")).toHaveCount(2);
  await expect(tab(page, 1200)).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, 1500)).toHaveAttribute("aria-selected", "false");

  // One panel at a time, its cards grouped by category, the most used first in each.
  await expect(panel(page)).toHaveCount(1);
  await expect(panel(page).getByRole("heading", { level: 3, name: "Крупы, мука и бобовые" })).toBeVisible();
  await expect(cards(page).filter({ hasText: "Куриное филе" })).toBeVisible();
  await expect(cards(page).filter({ hasText: "Киноа" })).toHaveCount(0);
  await expectCountMatchesCards(page);
  const lightCount = await cards(page).count();

  await tab(page, 1500).click();
  await expect(tab(page, 1500)).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/[?&]kcal=1500/);
  await expect(cards(page).filter({ hasText: "Киноа" })).toBeVisible();
  await expect(cards(page)).not.toHaveCount(lightCount);
  await expectCountMatchesCards(page);

  // The ARIA tabs keys: the arrows move between chips and show their list at once.
  await tab(page, 1500).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(tab(page, 1200)).toBeFocused();
  await expect(tab(page, 1200)).toHaveAttribute("aria-selected", "true");
  await expect(cards(page).filter({ hasText: "Киноа" })).toHaveCount(0);
  await page.keyboard.press("End");
  await expect(tab(page, 1500)).toHaveAttribute("aria-selected", "true");
});

test("a card shows its product's picture, and keeps the line icon when no picture fits", async ({ page, request }) => {
  await page.goto("/ru/programs/light?kcal=1500");
  const card = (name: string) => cards(page).filter({ hasText: name });

  // A mapped product: its picture, served, and no icon.
  const tomato = card("Помидоры").locator("img");
  await expect(tomato).toHaveAttribute("src", "/ingredients/tomato.webp");
  await expect(tomato).toHaveAttribute("alt", "");
  await expect(card("Помидоры").locator("svg")).toHaveCount(0);
  await expect(card("Помидоры")).toHaveText("Помидоры");

  // Tahini: no picture fits (src/lib/ingredient-images.ts), so the line icon stays.
  await expect(card("Тахини").locator("[data-ingredient-icon] svg")).toHaveCount(1);
  await expect(card("Тахини").locator("img")).toHaveCount(0);

  // Every card has exactly one of the two, and every picture on the page is served.
  const n = await cards(page).count();
  await expect(panel(page).locator("li [data-ingredient-picture], li [data-ingredient-icon]")).toHaveCount(n);
  const sources = new Set(
    await panel(page).locator("li img").evaluateAll((imgs) => imgs.map((img) => img.getAttribute("src") ?? "")),
  );
  expect(sources.size).toBeGreaterThan(10);
  for (const src of sources) {
    expect(src).toMatch(/^\/ingredients\/[a-z-]+\.webp$/);
    expect((await request.get(src)).status(), src).toBe(200);
  }
});

test("?kcal= preselects a level", async ({ page }) => {
  await page.goto("/ru/programs/light?kcal=1500");
  await expect(tab(page, 1500)).toHaveAttribute("aria-selected", "true");
  await expect(cards(page).filter({ hasText: "Киноа" })).toBeVisible();

  // A level the program does not have falls back to the first.
  await page.goto("/ru/programs/light?kcal=9999");
  await expect(tab(page, 1200)).toHaveAttribute("aria-selected", "true");
});

test("a level without a list has no chip", async ({ page }) => {
  await page.goto("/ru/programs/protein");
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(tab(page, 2000)).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, 2500)).toHaveCount(0);
});

test("the section speaks Uzbek too, and never shows a price or a weight", async ({ page }) => {
  await page.goto("/uz/programs/balance");
  const section = page.getByRole("region", { name: uz.ingredients.title });
  await expect(section).toBeVisible();
  await expect(section.getByRole("tabpanel").getByRole("listitem").filter({ hasText: "Tovuq filesi" })).toBeVisible();
  const text = (await section.innerText()).toLowerCase();
  expect(text).not.toMatch(/soʻm|so'm|\d+\s?(g|kg|ml)\b/);
});

test("with reduced motion every card is simply there", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/ru/programs/balance");
  const last = cards(page).last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toHaveCSS("opacity", "1");
  await expect(cards(page).first()).toHaveCSS("opacity", "1");
});

test.describe("at 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the cards wrap two to a row and nothing scrolls sideways", async ({ page }) => {
    await page.goto("/ru/programs/light?kcal=1500");
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole("region", { name: ti.title }).scrollIntoViewIfNeeded();

    const layout = await page.evaluate(() => {
      const items = Array.from(document.querySelectorAll<HTMLElement>('[role="tabpanel"]:not([hidden]) li'));
      const boxes = items.map((item) => item.getBoundingClientRect());
      return {
        scrollWidth: document.documentElement.scrollWidth,
        right: Math.max(...boxes.map((box) => box.right)),
        left: Math.min(...boxes.map((box) => box.left)),
        // The first group's first two cards sit on one row.
        sameRow: Math.abs(boxes[0].top - boxes[1].top) < 1,
        // No name is wider than its card.
        clipped: items.filter((item) => item.scrollWidth > item.clientWidth + 1).map((item) => item.textContent),
      };
    });
    expect(layout.scrollWidth, "the page is wider than the screen").toBeLessThanOrEqual(390);
    expect(layout.left).toBeGreaterThanOrEqual(0);
    expect(layout.right).toBeLessThanOrEqual(390);
    expect(layout.sameRow, "two cards per row").toBe(true);
    expect(layout.clipped, "names wider than their card").toEqual([]);
  });
});
