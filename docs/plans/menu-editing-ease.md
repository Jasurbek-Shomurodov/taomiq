# Easier menu and portion editing

Requested by Jasurbek on 14 December 2026: "editing menu and portions, it is not that easy can you improve it?"
Built after docs/plans/eight-meals.md and docs/plans/menu-cycle-length.md. Defaults chosen without asking.

## Changes (day board and the cycle tab)

1. **Grams that are easy to adjust**: − / + buttons beside each grams field (5 g steps; long-press repeats), ↑/↓ keys
   ±5 g and Shift ±25 g, Enter moves to the next level's field; the portion kcal and the level's day total update live,
   and the total badge says how far off target the change leaves it.
2. **Fewer clicks to change a dish**: the dish button opens a type-ahead search in place (combobox popover) with recent
   and same-meal-type dishes first; the full picker stays one click away for browsing with figures.
3. **Undo / redo** on the day board (buttons in the day bar and Ctrl/⌘+Z, Shift+Ctrl/⌘+Z), for every edit since the
   last save; "Discard changes" returns to the saved day.
4. **Clear save feedback**: Save shows the count of changed meals ("Сохранить · 3"), a toast "Сохранено" with Undo for
   10 s after saving (re-applies the previous rows through the same save and stale check), and a changed cell is
   marked until saved.
5. **Copy**: "Copy day to…" (choose target days, all programs or one) and "Copy meal to…" (one meal of one program to
   other days), with a confirm that lists what will be replaced; written through `saveMenuBoardDay` per target day
   with its stale check; grams copied as they are (Fit after if wanted). Also "Copy from another program" for a meal.
6. **Fit per meal / per level** from the level's "…" menu, besides the whole-program Fit.

All copy in uz, ru, en; admin kit only; phones 393×660 with 44 px targets; e2e for each item.
