-- Up to eight meals a day (docs/plans/eight-meals.md): three new meals in public.meal_slot, in time order.
--
--   breakfast · breakfast2 · snack1 · lunch · snack2 · lunch2 · dinner · snack3
--
-- Additive: new enum values only. Nothing is dropped, renamed or rewritten; no row changes. The enum's sort order is
-- the meals' time order (ORDER BY slot keeps working), because each value goes in after the meal it follows.
--
-- Alone in its file on purpose: a value added to an enum cannot be used in the transaction that adds it, and 0048
-- (private.served_slots and the level RPCs) uses them. Apply this one, then 0048.

alter type public.meal_slot add value if not exists 'breakfast2' after 'breakfast';
alter type public.meal_slot add value if not exists 'lunch2' after 'snack2';
alter type public.meal_slot add value if not exists 'snack3' after 'dinner';
