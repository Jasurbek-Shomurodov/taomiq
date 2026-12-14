# Up to 8 meals a day per calorie level

Requested by Jasurbek on 14 December 2026: "allow up to 8 meals per programme, because we are adding 3500 calories
too". Meal names and shares are defaults chosen without asking and told to him.

## Meals (time order)

breakfast · **breakfast2** (Второй завтрак / Ikkinchi nonushta / Second breakfast) · snack1 · lunch · snack2 ·
**lunch2** (Второй обед / Ikkinchi tushlik / Second lunch) · dinner · **snack3** (Вечерний перекус / Kechki
yengil taom / Evening snack)

`servedSlots(meals)`: 3 → breakfast, lunch, dinner; 4 → + snack1; 5 → + snack2; 6 → + snack3; 7 → + breakfast2;
8 → + lunch2. Meals per day 3–8 everywhere (RPCs, levels form, mock); the table already allows 1–8.

Shares of the day's calories (percent, sum 100; any other set: scale the eight-meal shares to 100, as today):
- 6: breakfast 20, snack1 10, lunch 25, snack2 12, dinner 20, snack3 13
- 7: breakfast 17, breakfast2 10, snack1 9, lunch 23, snack2 11, dinner 18, snack3 12
- 8: breakfast 15, breakfast2 9, snack1 8, lunch 19, snack2 9, lunch2 15, dinner 15, snack3 10
- 4 and 5: unchanged.
Portion limits: breakfast2 and snack3 120–450 g, lunch2 200–650 g (others unchanged). At 3500 kcal × 6 meals lunch is
~875 kcal ≈ 580 g for a 150 kcal/100 g dish: inside 650 g. Where a limit binds, the day lands under target, as today
(the board shows it).

Shared by default across programs on the board: breakfast, lunch, dinner (unchanged); the new ones per program.

## Database

- `0047_meal_slots.sql`: `alter type public.meal_slot add value if not exists 'breakfast2' after 'breakfast'`,
  `'lunch2' after 'snack2'`, `'snack3' after 'dinner'` (alone: a new enum value cannot be used in the transaction that
  adds it).
- `0048_eight_meals.sql`: `private.served_slots` for 3–8; level RPCs accept meals 3–8; any SQL that lists the five
  slots or orders by them (kitchen sheet, ration print, Telegram menu card/costs, cost_compute, ration_costs, site
  functions) handles the new ones — grep `'snack2'` and `meal_slot`. Copy the latest definition of each function and
  change only that.

## App

Every TS list or Record over slots (Slot type, SLOTS order, PORTION_LIMITS, shares, i18n meal names in admin and
site dictionaries uz/ru/en, kitchen sheets, ration print, Telegram render, the customer menu / program pages / dish
sheets, llms.txt if it lists meals, demo data and the e2e mock). Board and 30-day view: up to eight meal rows / columns;
the 30-day table stays readable on wide screens and scrolls inside its panel (not the page) on phones if it must.
The order form shows meals per day from the level, nothing else to change.

## Checks

Plain tests for servedSlots / shares / fitDay at 6, 7, 8 meals and 3500 kcal (target within a step unless a limit
binds); local migration tests; e2e for a 6-meal level on the board, 30-day view and site menu; screenshots of the board
and 30-day view with an 8-meal level at 1440 and 393×660.
