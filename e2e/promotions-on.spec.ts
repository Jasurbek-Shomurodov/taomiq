import { formatSum, plural } from "../src/i18n/config";
import ru from "../src/i18n/ru";
import { dealDayLabel } from "../src/lib/data/promotions";
import { pricePerDay } from "../src/lib/data/types";
import { expect, test } from "./fixtures";

/**
 * Promotions on the site (docs/plans/promotions.md, slice 1): runs only in the `account` projects, against the local
 * Supabase mock (scripts/e2e-mock-supabase.mjs). Its one public level (BALANCE 1800, 255 000) has the production
 * length tiers of migration 0053 (2 days trial 0 %, from 7 days −5 %, from 14 days −10 %, 30 −10 %), and its
 * promotions are: the trial's 10 % for every program
 * (what migration 0045 seeds from production's trial deal), 15 % on two weeks of BALANCE only until 20 days from now,
 * 25 % on a month of LIGHT only, 50 % from tomorrow, 40 % that ended yesterday, 60 % switched off and 70 % behind a
 * code. So: the trial −10 %, two weeks −15 % with its last day, a week and a month at their regular prices. The old
 * trial_deal setting (20 %) is still in the mock's settings and must change nothing. No promotion at all is checked on
 * the demo build (e2e/promotions-off.spec.ts).
 */

const BASE = 255_000;
const t = ru.order;
const trialRegular = pricePerDay(BASE, 0);
const trialPrice = pricePerDay(BASE, 0, 10);
const twoWeeksRegular = pricePerDay(BASE, -10);
const twoWeeksPrice = pricePerDay(BASE, -10, 15);
const weekPrice = pricePerDay(BASE, -5);
const monthPrice = pricePerDay(BASE, -10);

/** The mock's last day of the two-weeks promotion: 20 days after today in Tashkent. */
function twoWeeksLastDay(): string {
  const date = new Date(Date.now() + 5 * 3_600_000);
  date.setUTCDate(date.getUTCDate() + 20);
  return date.toISOString().slice(0, 10);
}

const trialRule = ru.durations.promoRule.replace("{name}", "Скидка на пробные дни").replace("{pct}", "10");
const twoWeeksRule = () =>
  ru.durations.promoRuleUntil
    .replace("{name}", "Две недели")
    .replace("{pct}", "15")
    .replace("{until}", dealDayLabel(twoWeeksLastDay(), "ru"));

test("the prices with the promotions are the database's", () => {
  // 255 000; × 0.90 = 229 500 → 230 000. 255 000 × 0.90 = 229 500 → 230 000; × 0.85 = 195 075 → 195 000; a week
  // 255 000 × 0.95 = 242 250 → 242 000 (supabase/local-test/promotion_prices.json, checked against private.order_quote by
  // promotions.test.sql).
  expect([trialRegular, trialPrice]).toEqual([255_000, 230_000]);
  expect([twoWeeksRegular, twoWeeksPrice]).toEqual([230_000, 195_000]);
  expect(weekPrice).toBe(242_000);
});

const lengthLabel = (days: number) => `${days} ${plural(days, t.dayForms)}`;

test("order form: the trial and two weeks with their promotions, a week and a month without", async ({ page, isMobile }) => {
  await page.goto("/ru/order?program=balance&kcal=1800");

  const card = (name: RegExp) => page.locator("label").filter({ has: page.getByRole("radio", { name }) });
  const trial = card(new RegExp(`^${t.trial}`));
  const week = card(new RegExp(`^${lengthLabel(7)}`));
  // A badge comes before the length in a card's name.
  const twoWeeks = card(new RegExp(`^(−15% )?${lengthLabel(14)}`));
  const month = card(new RegExp(`^${lengthLabel(30)}`));

  await expect(trial.locator("[data-deal-badge]")).toHaveText("−10%");
  await expect(trial.locator("[data-regular-price]")).toContainText(formatSum(trialRegular));
  await expect(trial).toContainText(`${formatSum(trialPrice)} ${t.perDay}`);
  await expect(twoWeeks.locator("[data-deal-badge]")).toHaveText("−15%");
  await expect(twoWeeks.locator("[data-regular-price]")).toContainText(formatSum(twoWeeksRegular));
  await expect(twoWeeks).toContainText(`${formatSum(twoWeeksPrice)} ${t.perDay}`);
  // A week has no promotion; a month's is LIGHT's only; tomorrow's 50 %, the ended, the switched-off and the code's are
  // not applied: no other badge anywhere.
  for (const plain of [week, month]) {
    await expect(plain.locator("[data-deal-badge], [data-regular-price]")).toHaveCount(0);
  }
  await expect(week).toContainText(`${formatSum(weekPrice)} ${t.perDay}`);
  await expect(month).toContainText(`${formatSum(monthPrice)} ${t.perDay}`);
  await expect(page.locator("[data-deal-badge]")).toHaveCount(2);

  // The note under the lengths states both promotions, not "the trial costs the same as a week" (no longer true).
  const note = page.locator("#order-days-note");
  await expect(note).toContainText(trialRule);
  await expect(note).toContainText(twoWeeksRule());
  await expect(note).not.toContainText(ru.durations.trialSamePrice);
  await expect(note).not.toContainText("Месяц LIGHT");

  // A week is chosen at first: the regular price, no promotion line.
  const big = page.locator("[data-order-per-day]").filter({ visible: true });
  const small = page.locator("[data-order-total]").filter({ visible: true });
  await expect(big).toContainText(`${formatSum(weekPrice)} ${t.currency}`);
  await expect(page.locator("[data-order-promotion], [data-order-promotion-short]")).toHaveCount(0);

  // The trial: the price with its promotion, the total and the promotion's line (on phones, its percent in the bar).
  await trial.click();
  await expect(big).toContainText(`${formatSum(trialPrice)} ${t.currency}`);
  await expect(small).toContainText(`${lengthLabel(2)} · ${formatSum(trialPrice * 2)} ${t.currency}`);
  if (isMobile) {
    await expect(page.locator("[data-order-promotion-short]").filter({ visible: true })).toHaveText(" · −10%");
  } else {
    await expect(page.locator("aside [data-order-promotion]")).toHaveText("Скидка на пробные дни −10%");
  }

  // Two weeks: the other promotion.
  await twoWeeks.click();
  await expect(big).toContainText(`${formatSum(twoWeeksPrice)} ${t.currency}`);
  await expect(small).toContainText(`${lengthLabel(14)} · ${formatSum(twoWeeksPrice * 14)} ${t.currency}`);
  if (!isMobile) await expect(page.locator("aside [data-order-promotion]")).toHaveText("Две недели −15%");

  // Back to a week: the regular price again.
  await week.click();
  await expect(big).toContainText(`${formatSum(weekPrice)} ${t.currency}`);
  await expect(page.locator("[data-order-promotion], [data-order-promotion-short]").filter({ visible: true })).toHaveCount(0);
});

for (const path of ["/ru/prices", "/ru/programs/balance"]) {
  test(`${path}: the trial and two weeks have their promotions`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    // Phones: the cards; from md: the table. Either way one visible set: two badges, two struck-through prices.
    const badges = page.locator("[data-deal-badge]").filter({ visible: true });
    await expect(badges).toHaveText(["−10%", "−15%"]);
    const regular = page.locator("[data-regular-price]").filter({ visible: true });
    await expect(regular).toHaveCount(2);
    await expect(regular.first()).toContainText(formatSum(trialRegular));
    await expect(regular.last()).toContainText(formatSum(twoWeeksRegular));
    for (const price of [trialPrice, twoWeeksPrice, weekPrice, monthPrice]) {
      await expect(page.getByText(formatSum(price), { exact: true }).filter({ visible: true }).first()).toBeVisible();
    }
    if (path === "/ru/prices") {
      await expect(page.getByText(trialRule, { exact: true })).toBeVisible();
      await expect(page.getByText(twoWeeksRule(), { exact: true })).toBeVisible();
      await expect(page.getByText(ru.durations.trialSamePrice)).toHaveCount(0);
      // LIGHT is not on the site: its promotion is not stated.
      await expect(page.getByText("Месяц LIGHT")).toHaveCount(0);
    }
  });
}

test("prices page: the offers carry the price with the promotion in structured data", async ({ page }) => {
  await page.goto("/ru/prices");
  const data = await page.locator('script[type="application/ld+json"]').allTextContents();
  const text = data.join("\n");
  expect(text).toContain(`"price":${trialPrice}`);
  expect(text).toContain(`"price":${twoWeeksPrice}`);
  expect(text).toContain(`"priceValidUntil":"${twoWeeksLastDay()}"`);
});

test("home: the hero's trial line has the price with the promotion and says so; ?days=2 opens on it", async ({ page }) => {
  await page.goto("/ru");
  const offer = page.locator("[data-hero-offer]");
  const link = offer.getByRole("link");
  // The mock's one level is the cheapest: the link opens the form on it.
  await expect(link).toHaveAttribute("href", "/ru/order?program=balance&kcal=1800&days=2");
  await expect(link).toContainText(formatSum(trialPrice));
  await expect(offer.locator("[data-hero-offer-deal]")).toHaveText(ru.hero.trialDeal.replace("{pct}", "10"));
  // One quiet line: never the regular price struck through.
  await expect(offer.locator("s, del, [data-regular-price]")).toHaveCount(0);

  await link.click();
  await expect(page).toHaveURL(/\/ru\/order\?program=balance&kcal=1800&days=2$/);
  await expect(page.getByRole("radio", { name: new RegExp(`^${t.trial}`) })).toBeChecked();
  // Exactly the price the line promised.
  await expect(page.locator("[data-order-per-day]").filter({ visible: true })).toContainText(
    `${formatSum(trialPrice)} ${t.currency}`,
  );
});

test("llms.txt states the promotions and prices with them", async ({ request }) => {
  const text = await (await request.get("/llms.txt")).text();
  expect(text).toContain('Offer "Trial days deal": 10% off the price per day on 2-day orders.');
  expect(text).toContain(`Offer "Two weeks": 15% off the price per day on 14-day orders of BALANCE, until ${twoWeeksLastDay()} inclusive.`);
  expect(text).not.toContain("LIGHT month");
  expect(text).not.toContain("Coming soon");
});
