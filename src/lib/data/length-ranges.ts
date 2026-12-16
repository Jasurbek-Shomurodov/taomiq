import { ORDER_DAYS_MAX, ORDER_DAYS_MIN } from "@/lib/order/rules";
import type { Duration } from "./types";

/*
 * The length discounts card's list (docs/plans/any-length-orders.md, slice 3), checked the same way in the browser
 * (programs/Forms.tsx DurationsForm) and on the server (saveDurations), and again by public.save_length_discounts in
 * the database (migration 0054): 1..LENGTH_RANGES_MAX rows, each "from day" 1..60, "to day" empty (no upper end) or
 * from..60, a discount 0..90 %, no two rows over one day, at most one trial row. Gaps are allowed.
 */

/** The most rows the card saves (public.save_length_discounts takes 1..12). */
export const LENGTH_RANGES_MAX = 12;
/** The largest length discount, in percent (durations.markup_pct ≥ −90, migration 0053). */
export const LENGTH_DISCOUNT_MAX = 90;

/** One row as typed: the fields' text, and whether it is the trial's range (kept, never typed). */
export type LengthRangeText = { from: string; to: string; discount: string; trial: boolean };

/** One row as saved: a range and its discount in percent (two decimals). */
export type LengthRange = { days: number; max_days: number | null; discount: number; is_trial: boolean };

/** What is wrong with a list; `row` and `other` count from 0. The first problem found is the one reported. */
export type LengthRangeProblem =
  | { kind: "empty" }
  | { kind: "tooMany" }
  | { kind: "from"; row: number }
  | { kind: "to"; row: number; from: number }
  | { kind: "discount"; row: number }
  | { kind: "overlap"; row: number; other: number; a: LengthRange; b: LengthRange }
  | { kind: "trial" };

const WHOLE = /^\d{1,3}$/;

/** A whole number of days typed in a field ("7", " 13 "), or null. */
function wholeDays(text: string): number | null {
  const trimmed = text.trim();
  return WHOLE.test(trimmed) ? Number(trimmed) : null;
}

/** A discount typed in a field ("5", "12,5"; spaces ignored), or null when it is not a number. */
function discountOf(text: string): number | null {
  const cleaned = text.replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

/** Whether two ranges share a day (an open end runs to ORDER_DAYS_MAX). */
export function rangesOverlap(a: Pick<LengthRange, "days" | "max_days">, b: Pick<LengthRange, "days" | "max_days">): boolean {
  return a.days <= (b.max_days ?? ORDER_DAYS_MAX) && b.days <= (a.max_days ?? ORDER_DAYS_MAX);
}

/** The list as the database will take it, or the first problem in it. */
export function checkLengthRanges(
  rows: readonly LengthRangeText[],
): { ok: true; ranges: LengthRange[] } | { ok: false; problem: LengthRangeProblem } {
  if (rows.length === 0) return { ok: false, problem: { kind: "empty" } };
  if (rows.length > LENGTH_RANGES_MAX) return { ok: false, problem: { kind: "tooMany" } };
  const ranges: LengthRange[] = [];
  for (const [row, text] of rows.entries()) {
    const from = wholeDays(text.from);
    if (from === null || from < ORDER_DAYS_MIN || from > ORDER_DAYS_MAX) return { ok: false, problem: { kind: "from", row } };
    let to: number | null = null;
    if (text.to.trim() !== "") {
      to = wholeDays(text.to);
      if (to === null || to < from || to > ORDER_DAYS_MAX) return { ok: false, problem: { kind: "to", row, from } };
    }
    const discount = discountOf(text.discount);
    if (discount === null || discount < 0 || discount > LENGTH_DISCOUNT_MAX) return { ok: false, problem: { kind: "discount", row } };
    // Two decimals, as the column keeps.
    ranges.push({ days: from, max_days: to, discount: Math.round(discount * 100) / 100, is_trial: text.trial });
  }
  for (let row = 0; row < ranges.length; row++) {
    for (let other = 0; other < row; other++) {
      if (rangesOverlap(ranges[row], ranges[other])) {
        return { ok: false, problem: { kind: "overlap", row, other, a: ranges[other], b: ranges[row] } };
      }
    }
  }
  if (ranges.filter((r) => r.is_trial).length > 1) return { ok: false, problem: { kind: "trial" } };
  return { ok: true, ranges };
}

/** A saved row as the card's fields show it: the discount as a positive percent ("5" for a −5 markup), "" for no end. */
export function rangeText(d: Duration): LengthRangeText {
  const markup = Number(d.markup_pct);
  return {
    from: String(d.days),
    to: d.max_days === null ? "" : String(d.max_days),
    discount: String(markup < 0 ? -markup : 0),
    trial: d.is_trial,
  };
}
