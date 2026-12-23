/**
 * Class lists shared by the menu browser and its loading skeleton, so the skeleton has exactly
 * the geometry of the content that replaces it (no layout jump when the day streams in).
 * Plain module (not "use client"): server and client components both import the values.
 */

/** Program, calorie and allergen chips: 44 px tall, a whole tap target. */
export const CHIP = "inline-flex min-h-11 items-center rounded-full border px-4 py-2 text-sm font-semibold";

/**
 * The allergen row's title bar on phones (the menu's closed <details>, and its skeleton): a 48 px row the width of the
 * page, the title left and the chosen count and chevron right.
 */
export const ALLERGEN_SUMMARY =
  "flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-(--radius-control) border border-border bg-card px-4 text-sm font-semibold text-foreground";

/**
 * Day row. Phones: one snapping row that bleeds to the screen edges, with edge fades (.day-scroller
 * in globals.css). From md: two rows of fifteen, nothing to scroll.
 */
export const DAY_ROW =
  "day-scroller relative -mx-5 flex snap-x snap-mandatory gap-1.5 overflow-x-auto px-5 py-1 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-[repeat(15,2.75rem)] md:justify-between md:gap-x-1 md:gap-y-2 md:overflow-visible md:px-0";

/** One day: a 44 px circle. */
export const DAY_CIRCLE =
  "relative flex size-11 shrink-0 snap-center items-center justify-center rounded-full border text-sm tabular-nums";

/** Dish list: one column of horizontal cards on phones, a grid of tall cards from sm. */
export const DISH_LIST = "grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3";

/** Dish card: 112 px square image left of the text on phones, image on top from sm. */
export const DISH_CARD =
  "flex gap-3 overflow-hidden card p-3 sm:flex-col sm:gap-0 sm:p-0";

/** Dish card without a photo: no image frame, just the bordered body with its padding. */
export const DISH_CARD_BARE = "flex flex-col card p-4";

export const DISH_IMAGE =
  "relative size-28 shrink-0 overflow-hidden rounded-lg bg-secondary sm:aspect-[4/3] sm:size-auto sm:w-full sm:rounded-none";

export const DISH_BODY = "flex min-w-0 flex-1 flex-col sm:p-4";

/**
 * The program and calorie-level pickers of /menu and its skeleton. From md they share a row: the program column is as
 * wide as its chips and the levels take the rest, so six or seven levels stay on one line instead of wrapping in half
 * the page.
 */
export const MENU_PICKERS = "grid gap-6 md:grid-cols-[auto_minmax(0,1fr)] md:gap-x-12";
