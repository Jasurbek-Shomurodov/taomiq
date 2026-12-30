import { isPausedDay, tashkentToday, type DayRange } from "@/lib/order/days";
import { addDays, isWeekend, startDateRange } from "@/lib/order/rules";
import type { Order } from "./orders";

/*
 * Late payment (docs/plans/review-high-fixes.md, slice 5): an order marked paid after its start date has
 * lost days, so it needs a new one. Pure and not server-only: the payment question uses these; the database has
 * the final word (private.check_paid_start and public.staff_mark_order_paid, migration 0056, same rules and names).
 */

type Start = Pick<Order, "start_date" | "weekdays_only">;

export type LateStart = {
  /** The day filled in: the first one a new site order could start on (the cutoff hour), outside weekends and pauses. */
  suggested: string;
  /** The days staff may choose: today (they know what the kitchen can do) up to the order form's latest. */
  earliest: string;
  latest: string;
};

/** Why an order cannot start on a day between earliest and latest, or null when it can. */
export type StartDayProblem = "weekend" | "paused";

export function startDayProblem(day: string, weekdaysOnly: boolean, pauses: readonly DayRange[]): StartDayProblem | null {
  if (weekdaysOnly && isWeekend(day)) return "weekend";
  return isPausedDay(pauses, day) ? "paused" : null;
}

/**
 * The start dates to choose from when an order whose start date is before today (Tashkent) is marked paid at `now`; null
 * while it starts today or later. `pauses` are the order's active ranges. When every day up to the latest is paused, the
 * suggested day is a paused one, which startDayProblem then refuses.
 */
export function lateStart(order: Start, pauses: readonly DayRange[], now: Date, cutoffHour: number): LateStart | null {
  const today = tashkentToday(now);
  if (order.start_date >= today) return null;
  const { earliest: firstForSite, latest } = startDateRange(now, cutoffHour);
  let suggested = firstForSite;
  while (suggested < latest && startDayProblem(suggested, order.weekdays_only, pauses)) suggested = addDays(suggested, 1);
  return { suggested, earliest: today, latest };
}

export const LATE_PAYMENT_ERRORS = [
  "start_date_passed",
  "start_date_not_passed",
  "start_date_paused",
  "invalid_date",
] as const;
export type LatePaymentError = (typeof LATE_PAYMENT_ERRORS)[number];

/** The start date's error name in a database message, if it is one of migration 0056's. */
export function latePaymentErrorOf(message: string): LatePaymentError | null {
  return LATE_PAYMENT_ERRORS.find((code) => message.includes(code)) ?? null;
}
