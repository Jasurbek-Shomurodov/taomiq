# Menu day board: UI/UX upgrade

Requested by Jasurbek on 14 December 2026 (screenshot of Kitchen → Menu, day 1, three program columns): "can we
upgrade the ui ux for this page?" Defaults chosen without asking; no data or behaviour change.

## What is wrong today (from the screenshot and the code)

- **Every level row looks the same and is loud.** Each meal repeats `☑ 1200 [280] г … 336 ккал [icon]` per level: the
  checkbox, the level's kcal and the portion kcal all have the same weight as the grams, so the one thing staff edit
  (grams) does not stand out, and "1200" (a level) reads like a quantity.
- **An unlabelled icon on every row** ("a different dish for this level"): ten identical icons per program, no text,
  meaning unknown until hovered.
- **Skipped meal is unclear**: an unticked box, "—" in the grams field and "—" kcal look like an empty or broken row,
  not "this level does not get this meal".
- **No day summary where you look first.** Each level's day total against its target (the thing that tells you the day
  is right) sits at the bottom of each program, far below the fold; comparing programs means scrolling.
- **Wide gaps**: grams on the left, kcal far on the right; eyes travel across empty space.
- **Day navigation** is the 30-day grid above; on the day itself there is no previous / next and no sign of the day's
  state next to its title.
- **Phones**: three long stacked programs.

## Changes

1. **Program header with the day's totals per level** at the top of each program card: per level a compact line
   "1200 ккал · 1 193 / 1 200 · Б 92 Ж 38 У 120 · 4/4", with a thin bar against the target in the positive / caution
   tone (within ±5 % = positive). "Fit grams" and "All 30 days" stay, as smaller secondary actions.
2. **Level rows as a tight grid** per meal: level as a small muted chip/label (e.g. `1200`), the grams input as the
   strongest element, the portion kcal right next to it (muted, tabular). Columns align across meals and levels; no
   lone "г" floating.
3. **Per-level actions behind one labelled control**: replace the per-row icon and checkbox with a small menu per level
   row ("…" with an accessible name and visible items): "Другое блюдо для 1500", "Не подавать 1500 в этот приём" /
   "Подавать". On hover-capable screens the row may show a text button; no unlabelled icons.
4. **Skipped state reads as a state**: the row shows a muted "Не подаётся" pill instead of empty fields and dashes; a
   level with its own dish shows that dish name under the row with a small "своё блюдо" badge.
5. **Meal header**: the slot name plus its share of the day ("Завтрак · 25 %"); the dish button keeps its look but shows
   kcal and Б/Ж/У per 100 g in a muted second line, so choosing is informed.
6. **Day bar**: the day title row gets previous / next day buttons (keyboard ← →), the day's state badge (complete /
   partly / empty) and the unsaved-changes state next to Save; sticky under the top bar while scrolling.
7. **Phones** (< `lg`): a segmented control to switch programs (one program on screen at a time, state kept), the day
   bar stays sticky; nothing scrolls sideways at 393 × 660; 44 px targets.
8. Copy in ru, uz and en admin dictionaries. Brand tokens and admin kit only. Motion respects reduced motion.

## Checks

- Before / after screenshots at 1440, 2494 and 393 × 660 (motion on), dark and light if the admin has both.
- Existing e2e for the board (`e2e/admin-menu-board.spec.ts`, layout and iPhone specs) updated, not weakened; add a
  check that no button in the board is without an accessible name and that phones show one program at a time.

## Added 14 December 2026 (Jasurbek: "check fit grams; managers should be able to change the meals, edit and add,
remove. Can you add to 30 day menu maybe? editing tab too")

- Managers already have the menu board and dishes (nav `STAFF_ROLES`, `requireStaff`, RLS `private.is_staff()`): they
  can choose, change and remove dishes and grams. Kept; covered by an e2e check as a manager.
- Fit grams checked on production data: all 180 level-days are within 5 % of target (lowest 1148 / 1200, where
  portion caps bind). The board's Fit is re-checked in the browser after the redesign.
9. **Tabs on Kitchen → Menu: "День" | "30 дней"** (both editable; the URL keeps the tab and the program). The 30-day
   view (today `/menu/cycle`, read-only) becomes an editing view: tapping a meal cell opens the same dish picker; choosing
   a dish sets it for the program's levels that serve that meal, fits that day's grams for each level (`fitDay`, as
   "Fit grams") and saves that day at once through `saveMenuBoardDay` (same stale check). The cell also offers "Убрать
   блюдо" and "Открыть день" (into the day board for grams and per-level choices). Unsaved-state is not needed there:
   every action saves. Repeats within 10 days stay marked.
