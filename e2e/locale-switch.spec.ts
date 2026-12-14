import type { Page } from "@playwright/test";
import ru from "../src/i18n/ru";
import uz from "../src/i18n/uz";
import { expect, test, watchPageProblems } from "./fixtures";

/**
 * A change of language on the customer site happens in place (docs/plans/admin-ux-pass.md, slice 7). The language
 * links lead to the same page under another /{locale}, which draws the whole page anew, header included; the visitor
 * must not notice more than the words: the address keeps its query string, the page stays where it was scrolled to and
 * never moves on the way, no skeleton replaces the menu, and the focus is on the language that was pressed. On a phone
 * the sheet with the sections stays open, and still closes afterwards (the page left behind stays in the document,
 * hidden, for the back button: its own sheet must not stay open with it).
 *
 * Role locators only: they skip that hidden page.
 */
type Seen = { skeletons: number; min: number; max: number };

/** From now on: counts the menu's skeleton being drawn and records how far the page scrolls. */
async function watch(page: Page) {
  await page.evaluate(() => {
    const seen = { skeletons: 0, min: window.scrollY, max: window.scrollY };
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    new MutationObserver(() => {
      if (document.querySelector("main [aria-busy=true]")) seen.skeletons += 1;
    }).observe(document.body, { childList: true, subtree: true });
    window.addEventListener("scroll", () => {
      seen.min = Math.min(seen.min, window.scrollY);
      seen.max = Math.max(seen.max, window.scrollY);
    });
  });
}
const seenBy = (page: Page) => page.evaluate(() => (window as unknown as { __seen: Seen }).__seen);

test("language: changing it on a scrolled menu keeps the place, the chosen day and the focus", async ({ page, baseURL }) => {
  const problems = watchPageProblems(page, baseURL!);
  await page.goto("/uz/menu?program=balance&kcal=1800&day=3");
  await page.waitForLoadState("networkidle");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(uz.menu.title);
  await expect(page.locator("main [aria-busy=true]")).toHaveCount(0);

  await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
  const before = await page.evaluate(() => Math.round(window.scrollY));
  expect(before, "the menu is long enough to scroll").toBeGreaterThan(300);
  await watch(page);

  await page.getByRole("banner").getByRole("link", { name: "Рус (Русский)" }).click();
  await expect(page).toHaveURL(`${baseURL}/ru/menu?program=balance&kcal=1800&day=3`);
  await expect(heading).toHaveText(ru.menu.title);
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page.getByRole("banner").getByRole("link", { name: "Рус (Русский)" }), "the focus stays on the switch").toBeFocused();
  await expect(page.getByRole("banner").getByRole("link", { name: "Рус (Русский)" })).toHaveAttribute("aria-current", "true");

  expect(await page.evaluate(() => Math.round(window.scrollY)), "the page stays where it was scrolled to").toBe(before);
  const seen = await seenBy(page);
  expect(Math.round(seen.min), "the page never jumped up on the way").toBe(before);
  expect(Math.round(seen.max), "the page never jumped down on the way").toBe(before);
  expect(seen.skeletons, "the menu was not replaced by its skeleton").toBe(0);

  // A page change after it is a page change again: the next page opens at its top.
  await page.goBack();
  await expect(page).toHaveURL(`${baseURL}/uz/menu?program=balance&kcal=1800&day=3`);
  await expect(heading).toHaveText(uz.menu.title);
  await page.getByRole("contentinfo").getByRole("link", { name: uz.nav.programs, exact: true }).click();
  await expect(page).toHaveURL(`${baseURL}/uz/programs`);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  expect(problems).toEqual([]);
});

test("language: on a phone the open sheet stays open, keeps the focus, and still closes", async ({ page, baseURL, isMobile }) => {
  test.skip(!isMobile, "the sheet is the phone's menu");
  const problems = watchPageProblems(page, baseURL!);
  await page.goto("/uz/prices");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => window.scrollTo({ top: 500, behavior: "instant" }));
  const before = await page.evaluate(() => Math.round(window.scrollY));
  expect(before).toBeGreaterThan(300);

  await page.getByRole("banner").getByRole("button", { name: uz.nav.sections }).click();
  await expect(page.getByRole("dialog", { name: uz.nav.sections })).toBeVisible();
  await watch(page);
  await page.getByRole("dialog", { name: uz.nav.sections }).getByRole("link", { name: "Рус (Русский)" }).click();

  // The sheet of the Russian page, open, with the pressed language focused; the page behind did not move.
  const sheet = page.getByRole("dialog", { name: ru.nav.sections });
  await expect(sheet).toBeVisible();
  await expect(page).toHaveURL(`${baseURL}/ru/prices`);
  await expect(sheet.getByRole("link", { name: "Рус (Русский)" })).toBeFocused();
  await expect(page.getByRole("banner").getByRole("button", { name: ru.nav.sections })).toHaveAttribute("aria-expanded", "true");
  expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(before);
  const seen = await seenBy(page);
  expect([Math.round(seen.min), Math.round(seen.max)], "the page never moved on the way").toEqual([before, before]);
  // Exactly one sheet is open: the one of the page left behind closed with it.
  await expect(page.locator("dialog[open]")).toHaveCount(1);

  // It closes as before, and the page scrolls again.
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).not.toBe("hidden");

  // Back: the Uzbek page, where it was, with its sheet closed.
  await page.goBack();
  await expect(page).toHaveURL(`${baseURL}/uz/prices`);
  await expect(page.getByRole("banner").getByRole("button", { name: uz.nav.sections })).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(problems).toEqual([]);
});
