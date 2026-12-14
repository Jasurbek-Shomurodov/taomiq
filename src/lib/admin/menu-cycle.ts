import { MAX_CYCLE_DAYS, MIN_CYCLE_DAYS, readCycleDays, type MenuCycle } from "@/lib/data/types";

/*
 * The menu cycle's length on Kitchen → Menu (docs/plans/menu-cycle-length.md): the two settings rows it lives in, the
 * owner's input, and what a change does to today's cycle day, by the rule of public.set_menu_cycle (migration 0049).
 * Plain module without server or client imports: the menu page, its control, the action and the plain tests read it.
 */

export const CYCLE_KEYS = { days: "cycle_days", anchor: "cycle_anchor" } as const;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The cycle from settings rows (key, value): the stored anchor and length, each with the fallback the database and the
 * site use (`fallbackAnchor`: DEMO_ANCHOR, as private.cycle_anchor; private.cycle_days: 30).
 */
export function menuCycleOf(rows: readonly { key: string; value: unknown }[], fallbackAnchor: string): MenuCycle {
  const anchor = rows.find((row) => row.key === CYCLE_KEYS.anchor)?.value;
  return {
    anchor: typeof anchor === "string" && ISO_DAY.test(anchor) ? anchor : fallbackAnchor,
    days: readCycleDays(rows.find((row) => row.key === CYCLE_KEYS.days)?.value),
  };
}

/** "10" → 10; null when it is not a whole number of days 1..MAX_CYCLE_DAYS. */
export function readCycleLength(raw: string): number | null {
  const text = raw.trim();
  if (!/^\d{1,2}$/.test(text)) return null;
  const days = Number(text);
  return days >= MIN_CYCLE_DAYS && days <= MAX_CYCLE_DAYS ? days : null;
}

/** The day of a cycle of `length` days served on `day` ("YYYY-MM-DD", Tashkent) when the cycle starts on `anchor`. */
export function cycleDayOn(day: string, anchor: string, length: number): number {
  const days = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${anchor}T00:00:00Z`)) / 86_400_000);
  return (((days % length) + length) % length) + 1;
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** What a new length does, for the confirm dialog: the cycle day of today before and after, and the new anchor. */
export type CycleChange = {
  from: number;
  to: number;
  todayBefore: number;
  todayAfter: number;
  anchor: string;
  /** Shortening: the days that leave the cycle (their menu is kept). Null otherwise. */
  leaving: { first: number; last: number } | null;
  /** Lengthening: the days that join it. Null otherwise. */
  joining: { first: number; last: number } | null;
};

/**
 * The rule of public.set_menu_cycle: today keeps its cycle day when it is within the new length, else today becomes
 * day 1; the anchor moves to today − (that day − 1). `today`: "YYYY-MM-DD" in Tashkent.
 */
export function cycleChange(today: string, cycle: MenuCycle, to: number): CycleChange {
  const todayBefore = cycleDayOn(today, cycle.anchor, cycle.days);
  if (to === cycle.days) {
    return { from: cycle.days, to, todayBefore, todayAfter: todayBefore, anchor: cycle.anchor, leaving: null, joining: null };
  }
  const todayAfter = todayBefore <= to ? todayBefore : 1;
  return {
    from: cycle.days,
    to,
    todayBefore,
    todayAfter,
    anchor: addDays(today, -(todayAfter - 1)),
    leaving: to < cycle.days ? { first: to + 1, last: cycle.days } : null,
    joining: to > cycle.days ? { first: cycle.days + 1, last: to } : null,
  };
}
