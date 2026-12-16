import en from "../src/i18n/en";
import { formatSum, plural } from "../src/i18n/config";
import ru from "../src/i18n/ru";
import uz from "../src/i18n/uz";
import { demoDurations, demoPrograms } from "../src/lib/data/demo";
import { lengthDiscountLine, lengthDiscountRange, lengthDiscountRanges, lengthRulesText, rangeWords } from "../src/lib/data/length-words";
import { lengthDiscountPct, lengthMarkup, lengthTier, pricePerDay, type Duration } from "../src/lib/data/types";
import { isOrderDays, parseOrderDays } from "../src/lib/order/rules";
import { expect, test } from "./fixtures";

/**
 * Orders of any length with length discounts (docs/plans/any-length-orders.md): a length is any whole number of days
 * 1..60, priced by the range that holds it (a durations row's days..max_days, as private.length_tier_markup in
 * migration 0054; a length in no range is full price). The demo catalogue has the production ranges: the trial's 2–6
 * days at the level's price, 7–13 days 5 % off, 14–29 and 30+ days 10 % off. The order form's chips stay as quick picks
 * (the ranges' first days), "Other" takes any length.
 */

test("a length's tier, markup and discount, as the database prices it", () => {
  const tierOf = (days: number) => lengthTier(demoDurations, days)?.days ?? null;
  expect([1, 2, 6, 7, 13, 14, 29, 30, 45, 60].map(tierOf)).toEqual([null, 2, 2, 7, 7, 14, 14, 30, 30, 30]);
  expect([1, 6, 7, 13, 14, 45].map((d) => lengthMarkup(demoDurations, d))).toEqual([0, 0, -5, -5, -10, -10]);
  expect([1, 7, 13, 14, 45].map((d) => lengthDiscountPct(demoDurations, d))).toEqual([0, 5, 5, 10, 10]);
  // A 30-day order's discount is "14+ days": 14–29 and 30+ take the same 10 % and join.
  expect(lengthDiscountRanges(demoDurations)).toEqual([
    { from: 7, to: 13, pct: 5 },
    { from: 14, to: null, pct: 10 },
  ]);
  expect([6, 7, 13, 14, 30, 45].map((d) => lengthDiscountRange(demoDurations, d)?.from ?? null)).toEqual([null, 7, 7, 14, 14, 14]);
  // The owner's screenshot: BALANCE 1800 at 180 000 a day is 180 000 for up to 6 days, 171 000 from 7, 162 000 from 14.
  expect([1, 6, 7, 13, 14, 45].map((d) => pricePerDay(180_000, lengthMarkup(demoDurations, d)))).toEqual([
    180_000, 180_000, 171_000, 171_000, 162_000, 162_000,
  ]);

  expect([0, 1, 13, 60, 61, 2.5, Number.NaN].map(isOrderDays)).toEqual([false, true, true, true, false, false, false]);
  expect(["13", " 7 ", "0", "61", "2.0", "", "1e1", "abc"].map(parseOrderDays)).toEqual([13, 7, null, null, null, null, null, null]);
});

test("the length rule and the summary's line, in words", () => {
  expect(lengthRulesText(demoDurations, ru.durations, "ru")).toBe(
    "Любой срок — от 1 до 60 дней. Скидка за срок: −5% за 7–13 дней, −10% за 14+ дней.",
  );
  expect(lengthRulesText(demoDurations, en.durations, "en")).toBe(
    "Any length from 1 to 60 days. Length discounts: 5% off for 7–13 days, 10% off for 14+ days.",
  );
  // No discount at all: the first sentence only.
  expect(lengthRulesText([{ days: 2, max_days: 6, markup_pct: 0, is_trial: true }], en.durations, "en")).toBe(
    "Any length from 1 to 60 days.",
  );
  expect(lengthDiscountLine(demoDurations, 30, ru.durations, "ru")).toEqual({ pct: 10, text: "Скидка за срок 14+ дней" });
  expect(lengthDiscountLine(demoDurations, 21, ru.durations, "ru")?.text).toBe("Скидка за срок 14+ дней");
  expect(lengthDiscountLine(demoDurations, 13, ru.durations, "ru")?.text).toBe("Скидка за срок 7–13 дней");
  expect(lengthDiscountLine(demoDurations, 6, ru.durations, "ru")).toBeNull();
});

test("ranges the owner or a manager set: a gap is full price, joined ranges read as one, the words agree", () => {
  // 1–3 days 10 %, 4 days nothing (a gap), 5 days alone 5 %, 8–20 and 21+ both 12 %.
  const ranges: Duration[] = [
    { days: 1, max_days: 3, markup_pct: -10, is_trial: false },
    { days: 5, max_days: 5, markup_pct: -5, is_trial: false },
    { days: 8, max_days: 20, markup_pct: -12, is_trial: false },
    { days: 21, max_days: null, markup_pct: -12, is_trial: false },
  ];
  expect([1, 3, 4, 5, 6, 7, 8, 20, 21, 60].map((d) => lengthMarkup(ranges, d))).toEqual([-10, -10, 0, -5, 0, 0, -12, -12, -12, -12]);
  expect([1, 4, 5, 6].map((d) => lengthTier(ranges, d)?.days ?? null)).toEqual([1, null, 5, null]);
  expect([2, 4, 6].map((d) => pricePerDay(180_000, lengthMarkup(ranges, d)))).toEqual([162_000, 180_000, 180_000]);
  expect(lengthRulesText(ranges, ru.durations, "ru")).toBe(
    "Любой срок — от 1 до 60 дней. Скидка за срок: −10% за 1–3 дня, −5% за 5 дней, −12% за 8+ дней.",
  );
  expect(lengthRulesText(ranges, uz.durations, "uz")).toBe(
    "Istalgan muddat: 1 kundan 60 kungacha. Muddat chegirmasi: 1–3 kun uchun −10%, 5 kun uchun −5%, 8+ kun uchun −12%.",
  );
  expect(lengthDiscountLine(ranges, 2, en.durations, "en")).toEqual({ pct: 10, text: "Length discount, 1–3 days" });
  expect(lengthDiscountLine(ranges, 4, en.durations, "en")).toBeNull();
  // A decimal discount is written with the reader's decimal mark.
  const half: Duration[] = [{ days: 7, max_days: null, markup_pct: -12.5, is_trial: false }];
  expect(lengthRulesText(half, ru.durations, "ru")).toBe("Любой срок — от 1 до 60 дней. Скидка за срок: −12,5% за 7+ дней.");
  expect(lengthRulesText(half, en.durations, "en")).toBe("Any length from 1 to 60 days. Length discounts: 12.5% off for 7+ days.");
  // Russian agrees the noun with the last number; after "+" it is the form for many.
  expect(["1–3 дня", "2–21 день", "7–13 дней", "1+ дней", "1 день"]).toEqual([
    rangeWords(1, 3, ru.durations.dayForms, "ru"),
    rangeWords(2, 21, ru.durations.dayForms, "ru"),
    rangeWords(7, 13, ru.durations.dayForms, "ru"),
    rangeWords(1, null, ru.durations.dayForms, "ru"),
    rangeWords(1, 1, ru.durations.dayForms, "ru"),
  ]);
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
    await expect(line).toContainText("Скидка за срок 7–13 дней");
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
