import { plural, type Locale } from "@/i18n/config";
import { ORDER_DAYS_MAX, ORDER_DAYS_MIN } from "@/lib/order/rules";
import { lengthDiscountPct, lengthTier, type Duration } from "./types";

/*
 * Orders of any length with length discounts (docs/plans/any-length-orders.md), in words: where the site states its
 * price rules (the order form, /prices, the program pages) and on the order summary. The site dictionaries' `durations`
 * hold the words.
 */

type Words = {
  anyLength: string;
  lengthRules: string;
  lengthRule: string;
  fromDayForms: readonly string[];
  lengthLine: string;
};

/** "7 дней" after "от" (fromDayForms), "7 kundan", "7 days". */
function fromDays(days: number, words: Pick<Words, "fromDayForms">, locale: Locale): string {
  return `${days} ${plural(days, words.fromDayForms, locale)}`;
}

/**
 * Where each length discount starts, shortest first: a tier whose discount is the same as the one before it (the
 * 30-day tier after the 14-day one) is left out, and so is a tier without a discount.
 */
export function lengthDiscountSteps(durations: readonly Duration[]): { days: number; pct: number }[] {
  const steps: { days: number; pct: number }[] = [];
  let previous = 0;
  for (const d of [...durations].sort((a, b) => a.days - b.days)) {
    const pct = lengthDiscountPct(durations, d.days);
    if (pct !== previous && pct > 0) steps.push({ days: d.days, pct });
    previous = pct;
  }
  return steps;
}

/**
 * Where the discount of a length starts: the first day of the run of tiers with its percent (14 for a 30-day order when
 * both 14 and 30 days take 10 % off); null without a discount.
 */
export function lengthDiscountStart(durations: readonly Duration[], days: number): number | null {
  const pct = lengthDiscountPct(durations, days);
  if (pct <= 0) return null;
  const step = lengthDiscountSteps(durations)
    .filter((s) => s.days <= days && s.pct === pct)
    .at(-1);
  return step?.days ?? lengthTier(durations, days)?.days ?? days;
}

/**
 * The length rule where prices are stated: "Any length from 1 to 60 days. Length discounts: 5% off from 7 days, 10% off
 * from 14 days." Without a discount, the first sentence only.
 */
export function lengthRulesText(durations: readonly Duration[], words: Words, locale: Locale): string {
  const any = words.anyLength.replace("{min}", String(ORDER_DAYS_MIN)).replace("{max}", String(ORDER_DAYS_MAX));
  const steps = lengthDiscountSteps(durations);
  if (steps.length === 0) return any;
  const list = steps
    .map((s) => words.lengthRule.replace("{pct}", String(s.pct)).replace("{from}", fromDays(s.days, words, locale)))
    .join(", ");
  return `${any} ${words.lengthRules.replace("{list}", list)}`;
}

/**
 * The order summary's line for a length with a discount: "Length discount, from 7 days" and its percent (5, shown
 * beside it as "−5%"); null without one. The
 * "from" is where its discount starts (the 14-day tier for a 30-day order, as both take 10 % off).
 */
export function lengthDiscountLine(
  durations: readonly Duration[],
  days: number,
  words: Pick<Words, "lengthLine" | "fromDayForms">,
  locale: Locale,
): { pct: number; text: string } | null {
  const pct = lengthDiscountPct(durations, days);
  const start = lengthDiscountStart(durations, days);
  if (pct <= 0 || start === null) return null;
  return {
    pct,
    text: words.lengthLine.replace("{from}", fromDays(start, words, locale)),
  };
}
