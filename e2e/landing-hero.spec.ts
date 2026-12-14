import { getDictionary } from "../src/i18n";
import { formatSum, locales, plural } from "../src/i18n/config";
import ru from "../src/i18n/ru";
import { demoDurations, demoPrograms } from "../src/lib/data/demo";
import { withCycleDays } from "../src/lib/data/cycle-copy";
import { DEFAULT_CYCLE_DAYS, lowestPricePerDay, pricePerDay } from "../src/lib/data/types";
import { expect, test } from "./fixtures";

/**
 * The home hero that sells (docs/plans/landing-conversion.md, slice 1): a benefit headline, three proof chips, the
 * order button and one quiet offer line with the trial, all on a phone's first screen; the offer line and the final
 * call to action open the order form on the trial (?days=2), which an unknown length leaves at the default. Demo
 * build: no promotion, so the trial's regular price (promotions on: e2e/promotions-on.spec.ts).
 */

const trial = demoDurations.find((d) => d.is_trial)!;
const trialHref = (locale: string) => `/${locale}/order?days=${trial.days}`;
// The lowest price per day a visitor really pays for the trial: the cheapest level at the trial's markup.
const trialFrom = pricePerDay(lowestPricePerDay(demoPrograms)!, trial.markup_pct);
// That level (the first one at the lowest price): the offer line opens the order form on it.
const cheapest = demoPrograms
  .flatMap((p) => p.variants.map((v) => ({ slug: p.slug, kcal: v.kcal, price: v.price_per_day })))
  .reduce((best, v) => (v.price < best.price ? v : best));
const offerHref = (locale: string) =>
  `/${locale}/order?program=${cheapest.slug}&kcal=${cheapest.kcal}&days=${trial.days}`;

for (const locale of locales) {
  test.describe(`${locale} at 390 × 844`, () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test(`home: the h1, the chips and the order button are on the first screen`, async ({ page }) => {
      const t = getDictionary(locale);
      await page.goto(`/${locale}`);
      const hero = page.getByRole("main").locator("section").first();
      const h1 = page.getByRole("heading", { level: 1 });
      await expect(h1).toContainText(t.hero.title);
      await expect(h1).toContainText(t.hero.titleAccent);
      const chips = hero.locator("[data-hero-chips] > li");
      // The demo build has no settings: the default 30-day cycle in the menu chip.
      await expect(chips).toHaveText(t.hero.chips.map((chip) => withCycleDays(chip, DEFAULT_CYCLE_DAYS, t.menu.dayForms, locale)));
      const primary = hero.locator(".hero-cta a.btn-accent");
      await expect(primary).toHaveAttribute("href", `/${locale}/order`);

      for (const [name, target] of [["h1", h1], ["chips", hero.locator("[data-hero-chips]")], ["button", primary]] as const) {
        const box = await target.boundingBox();
        expect(box, name).not.toBeNull();
        expect(box!.y + box!.height, `${name} below the first screen`).toBeLessThanOrEqual(844);
      }
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width, "the page is wider than the screen").toBeLessThanOrEqual(390);
    });
  });

  test(`home ${locale}: the offer line and the final button open the order form on the trial`, async ({ page }) => {
    const t = getDictionary(locale);
    const days = `${trial.days} ${plural(trial.days, t.durations.dayForms)}`;
    await page.goto(`/${locale}`);

    const offer = page.locator("[data-hero-offer]");
    const link = offer.getByRole("link");
    await expect(link).toHaveAttribute("href", offerHref(locale));
    await expect(link).toHaveText(t.hero.trialOffer.replace("{days}", days).replace("{price}", formatSum(trialFrom)));
    // No deal in the demo: no deal line, and never a struck-through price.
    await expect(offer.locator("[data-hero-offer-deal]")).toHaveCount(0);
    await expect(offer.locator("s, del, [data-regular-price]")).toHaveCount(0);

    const final = page.getByRole("main").locator("section").last().locator("a.btn-accent");
    await expect(final).toHaveAttribute("href", trialHref(locale));
    await expect(final).toHaveText(t.hero.trialCta.replace("{days}", days));

    // The line's promise holds: its link opens the trial on the cheapest level, at exactly that price.
    await link.click();
    await expect(page).toHaveURL((url) => `${url.pathname}${url.search}` === offerHref(locale));
    await expect(page.getByRole("radio", { name: new RegExp(`^${t.order.trial}`) })).toBeChecked();
    await expect(page.locator("[data-order-per-day]").filter({ visible: true })).toContainText(
      `${formatSum(trialFrom)} ${t.order.currency}`,
    );
  });
}

test("order: ?days=2 opens with the trial chosen and its price in the bar; an unknown length is ignored", async ({
  page,
}) => {
  const t = ru.order;
  const variant = (demoPrograms.find((p) => p.slug === "balance") ?? demoPrograms[0]).variants[0];
  const week = demoDurations.find((d) => d.days === 7)!;
  const perDay = page.locator("[data-order-per-day]").filter({ visible: true });
  const trialRadio = page.getByRole("radio", { name: new RegExp(`^${t.trial}`) });

  await page.goto(trialHref("ru"));
  await expect(trialRadio).toBeChecked();
  await expect(perDay).toContainText(`${formatSum(pricePerDay(variant.price_per_day, trial.markup_pct))} ${t.currency}`);

  for (const query of ["?days=999", "?days=2.0", "?days="]) {
    await page.goto(`/ru/order${query}`);
    await expect(page.getByRole("radio", { name: new RegExp(`^7 ${plural(7, t.dayForms)}`) }), query).toBeChecked();
    await expect(trialRadio, query).not.toBeChecked();
    await expect(perDay).toContainText(`${formatSum(pricePerDay(variant.price_per_day, week.markup_pct))} ${t.currency}`);
  }
});
