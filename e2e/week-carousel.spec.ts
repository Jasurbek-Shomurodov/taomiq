import type { Page } from "@playwright/test";
import ru from "../src/i18n/ru";
import { expect, test } from "./fixtures";

/**
 * The home page's week on a curve (docs/plans/menu-week-carousel.md), on the demo build: BALANCE 1800's day cards on
 * an arch, drifting by themselves, with a pause button; still under reduced motion.
 */
const tw = ru.menu.week;
const scroller = (page: Page) => page.getByRole("region", { name: tw.region });
const position = (page: Page) => scroller(page).evaluate((el) => el.scrollLeft);

async function open(page: Page) {
  await page.goto("/ru");
  await page.locator("[data-week-section]").scrollIntoViewIfNeeded();
  await expect(page.locator("[data-week-carousel][data-ready]")).toBeVisible();
}

test("week carousel: each day card names its meals and opens that day on the menu", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { name: tw.title })).toBeVisible();
  // Only one copy of the days is exposed; the others fill the loop.
  const cards = scroller(page).getByRole("link");
  expect(await cards.count()).toBeGreaterThanOrEqual(3);
  const first = cards.first();
  await expect(first).toHaveAttribute("href", /^\/ru\/menu\?program=balance&kcal=1800&day=\d+$/);
  await expect(first).toContainText(ru.slots.breakfast);
  await expect(first).toContainText(ru.slots.dinner);
  // The page itself never scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("week carousel: it drifts by itself, sits on an arch, and the pause button stops it", async ({ page }) => {
  await open(page);
  const before = await position(page);
  await expect.poll(() => position(page)).toBeGreaterThan(before + 5);
  // The arch, on a wide screen with a mouse: some card away from the middle is lowered and tilted. Phones and touch
  // screens get a straight row (data-week-flat): no card is moved, turned or faded there.
  const flat = await page.locator("[data-week-carousel]").evaluate((el) => el.hasAttribute("data-week-flat"));
  const cards = page.locator("[data-week-card]");
  if (flat) {
    const plain = await cards.evaluateAll((all) =>
      all.every((card) => {
        const style = getComputedStyle(card);
        return style.rotate === "none" && style.translate === "none" && style.opacity === "1";
      }),
    );
    expect(plain).toBe(true);
  } else {
    const bent = await cards.evaluateAll((all) =>
      all.some((card) => Math.abs(Number((card as HTMLElement).style.getPropertyValue("--d"))) > 0.3),
    );
    expect(bent).toBe(true);
  }

  await page.getByRole("button", { name: tw.pause }).click();
  const resume = page.getByRole("button", { name: tw.play });
  await expect(resume).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-week-carousel]")).toHaveAttribute("data-state", "paused");
  const stoppedAt = await position(page);
  await page.waitForTimeout(600);
  expect(await position(page)).toBe(stoppedAt);
});

test("week carousel: under reduced motion it does not move and offers no pause button", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const before = await position(page);
  await page.waitForTimeout(600);
  expect(await position(page)).toBe(before);
  await expect(page.getByRole("button", { name: tw.pause })).toBeHidden();
});

test("week carousel: a mouse pulls the row, and a pull does not open a card", async ({ page, isMobile }) => {
  test.skip(Boolean(isMobile), "a finger scrolls the row natively");
  await open(page);
  const row = page.locator("[data-week-carousel] [role=region]");
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 3;
  const startX = box.x + box.width / 2;
  await page.mouse.move(startX, y);
  await page.waitForTimeout(300); // the hover holds the drift
  const before = await position(page);
  await page.mouse.down();
  await page.mouse.move(startX - 60, y, { steps: 4 });
  await page.mouse.move(startX - 220, y, { steps: 8 });
  await expect(page.locator("[data-week-carousel]")).toHaveAttribute("data-dragging", "");
  await page.mouse.up();
  await expect(page.locator("[data-week-carousel]")).not.toHaveAttribute("data-dragging", "");
  // The row went with the pointer (one loop's jump aside), and the page did not leave for the menu.
  expect(Math.abs((await position(page)) - before)).toBeGreaterThan(150);
  await page.waitForTimeout(300);
  expect(new URL(page.url()).pathname).not.toContain("/menu");

  // A plain click on a card still opens that day.
  await page.mouse.click(startX - 220, y);
  await expect(page).toHaveURL(/\/menu\?/);
});

test("week carousel: after a click or a pull on the row the drift starts again once the mouse leaves", async ({ page, isMobile }) => {
  test.skip(Boolean(isMobile), "the mouse case");
  await open(page);
  const row = page.locator("[data-week-carousel] [role=region]");
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 3;
  const x = box.x + box.width / 2;
  // A pull leaves focus on the card under the pointer.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 200, y, { steps: 8 });
  await page.mouse.up();
  // Away from the row: it drifts again.
  await page.mouse.move(5, 5);
  const before = await position(page);
  await expect.poll(() => position(page), { timeout: 5000 }).toBeGreaterThan(before + 5);
  await expect(page.locator("[data-week-carousel]")).toHaveAttribute("data-state", "running");

  // Keyboard focus on a card still holds it.
  await row.focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("[data-week-carousel]")).toHaveAttribute("data-state", "paused");
});

test("week carousel: a person's scroll wins over the drift, is never written over, and the drift returns", async ({ page }) => {
  await open(page);
  const root = page.locator("[data-week-carousel]");
  await expect(root).toHaveAttribute("data-state", "running");
  const loop = await scroller(page).evaluate((el) => {
    const copies = el.querySelectorAll<HTMLElement>("[data-week-copy]");
    return copies[1].offsetLeft - copies[0].offsetLeft;
  });
  // A scroll that is not the drift's (a trackpad, a wheel, a finger's glide), in small steps while the row drifts:
  // every step lands, the drift steps aside, and no jump is made while the scroll is going.
  const start = await position(page);
  for (let i = 0; i < 30; i++) {
    await scroller(page).evaluate((el) => el.scrollBy(-40, 0));
    await page.waitForTimeout(20);
  }
  // 30 x 40, and not pulled forward by the drift. On a slow machine a pause between two steps counts as rest and the
  // row may already have jumped by one loop: the distance is read within a loop.
  // (The loop is as long as the demo cycle's days and may be shorter than the scroll: both are compared around it.)
  const around = (value: number) => ((value % loop) + loop) % loop;
  const off = around(start - (await position(page)) - 1200);
  expect(Math.min(off, loop - off)).toBeLessThan(50);
  await expect(root).toHaveAttribute("data-state", "paused");
  // At rest it is back among the middle copies, a whole number of loops away, and the same cards are in view.
  await page.waitForTimeout(400);
  const rested = await position(page);
  expect(Math.abs(Math.round((start - 1200 - rested) / loop) * loop - (start - 1200 - rested))).toBeLessThan(3);
  // Then the drift picks up again by itself.
  await expect(root).toHaveAttribute("data-state", "running", { timeout: 6000 });
  await expect.poll(() => position(page), { timeout: 3000 }).toBeGreaterThan(rested + 5);
});

test("week carousel: a sideways wheel over the row scrolls it one to one", async ({ page, isMobile }) => {
  test.skip(Boolean(isMobile), "a wheel belongs to a mouse or a trackpad");
  await open(page);
  const box = (await scroller(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  await page.waitForTimeout(300);
  const start = await position(page);
  for (let i = 0; i < 20; i++) {
    await page.mouse.wheel(50, 0);
    await page.waitForTimeout(20);
  }
  expect(Math.abs((await position(page)) - start - 1000)).toBeLessThan(3);
  // A vertical wheel belongs to the page: the row stays.
  const pageAt = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 120);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(pageAt);
});
