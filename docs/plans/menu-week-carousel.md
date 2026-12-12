# Plan · The week on a curve (home page meal carousel)

Requested 13 December 2026 by Jasurbek: an auto-scrolling carousel with fades, on a curve instead of a straight row,
that shows which meals come on each day. A marketing piece, not a control.

This lifts one rule of [motion-mobile-ux.md](motion-mobile-ux.md) ("nothing loops, no auto-carousels") for this one
section, at the owner's request. The guard rails below keep it calm.

## Research notes

- Curved carousels on marketing sites are of two kinds: a 3D cylinder (cards turn away in depth) and a 2D arch
  ("rainbow": cards rise in the middle, sink and tilt toward the edges). The arch keeps every card's text readable,
  which matters here because the cards are text (dish names), so the arch is used.
- Meal-plan sites sell with "a week at a glance": one card per day with the meals named, because the first question is
  "what will I actually eat". Real photos help when they exist; the kitchen has no dish photos yet and the brand rule
  is never to fake one, so the cards are typographic.
- Moving content that starts by itself and runs over five seconds needs a way to pause it (WCAG 2.2.2), must not move
  under `prefers-reduced-motion`, and should stop under a pointer, a finger or keyboard focus.

## Goal and flow

On the home page, after "Today's menu": the next seven menu days of the featured program (BALANCE at its first
calorie level, the same one as the preview) drift slowly from right to left on an arch. Each card: the menu day, that
day's kcal, and its meals (slot and dish). A card opens that day on /menu. The row can be swiped or scrolled by hand.

## Architecture

- `src/lib/data/menu-week.ts` `getMenuWeek(variantId, fromDay)`: reads the next 14 cycle days through the cached
  `getMenuDay` and keeps the first 7 that have dishes. Fewer than 3: the section is left out.
- `src/components/WeekCarousel.tsx` (client): a native horizontal scroller (so touch, wheel and keyboard scrolling
  work, and without JavaScript it is a plain scrollable row). The cards are rendered several times over for an endless
  loop; the copies are `aria-hidden` and `inert`. One `requestAnimationFrame` loop moves `scrollLeft` (28 px/s) and
  writes each card's distance from the middle to `--d` / `--a`; CSS turns those into the arch (drop, tilt, scale,
  fade). It runs only while the section is on screen and the tab is visible.
- Pauses under a pointer, a touch (resumes 2.5 s after) and keyboard focus; a pause/play button stops it for good.
  Under reduced motion it never moves by itself and the button is not shown; the arch itself stays (it is a layout,
  not movement).
- Copy in `menu.week` of uz, ru and uzc. Styles in `globals.css` (`.week-*`), brand roles only, both themes.

## Data model

None. No migration.

## Slices

1. Everything above, with `e2e/week-carousel.spec.ts`. One slice: the component is not useful in parts.

## Risks

- Seven extra cached menu reads when the home page is rendered (the same `getMenuDay` cache the menu page fills).
- Safari rounds `scrollLeft` to whole pixels, so the drift there moves in 1 px steps; at this speed it is not visible.
