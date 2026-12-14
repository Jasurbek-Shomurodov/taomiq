import type { Locator, Page } from "@playwright/test";
import uz from "../src/i18n/uz";
import { formatSum } from "../src/i18n/config";
import { demoDurations, demoPrograms } from "../src/lib/data/demo";
import { pricePerDay } from "../src/lib/data/types";
import { expect, test } from "./fixtures";

/**
 * The customer site's motion (docs/plans/warm-wide-motion.md, slice 8), in the `phone` and `desktop` projects against
 * the demo build, motion on:
 *
 * - The order summary's prices and the calculator's kcal are rolling figures (components/motion/RollingNumber.tsx)
 *   that stand still on first paint and roll when a choice changes them; each strip stops on a whole line and draws
 *   the new figure.
 * - Program cards rise in one after another and end fully shown; on a pointer device a hovered card lifts 2 px.
 * - Under reduced motion nothing rolls.
 *
 * The admin's alignment checks for the same component are in e2e/motion.spec.ts.
 */

type Figure = { text: string; shown: string; masks: { top: number; height: number; offset: number }[]; top: number };

/** A rolling figure: its real text, the digits its strips draw now, and each mask's box and strip offset. */
function readFigure(root: Locator): Promise<Figure> {
  return root.evaluate((element) => {
    const top = element.getBoundingClientRect().top;
    const masks = Array.from(element.querySelectorAll<HTMLElement>(".rn-mask")).map((mask) => {
      const box = mask.getBoundingClientRect();
      const strip = mask.querySelector<HTMLElement>(".rn-strip")!.getBoundingClientRect();
      return { top: box.top, height: box.height, offset: strip.top - box.top };
    });
    let shown = "";
    let next = 0;
    for (const part of Array.from(element.querySelectorAll<HTMLElement>(".rn-mask, .rn-char"))) {
      if (part.classList.contains("rn-char")) shown += part.dataset.ch ?? "";
      else {
        const { height, offset } = masks[next++];
        const line = Math.round(-offset / height);
        shown += line === 0 ? "" : String(line - 1);
      }
    }
    return { text: element.querySelector(".sr-only")!.textContent ?? "", shown, masks, top };
  });
}

/**
 * The rolls running on the page now: a strip's roll-in, or its move to a new digit; not a colour change it inherits,
 * and not the 0.01 ms step the reduced-motion switch gives every change (globals.css).
 */
function runningRolls(page: Page) {
  return page.evaluate(
    () =>
      document.getAnimations().filter((animation) => {
        const effect = animation.effect as KeyframeEffect | null;
        const target = effect?.target;
        if (!(target instanceof Element && target.classList.contains("rn-strip") && animation.playState === "running")) return false;
        if (Number(effect!.getTiming().duration) <= 1) return false;
        return animation instanceof CSSTransition ? animation.transitionProperty === "transform" : true;
      }).length,
  );
}

/** Resolves when every roll on the page has ended. */
function rollsEnded(page: Page) {
  return page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => {
          const target = (animation.effect as KeyframeEffect | null)?.target;
          return target instanceof Element && target.classList.contains("rn-strip");
        })
        .map((animation) => animation.finished.catch(() => undefined)),
    ).then(() => undefined),
  );
}

function expectSettled(figure: Figure, text: string) {
  expect(figure.text).toBe(text);
  expect(figure.shown, "what is drawn is the figure").toBe(text);
  for (const mask of figure.masks) {
    expect(Math.abs(mask.top - figure.top), `"${text}": a mask's top is the figure's`).toBeLessThan(0.5);
    const lines = -mask.offset / mask.height;
    expect(Math.abs(lines - Math.round(lines)), `"${text}": the strip stops on a whole line (${lines})`).toBeLessThan(0.01);
  }
}

/** The page's scripts have taken over (a change rolls, not a reload). */
async function hydrated(page: Page, selector: string) {
  await page.waitForFunction((css) => {
    const element = document.querySelector(css);
    return element !== null && Object.keys(element).some((key) => key.startsWith("__react"));
  }, selector);
}

test("order: the price per day and the total stand still at first, then roll to a new length's prices", async ({ page }) => {
  const t = uz.order;
  const program = demoPrograms.find((p) => p.slug === "balance")!;
  const variant = program.variants[0];
  const week = demoDurations.find((d) => d.days === 7)!;
  const month = demoDurations.find((d) => d.days === 30)!;
  await page.goto("/uz/order");
  await hydrated(page, "form input[name=days]");

  const big = page.locator("[data-order-per-day]").filter({ visible: true }).locator("[data-rolling-number]");
  const total = page.locator("[data-order-total]").filter({ visible: true }).locator("[data-rolling-number]");
  const weekPrice = pricePerDay(variant.price_per_day, week.markup_pct);
  // First paint: the server's figures, final at once, nothing rolling.
  expect(await runningRolls(page), "a price rolled in on first paint").toBe(0);
  expectSettled(await readFigure(big), formatSum(weekPrice));
  expectSettled(await readFigure(total), formatSum(weekPrice * 7));

  await page.locator("label").filter({ has: page.getByRole("radio", { name: new RegExp(`^30 ${t.dayForms[0]}`) }) }).click();
  const monthPrice = pricePerDay(variant.price_per_day, month.markup_pct);
  // The new figure is there at once for the reader; the strips roll to it and stop on its digits.
  await expect(big.locator(".sr-only")).toHaveText(formatSum(monthPrice));
  expect(await runningRolls(page), "the prices roll").toBeGreaterThan(0);
  const mid = await readFigure(big);
  for (const mask of mid.masks) expect(Math.abs(mask.top - mid.top), "mid-roll: masks stay in line").toBeLessThan(0.5);
  await rollsEnded(page);
  expectSettled(await readFigure(big), formatSum(monthPrice));
  expectSettled(await readFigure(total), formatSum(monthPrice * 30));
});

test("calculator: the kcal result rolls to each new result", async ({ page }) => {
  await page.goto("/uz/calculator");
  const figure = page.locator("aside .card [data-rolling-number]").first();
  await expect(figure).toBeVisible();
  await hydrated(page, "input[type=range]");
  const before = await readFigure(figure);
  expectSettled(before, before.text);

  const slider = page.locator("input[type=range]").filter({ visible: true }).first();
  await slider.focus();
  for (let i = 0; i < 5; i++) await slider.press("ArrowRight");
  await expect(figure.locator(".sr-only")).not.toHaveText(before.text);
  await rollsEnded(page);
  const after = await readFigure(figure);
  expectSettled(after, after.text);
  expect(after.text).toMatch(/^\d[\d\s]*$/);
});

test("program cards rise in and end fully shown; a hovered card lifts on a pointer device", async ({ page, isMobile }) => {
  await page.goto("/uz/programs");
  const cards = page.locator("ul.program-row > li");
  await expect(cards.first()).toBeVisible();
  // The cards' own entrance (the list's scroll reveal never "finishes": it follows the scroll).
  await cards.evaluateAll((elements) =>
    Promise.all(elements.flatMap((element) => element.getAnimations()).map((a) => a.finished.catch(() => undefined))),
  );
  for (const card of await cards.all()) {
    expect(await card.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
  }
  if (isMobile) return;
  const card = cards.first();
  await card.hover();
  await expect.poll(() => card.evaluate((element) => getComputedStyle(element).translate)).toBe("0px -2px");
});

test("under reduced motion the order's prices change at once", async ({ page }) => {
  const t = uz.order;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/uz/order");
  await hydrated(page, "form input[name=days]");
  await page.locator("label").filter({ has: page.getByRole("radio", { name: new RegExp(`^30 ${t.dayForms[0]}`) }) }).click();
  const big = page.locator("[data-order-per-day]").filter({ visible: true }).locator("[data-rolling-number]");
  const variant = demoPrograms.find((p) => p.slug === "balance")!.variants[0];
  const month = demoDurations.find((d) => d.days === 30)!;
  await expect(big.locator(".sr-only")).toHaveText(formatSum(pricePerDay(variant.price_per_day, month.markup_pct)));
  expect(await runningRolls(page), "nothing rolls").toBe(0);
  // The switch's 0.01 ms step has passed by the next frame.
  await rollsEnded(page);
  expectSettled(await readFigure(big), formatSum(pricePerDay(variant.price_per_day, month.markup_pct)));
});
