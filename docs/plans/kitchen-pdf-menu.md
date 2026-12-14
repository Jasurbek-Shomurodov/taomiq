# Kitchen PDF menu import

Jasurbek, 14 Dec 2026: "use this and add to the app" with `TAOMIQ_Kitchen.pdf` (36 pages, Russian, "Свод для кухни,
BALANCE / PROTEIN, 13 вариантов на каждый день").

## What the PDF holds

- A 10-day cycle (after day 10, back to day 1) for the 13 calorie levels that are on sale: BALANCE 1200, 1500, 1800,
  2200, 2500, 3000 and PROTEIN 1200, 1500, 1800, 2000, 2500, 3000, 3500. They match production exactly.
- Each day: breakfast (З-), lunch and dinner (Г-), salad (С-), dessert (Д-01 apple pie, Д-02 lemon pie on alternate
  days). 1200 levels get 3 dishes, 1500 get 4 (no dessert), 1800 and up get 5. In the app these are breakfast, lunch,
  dinner, snack1 (salad) and snack2 (dessert): exactly the meals `servedSlots` gives for 3, 4 and 5 meals a day.
- **Grams per ingredient per level.** A dish's recipe changes between levels, not only its size (plov: BALANCE 1200 is
  70 g chicken / 65 g rice, PROTEIN 1200 is 155 g / 25 g). Scaling one recipe instead puts protein off by up to 25 to
  36 g a dish on some levels.
- Per-100 g reference values (pages 34–35), the pie batch recipes (page 13), drinks (page 12, two 250 ml bottles a
  day, about 62 kcal), and reserve cards for 10 mains and 30 salads outside the cycle (pages 14–33).
- Every day totals its level's kcal exactly, drinks included (the day's dishes are the target minus 62 kcal).

## Model (decision pending with Jasurbek; option 1 built meanwhile)

1. **Hidden recipe copy per level (built).** `dishes.base_dish_id` + `dishes.level_variant_id` (migration 0050): one
   copy of the main dish per level with its own tech card holding that level's net grams for one portion
   (`batch_output_g` = the PDF yield, so `menu_items.weight_g / batch_output_g` = 1). Costs, kitchen sheets, ration
   needs, the Telegram card and the site already read a dish's card and follow with no change. A main dish's names,
   photo, ingredient text, allergens and verified flag are copied to its copies by a trigger. 500 copies
   (30 non-salad dishes × 13 levels + 10 salads × 11 levels).
2. Per-level grams on the menu row (a `menu_item_lines` table): cleaner, but every cost and kitchen reader changes.
3. One scaled recipe per dish: no model change, grams and protein do not match the PDF.

## Import (migration 0051, `scripts/kitchen-menu/`)

- `parse.py` reads the PDF text (`kitchen-pdf.txt`, pdfplumber) into `menu.json`; `build_payload.py` maps the PDF's
  73 ingredients to the app's purchase ingredients (`mapping.py`) and builds `payload.json`; `import.mjs` calls
  `public.import_kitchen_menu(payload, dry_run)` with the secret key (service_role only).
- Ingredient mapping: raw forms map one to one. Cooked forms (rice, buckwheat, bulgur, lentils, chickpeas, beans,
  cooked chicken, beef, liver, pollock, baked mackerel) convert to the raw purchase by the PDF's own energy per 100 g
  (cooked kcal ÷ raw kcal). Oil and milk go to ml; eggs, pita, bread, sardines and tuna to pieces (48 g egg, 60 g pita,
  400 g loaf, 180 g drained sardines, 140 g drained tuna). Lemon juice is 35 g per 100 g lemon. Carp fillet is weighed
  as whole carp (cost understated). One new ingredient: «Разрыхлитель» (pies).
- Dishes: all 40 cycle dishes and all 40 reserve dishes already exist by name (three renamed: Г-08 «Паста с курицей в
  томатном соусе», Г-04 «Куриный гуляш с картофельным пюре», С-36 «Тёплый салат из печени со свёклой и яблоком»).
  Main dishes get their kitchen code; their own cards are left as they are. The two pies are new dishes with their
  batch cards (850 g and 870 g), served by slice weight.
- Nutrition per 100 g of each copy comes from the PDF's own reference values (recalculated kcal matches the PDF's
  per-portion kcal within 2 % on every one of the 500).
- The 13 levels' menu is replaced for cycle days 1–30 (11–30 repeat 1–10), and their menu_skips cleared. The first
  real run keeps the old menu in `private.menu_backup_20261214_items` / `_skips`.
- Not imported: drinks (no meal slot; they are in every order), reserve per-level grams (the reserve dishes keep
  their chef cards; copies can be added when one enters the menu).

## Slices

1. Migrations 0050 (model) and 0051 (import function), local test, cold review, applied (additive).
2. Admin: hide level copies from the dish list, tech-card list, dish pickers and catalogue counts; the board shows a
   copy under its main dish's name; a copy's card shows which level it belongs to.
3. Dry run on production, summary to Jasurbek, his yes, then `import.mjs --write`.
4. Later (open): set the cycle length to 10 days once 0049 (menu cycle length) is live; drinks as a fixed part of
   every order; a copy for a reserve dish when it enters the menu.

## Risks

- Several threads edit this folder: commit by path only.
- A main dish archived while its copies stay on the menu is not blocked (the copies carry the menu).
- "Fit grams" on the board rescales a copy's weight, which scales that level's recipe evenly.
