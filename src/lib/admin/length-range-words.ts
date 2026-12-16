import type { AdminDictionary } from "@/i18n/admin/ru";
import type { LengthRangeProblem } from "@/lib/data/length-ranges";
import { LENGTH_RANGES_MAX } from "@/lib/data/length-ranges";

/*
 * The length discounts card's problems in words (docs/plans/any-length-orders.md, slice 3), the same in the browser
 * (programs/Forms.tsx DurationsForm) and in the save action (saveDurations). A row is named by its number while its
 * days are not right yet, and by its range ("1–3 дня") where two overlap.
 */

/** One problem of the list, as the card and the action say it. */
export function lengthRangeMessage(problem: LengthRangeProblem, t: AdminDictionary): string {
  const p = t.programs;
  switch (problem.kind) {
    case "empty":
      return p.rangesEmpty;
    case "tooMany":
      return p.rangesTooMany(LENGTH_RANGES_MAX);
    case "from":
      return p.rangeFromBad(p.rowN(problem.row + 1));
    case "to":
      return p.rangeToBad(p.rowN(problem.row + 1), problem.from);
    case "discount":
      return p.rangeDiscountBad(p.rowN(problem.row + 1));
    case "overlap":
      return p.rangeOverlap(p.range(problem.a.days, problem.a.max_days), p.range(problem.b.days, problem.b.max_days));
    case "trial":
      return p.rangesTrial;
  }
}
