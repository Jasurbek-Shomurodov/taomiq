import { getMenuDay } from "./catalog";
import { CYCLE_DAYS, type MenuEntry } from "./types";

/** How many days the home page's carousel shows, and how far ahead it looks for them. */
const WEEK = 7;
const LOOK_AHEAD = 14;

export type MenuWeekDay = { day: number; entries: MenuEntry[] };

async function filledDays(variantId: string, fromDay: number): Promise<MenuWeekDay[]> {
  const days = Array.from({ length: LOOK_AHEAD }, (_, i) => ((fromDay - 1 + i) % CYCLE_DAYS) + 1);
  const menus = await Promise.all(days.map((day) => getMenuDay(variantId, day)));
  return days
    .map((day, i) => ({ day, entries: menus[i] }))
    .filter((d) => d.entries.length > 0)
    .slice(0, WEEK);
}

/**
 * The next menu days that have dishes, from `fromDay` on, wrapping at the end of the cycle (docs/plans/
 * menu-week-carousel.md). Up to seven; days the cook has not filled yet are skipped. While the cook is still filling
 * the cycle and fewer than three lie ahead, the week starts at day 1 instead, as the home preview does. Reads go
 * through getMenuDay's cache.
 */
export async function getMenuWeek(variantId: string, fromDay: number): Promise<MenuWeekDay[]> {
  const ahead = await filledDays(variantId, fromDay);
  if (ahead.length >= 3 || fromDay === 1) return ahead;
  const fromStart = await filledDays(variantId, 1);
  return fromStart.length > ahead.length ? fromStart : ahead;
}
