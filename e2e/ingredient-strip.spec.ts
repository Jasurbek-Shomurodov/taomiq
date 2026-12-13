import type { Page } from "@playwright/test";
import ru from "../src/i18n/ru";
import { expect, test } from "./fixtures";

/**
 * The ingredient strip on /menu and /order (docs/plans/ingredient-catalogue-program-cards.md, slice 6), on the demo
 * build: the chosen level's twelve most used products and a link to the full list on the program page. The demo's
 * PROTEIN 2500 has no list (src/lib/data/demo.ts), so it has no strip. LIGHT 1500 serves quinoa on its second snack;
 * LIGHT 1200 (four meals) never does.
 */
const ti = ru.ingredients;
const strip = (page: Page) => page.locator("[data-ingredient-strip]").filter({ visible: true });
const stripCards = (page: Page) => strip(page).getByRole("listitem");
const allLink = (page: Page) => strip(page).getByRole("link", { name: new RegExp(`^${ti.stripAll}`) });

/** The order form's radios are visually hidden inside a card-like label: tap the card, as a visitor would. */
async function choose(page: Page, name: string | RegExp) {
  const radio = page.getByRole("radio", { name });
  await page.locator("label").filter({ has: radio }).click();
  await expect(radio).toBeChecked();
}

test("menu: the chosen level's strip links to its list on the program page", async ({ page }) => {
  await page.goto("/ru/menu?program=light&kcal=1500&day=1");
  await expect(strip(page)).toHaveCount(1);
  await expect(strip(page).getByText(ti.title, { exact: true })).toBeVisible();
  await expect(stripCards(page)).toHaveCount(12);
  await expect(strip(page).getByRole("region", { name: ti.stripRegion.replace("{level}", "LIGHT 1500 ккал") })).toBeVisible();
  await expect(allLink(page)).toHaveAttribute("href", "/ru/programs/light?kcal=1500#ingredients");

  await allLink(page).click();
  await expect(page).toHaveURL(/\/ru\/programs\/light\?kcal=1500#ingredients$/);
  await expect(page.getByRole("tab", { name: "1500 ккал" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { level: 2, name: ti.title })).toBeInViewport();
});

test("a product with a picture shows it in its chip, and the file is served", async ({ page, request }) => {
  await page.goto("/ru/menu?program=light&kcal=1500&day=1");
  await expect(stripCards(page)).toHaveCount(12);
  // Every chip of the demo's top twelve has a picture (src/lib/ingredient-images.ts): no line icon left.
  await expect(strip(page).locator("[data-ingredient-picture] img")).toHaveCount(12);
  await expect(strip(page).locator("[data-ingredient-icon]")).toHaveCount(0);

  const chicken = stripCards(page).filter({ hasText: "Куриное филе" }).locator("img");
  await expect(chicken).toHaveAttribute("src", "/ingredients/poultry.webp");
  await expect(chicken).toHaveAttribute("alt", "");
  await expect(chicken).toHaveAttribute("loading", "lazy");
  // The picture is decoration: the chip says the name alone.
  await expect(stripCards(page).filter({ hasText: "Куриное филе" })).toHaveText("Куриное филе");
  const response = await request.get("/ingredients/poultry.webp");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/webp");

  await chicken.scrollIntoViewIfNeeded();
  await expect.poll(() => chicken.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(128);
});

test("menu: a level without a list has no strip", async ({ page }) => {
  await page.goto("/ru/menu?program=protein&kcal=2500&day=1");
  await expect(page.getByRole("heading", { level: 2, name: /PROTEIN \/ 2500/ })).toBeVisible();
  await expect(page.locator("[data-ingredient-strip]")).toHaveCount(0);
});

test("order: the strip follows the chosen level, and leaves for a level without a list", async ({ page }) => {
  await page.goto("/ru/order?program=light&kcal=1500");
  await expect(stripCards(page)).toHaveCount(12);
  await expect(allLink(page)).toHaveAttribute("href", "/ru/programs/light?kcal=1500#ingredients");

  await choose(page, /^1200/);
  await expect(allLink(page)).toHaveAttribute("href", "/ru/programs/light?kcal=1200#ingredients");
  await expect(stripCards(page).filter({ hasText: "Киноа" })).toHaveCount(0);

  await choose(page, /^PROTEIN/);
  await expect(allLink(page)).toHaveAttribute("href", "/ru/programs/protein?kcal=2000#ingredients");
  await choose(page, /^2500/);
  await expect(page.locator("[data-ingredient-strip]")).toHaveCount(0);
});

test.describe("at 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const route of ["/ru/menu?program=light&kcal=1500&day=1", "/ru/order?program=light&kcal=1500"]) {
    test(`${route}: the strip scrolls inside itself, never the page`, async ({ page }) => {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => document.fonts.ready);
      const row = strip(page).getByRole("region");
      await row.scrollIntoViewIfNeeded();

      const layout = await row.evaluate((el) => ({
        page: document.documentElement.scrollWidth,
        box: el.getBoundingClientRect().right,
        scrolls: el.scrollWidth > el.clientWidth,
      }));
      expect(layout.page, "the page is wider than the screen").toBeLessThanOrEqual(390);
      expect(layout.box).toBeLessThanOrEqual(390);
      expect(layout.scrolls, "twelve cards are wider than a phone: the row scrolls").toBe(true);

      // The row is a keyboard stop, and the arrow keys scroll it.
      await row.focus();
      await expect(row).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    });
  }
});
