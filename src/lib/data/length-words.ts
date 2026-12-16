import { plural, type Locale } from "@/i18n/config";
import { ORDER_DAYS_MAX, ORDER_DAYS_MIN } from "@/lib/order/rules";
import { lengthDiscountPct, type Duration } from "./types";

/*
 * Orders of any length with length discounts (docs/plans/any-length-orders.md), in words: where the site states its
 * price rules (the order form, /prices, the program pages, llms.txt), on the price tables and on the order summary.
 * Since slice 3 each discount is a range of lengths ("7–13 дней", "14+ дней"), built from the durations rows, never
 * from fixed numbers. The site dictionaries' `durations` hold the words.
 */

type Words = {
  anyLength: string;
  lengthRules: string;
  lengthRule: string;
  /** plural(): "день", "дня", "дней". */
  dayForms: readonly string[];
  lengthLine: string;
};

/** A length discount's percent as written in the reader's language: "5", "12,5" (ru, uz), "12.5" (en). */
export function pctText(pct: number, locale: Locale): string {
  const text = String(pct);
  return locale === "en" ? text : text.replace(".", ",");
}

/** A length discount as the site states it: its first and last day (null: no end) and its percent. */
export type LengthDiscountRange = { from: number; to: number | null; pct: number };

/**
 * A range of lengths in words: "7–13 дней", "14+ дней", one day alone "5 дней". The noun agrees with the last number
 * ("1–3 дня", "2–21 день"); after "+" it is the form for many ("1+ дней", "14+ days", "14+ kun").
 */
export function rangeWords(from: number, to: number | null, dayForms: readonly string[], locale: Locale): string {
  if (to === null) return `${from}+ ${dayForms[2] ?? dayForms[dayForms.length - 1]}`;
  if (to === from) return `${from} ${plural(from, dayForms, locale)}`;
  return `${from}–${to} ${plural(to, dayForms, locale)}`;
}

/**
 * Each length discount, shortest first: the rows with a discount, where a row that carries on the one before it (it
 * starts the day after it ends, with the same percent: 14–29 and 30+ at 10 %) joins it ("14+ дней"). A row without
 * a discount, and a gap, start a new one.
 */
export function lengthDiscountRanges(durations: readonly Duration[]): LengthDiscountRange[] {
  const ranges: LengthDiscountRange[] = [];
  for (const d of [...durations].sort((a, b) => a.days - b.days)) {
    const markup = Number(d.markup_pct);
    const pct = markup < 0 ? -markup : 0;
    if (pct <= 0) continue;
    const last = ranges.at(-1);
    if (last && last.pct === pct && last.to !== null && last.to + 1 === d.days) {
      last.to = d.max_days;
    } else {
      ranges.push({ from: d.days, to: d.max_days, pct });
    }
  }
  return ranges;
}

/** The length discount a length gets, as a range of lengths with its percent; null without one. */
export function lengthDiscountRange(durations: readonly Duration[], days: number): LengthDiscountRange | null {
  const pct = lengthDiscountPct(durations, days);
  if (pct <= 0) return null;
  return lengthDiscountRanges(durations).find((r) => r.from <= days && (r.to === null || days <= r.to)) ?? null;
}

/**
 * The length rule where prices are stated: "Any length from 1 to 60 days. Length discounts: 5% off for 7–13 days, 10%
 * off for 14+ days." Without a discount, the first sentence only.
 */
export function lengthRulesText(durations: readonly Duration[], words: Words, locale: Locale): string {
  const any = words.anyLength.replace("{min}", String(ORDER_DAYS_MIN)).replace("{max}", String(ORDER_DAYS_MAX));
  const ranges = lengthDiscountRanges(durations);
  if (ranges.length === 0) return any;
  const list = ranges
    .map((r) =>
      words.lengthRule.replace("{pct}", pctText(r.pct, locale)).replace("{range}", rangeWords(r.from, r.to, words.dayForms, locale)),
    )
    .join(", ");
  return `${any} ${words.lengthRules.replace("{list}", list)}`;
}

/**
 * The order summary's line for a length with a discount: "Length discount, 7–13 days" and its percent (5, shown beside
 * it as "−5%"); null without one. A 30-day order's line reads "14+ days" when 14–29 and 30+ take the same 10 % off.
 */
export function lengthDiscountLine(
  durations: readonly Duration[],
  days: number,
  words: Pick<Words, "lengthLine" | "dayForms">,
  locale: Locale,
): { pct: number; text: string } | null {
  const range = lengthDiscountRange(durations, days);
  if (!range) return null;
  return { pct: range.pct, text: words.lengthLine.replace("{range}", rangeWords(range.from, range.to, words.dayForms, locale)) };
}
