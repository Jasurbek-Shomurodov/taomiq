import en from "../src/i18n/en";
import { formatSum, plural } from "../src/i18n/config";
import ru from "../src/i18n/ru";
import { demoDurations, demoPrograms } from "../src/lib/data/demo";
import { lengthDiscountLine, lengthDiscountStart, lengthRulesText } from "../src/lib/data/length-words";
import { lengthDiscountPct, lengthMarkup, lengthTier, pricePerDay } from "../src/lib/data/types";
import { isOrderDays, parseOrderDays } from "../src/lib/order/rules";
import { expect, test } from "./fixtures";

/**
 * Orders of any length with length discounts (docs/plans/any-length-orders.md): a length is any whole number of days
 * 1..60, priced by its tier (the durations row with the greatest days not above it, as private.length_tier_markup in
 * migration 0053). The demo catalogue has the production tiers: the 2-day trial at the level's price, 5 % off from 7
 * days, 10 % off from 14 (and 30). The order form's chips stay as quick picks, "Other" takes any length.
 */

test("a length's tier, markup and discount, as the database prices it", () => {
  const tierOf = (days: number) => lengthTier(demoDurations, days)?.days ?? null;
  expect([1, 2, 6, 7, 13, 14, 29, 30, 45, 60].map(tierOf)).toEqual([null, 2, 2, 7, 7, 14, 14, 30, 30, 30]);
  expect([1, 6, 7, 13, 14, 45].map((d) => lengthMarkup(demoDurations, d))).toEqual([0, 0, -5, -5, -10, -10]);
  expect([1, 7, 13, 14, 45].map((d) => lengthDiscountPct(demoDurations, d))).toEqual([0, 5, 5, 10, 10]);
  // A 30-day order's discount starts at 14 days (the 30-day tier repeats it).
  expect([6, 7, 13, 14, 30, 45].map((d) => lengthDiscountStart(demoDurations, d))).toEqual([null, 7, 7, 14, 14, 14]);
  // The owner's screenshot: BALANCE 1800 at 180 000 a day is 180 000 for up to 6 days, 171 000 from 7, 162 000 from 14.
  expect([1, 6, 7, 13, 14, 45].map((d) => pricePerDay(180_000, lengthMarkup(demoDurations, d)))).toEqual([
    180_000, 180_000, 171_000, 171_000, 162_000, 162_000,
  ]);

  expect([0, 1, 13, 60, 61, 2.5, Number.NaN].map(isOrderDays)).toEqual([false, true, true, true, false, false, false]);
  expect(["13", " 7 ", "0", "61", "2.0", "", "1e1", "abc"].map(parseOrderDays)).toEqual([13, 7, null, null, null, null, null, null]);
});

test("the length rule and the summary's line, in words", () => {
  expect(lengthRulesText(demoDurations, ru.durations, "ru")).toBe(
    "Любой срок — от 1 до 60 дней. Скидка за срок: −5% от 7 дней, −10% от 14 дней.",
  );
  expect(lengthRulesText(demoDurations, en.durations, "en")).toBe(
    "Any length from 1 to 60 days. Length discounts: 5% off from 7 days, 10% off from 14 days.",
  );
  // No discount at all: the first sentence only.
  expect(lengthRulesText([{ days: 2, markup_pct: 0, is_trial: true }], en.durations, "en")).toBe(
    "Any length from 1 to 60 days.",
  );
  expect(lengthDiscountLine(demoDurations, 30, ru.durations, "ru")).toEqual({ pct: 10, text: "Скидка за срок от 14 дней" });
  expect(lengthDiscountLine(demoDurations, 21, ru.durations, "ru")?.text).toBe("Скидка за срок от 14 дней");
  expect(lengthDiscountLine(demoDurations, 6, ru.durations, "ru")).toBeNull();
});

test("order form: ?days=13 opens Other with 13 days at the week's discount; the stepper and the chips follow", async ({
  page,
  isMobile,
}) => {
  const t = ru.order;
  const variant = demoPrograms.find((p) => p.slug === "balance")!.variants[0];
  const big = page.locator("[data-order-per-day]").filter({ visible: true });
  const small = page.locator("[data-order-total]").filter({ visible: true });
  const field = page.locator("#order-days-input");
  const other = page.getByRole("radio", { name: new RegExp(`^${t.otherDays}`) });
  const daysLabel = (n: number) => `${n} ${plural(n, t.dayForms, "ru")}`;

  await page.goto("/ru/order?days=13");
  await expect(other).toBeChecked();
  // The radio carries the typed length, so the form sends it as days.
  await expect(other).toHaveAttribute("value", "13");
  await expect(field).toHaveValue("13");
  const week = pricePerDay(variant.price_per_day, -5);
  await expect(big).toContainText(`${formatSum(week)} ${t.currency}`);
  await expect(small).toContainText(`${daysLabel(13)} · ${formatSum(week * 13)} ${t.currency}`);
  if (!isMobile) {
    const line = page.locator("aside [data-order-length-discount]");
    await expect(line).toContainText("Скидка за срок от 7 дней");
    await expect(line).toContainText("−5%");
    // The level's price before the discount, as the price pages show it.
    const base = page.locator("aside dl").filter({ hasText: ru.durations.basePrice });
    await expect(base).toContainText(`${formatSum(variant.price_per_day)} ${t.currency}`);
  }

  // + makes it 14: the 14-day tier's 10 %. The 14-day chip stays unchosen: Other holds the length.
  await page.getByRole("button", { name: t.daysMore }).click();
  await expect(field).toHaveValue("14");
  const twoWeeks = pricePerDay(variant.price_per_day, -10);
  await expect(big).toContainText(`${formatSum(twoWeeks)} ${t.currency}`);

  // Typed: 5 days is under a week, the level's price; letters never get in.
  await field.fill("5x");
  await expect(field).toHaveValue("5");
  await expect(big).toContainText(`${formatSum(variant.price_per_day)} ${t.currency}`);
  await expect(page.locator("[data-order-length-discount]")).toHaveCount(0);

  // Empty: no length yet, so no total; the form names the length when it checks.
  await field.fill("");
  await expect(small).toContainText("—");

  // A chip: the field goes, the chip's length is the order's.
  await page.locator("label").filter({ has: page.getByRole("radio", { name: new RegExp(`^${daysLabel(30)}`) }) }).click();
  await expect(field).toHaveCount(0);
  await expect(other).not.toBeChecked();
  await expect(small).toContainText(`${daysLabel(30)} · ${formatSum(twoWeeks * 30)} ${t.currency}`);
});

test("order form: the note under the lengths states any length and the length discounts", async ({ page }) => {
  await page.goto("/en/order");
  await expect(page.locator("#order-days-note")).toContainText(lengthRulesText(demoDurations, en.durations, "en"));
});
