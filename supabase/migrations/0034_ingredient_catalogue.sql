-- Ingredient catalogue: icons for categories and ingredients, a "show on the site" switch per ingredient, two more
-- categories, about 140 common ingredients already filled in (names in three languages, purchase unit, nutrition per
-- 100 g of the raw product, piece weight), and one function that saves a sheet of usual prices at once.
-- Plan: docs/plans/ingredient-catalogue-program-cards.md, slice 2 (program_ingredients() for the public site is
-- slice 3, migration 0035).
--
-- Additive. No column, policy, grant or function is changed or dropped, and no existing ingredient row is touched:
--   1. public.ingredient_categories gains icon (text, not null, default 'package'), one of the icon keys of
--      src/lib/ingredient-icons.ts (check ingredient_categories_icon_key). The insert and update column grants of
--      0022 are extended to it; the policies stay (everyone who handles stock reads, the owner adds and renames).
--      THE ONE UPDATE OF EXISTING ROWS: the ten categories seeded by 0022 get their icons, matched by their seeded
--      Russian name and only while they still have the default icon, so a category the owner renamed or gave an icon
--      keeps what it has. Only the new column is written.
--   2. Two new categories, each inserted only while no category has its name in either language:
--      Nuts, seeds and dried fruit (sort 66) and Bread and bakery (sort 63).
--   3. public.ingredients gains icon (text, null = the category's icon; same check, ingredients_icon_key) and
--      show_on_site (boolean, not null, default true: whether the public site may list it once slice 3 lands; salt,
--      water, frying oil and packaging are seeded off). The insert and update column grants of 0022 are extended to
--      both; the policies stay (owners and managers).
--   4. The seed: 144 ingredients, each inserted only while no active ingredient has its Russian or its Latin name
--      (the partial unique indexes of 0022, case-insensitive), so nothing typed in the meantime is overwritten or
--      duplicated, and a category is found by its seeded Russian name (a renamed one gets no seed rows). usual_price
--      and created_by are null: the owner types the prices on the price sheet. Nutrition is per 100 g of the product
--      as bought, from standard food composition tables (Skurikhin; USDA where those have none), per 100 ml for what is
--      bought by the litre (oil: 100 ml ≈ 92 g), zeros for packaging, salt and water (nothing to count), with a piece
--      weight for everything bought by the piece or the pack, so a recipe line in pieces can be calculated (0033). All
--      editable in the back office.
--   5. New function public.ingredient_prices_save(p_prices) (security definer, owners and managers only: not_allowed,
--      42501): sets usual_price for up to 500 ingredients in one transaction and writes one audit line (area
--      catalog, subject ingredients:prices) with what changed.
--
-- Apply before the code that reads the new columns is deployed (the ingredient screens select them).
--
-- The Supabase advisor flags security definer functions callable by authenticated (a warning); that is intended here,
-- as in 0008, 0013, 0015, 0018, 0019, 0022, 0023 and 0033: the role check is the first statement of the function.

-- ---------- 1. ingredient_categories.icon ----------
-- The icon keys of src/lib/ingredient-icons.ts (INGREDIENT_ICON_KEYS), in the same order. The same list is in
-- ingredients_icon_key below; e2e/ingredient-icons.spec.ts fails when either drifts from the file.
alter table public.ingredient_categories
  add column icon text not null default 'package'
    constraint ingredient_categories_icon_key check (icon in (
    'poultry', 'meat', 'fish', 'seafood', 'egg', 'milk', 'yogurt', 'vegetable', 'greens', 'salad', 'herb', 'apple',
    'banana', 'berry', 'citrus', 'grape', 'grain', 'legume', 'nut', 'bread', 'oil', 'sauce', 'drop', 'water',
    'spice', 'sweet', 'cookie', 'coffee', 'package', 'label', 'bag', 'utensils', 'basket'
    ));

-- The same roles and policies as 0022 (the owner adds and renames); select is already granted on the whole table.
grant insert (icon) on table public.ingredient_categories to authenticated;
grant update (icon) on table public.ingredient_categories to authenticated;

-- The ten categories of 0022, by their seeded Russian name, while they still have the default icon.
update public.ingredient_categories c
set icon = v.icon
from (values
  ('Мясо и птица', 'meat'),
  ('Рыба и морепродукты', 'fish'),
  ('Молочные продукты и яйца', 'milk'),
  ('Овощи и зелень', 'vegetable'),
  ('Фрукты и ягоды', 'apple'),
  ('Крупы, мука и бобовые', 'grain'),
  ('Масла и соусы', 'oil'),
  ('Специи и приправы', 'spice'),
  ('Упаковка', 'package'),
  ('Прочее', 'basket')
) as v(name_ru, icon)
where c.name_ru = v.name_ru
  and c.icon = 'package'
  and v.icon <> 'package';

-- ---------- 2. two more categories ----------
insert into public.ingredient_categories (name_ru, name_uz, name_uzc, sort, icon)
select v.name_ru, v.name_uz, v.name_uzc, v.sort, v.icon
from (values
  ('Хлеб и выпечка', 'Non va pishiriqlar', 'Нон ва пишириқлар', 63, 'bread'),
  ('Орехи, семена и сухофрукты', 'Yongʻoqlar, urugʻlar va quruq mevalar', 'Ёнғоқлар, уруғлар ва қуруқ мевалар', 66, 'nut')
) as v(name_ru, name_uz, name_uzc, sort, icon)
where not exists (
  select 1
  from public.ingredient_categories c
  where lower(btrim(c.name_ru)) = lower(btrim(v.name_ru)) or lower(btrim(c.name_uz)) = lower(btrim(v.name_uz))
);

-- ---------- 3. ingredients.icon and ingredients.show_on_site ----------
alter table public.ingredients
  -- Null: the ingredient shows its category's icon.
  add column icon text
    constraint ingredients_icon_key check (icon is null or icon in (
    'poultry', 'meat', 'fish', 'seafood', 'egg', 'milk', 'yogurt', 'vegetable', 'greens', 'salad', 'herb', 'apple',
    'banana', 'berry', 'citrus', 'grape', 'grain', 'legume', 'nut', 'bread', 'oil', 'sauce', 'drop', 'water',
    'spice', 'sweet', 'cookie', 'coffee', 'package', 'label', 'bag', 'utensils', 'basket'
    )),
  -- Whether the public site may name it among a program's ingredients (slice 3). Prices never leave the back office.
  add column show_on_site boolean not null default true;

-- The same roles and policies as 0022 (owners and managers); select is already granted on the whole table.
grant insert (icon, show_on_site) on table public.ingredients to authenticated;
grant update (icon, show_on_site) on table public.ingredients to authenticated;

-- ---------- 4. the seed ----------
-- category (its seeded Russian name), names, purchase unit, pieces per unit, weight of one piece (g), icon (null = the
-- category's), on the site, then kcal, protein, fat and carbohydrate per 100 g (per 100 ml for unit l).
insert into public.ingredients (
  name_ru, name_uz, name_uzc, category_id, unit, pieces_per_unit, piece_weight_g, icon, show_on_site,
  kcal_100, protein_100, fat_100, carbs_100, usual_price, created_by
)
select
  s.name_ru, s.name_uz, s.name_uzc, c.id, s.unit, s.pieces_per_unit, s.piece_weight_g, s.icon, s.show_on_site,
  s.kcal, s.protein, s.fat, s.carbs, null, null
from (values
  ('Мясо и птица', 'Куриное филе', 'Tovuq filesi', 'Товуқ филеси', 'kg', null::int, null::numeric, 'poultry'::text, true, 113::numeric, 23.6::numeric, 1.9::numeric, 0.4::numeric),
  ('Мясо и птица', 'Филе куриного бедра', 'Tovuq soni filesi', 'Товуқ сони филеси', 'kg', null, null, 'poultry', true, 121, 19.7, 4.1, 0),
  ('Мясо и птица', 'Куриные голени', 'Tovuq boldiri', 'Товуқ болдири', 'kg', null, null, 'poultry', true, 158, 18.2, 9, 0.2),
  ('Мясо и птица', 'Курица целая', 'Butun tovuq', 'Бутун товуқ', 'kg', null, null, 'poultry', true, 190, 16.1, 14, 0),
  ('Мясо и птица', 'Филе индейки', 'Kurka filesi', 'Курка филеси', 'kg', null, null, 'poultry', true, 114, 23.7, 1.5, 0.1),
  ('Мясо и птица', 'Перепёлка', 'Bedana', 'Бедана', 'kg', null, null, 'poultry', true, 230, 18.2, 17.3, 0.4),
  ('Мясо и птица', 'Говяжья вырезка', 'Mol goʻshti (vyrezka)', 'Мол гўшти (вырезка)', 'kg', null, null, null, true, 158, 20.2, 8.6, 0),
  ('Мясо и птица', 'Говядина (мякоть)', 'Mol goʻshti (suyaksiz)', 'Мол гўшти (суяксиз)', 'kg', null, null, null, true, 187, 18.9, 12.4, 0),
  ('Мясо и птица', 'Говяжий фарш', 'Mol goʻshti qiymasi', 'Мол гўшти қиймаси', 'kg', null, null, null, true, 220, 18.5, 16, 0),
  ('Мясо и птица', 'Баранина', 'Qoʻy goʻshti', 'Қўй гўшти', 'kg', null, null, null, true, 209, 15.6, 16.3, 0),
  ('Мясо и птица', 'Говяжья печень', 'Mol jigari', 'Мол жигари', 'kg', null, null, null, true, 127, 17.9, 3.7, 5.3),
  ('Рыба и морепродукты', 'Лосось (сёмга)', 'Losos (syomga)', 'Лосось (сёмга)', 'kg', null, null, null, true, 208, 20.4, 13.4, 0),
  ('Рыба и морепродукты', 'Форель', 'Forel', 'Форель', 'kg', null, null, null, true, 141, 19.9, 6.2, 0),
  ('Рыба и морепродукты', 'Судак', 'Sudak', 'Судак', 'kg', null, null, null, true, 84, 18.4, 1.1, 0),
  ('Рыба и морепродукты', 'Хек', 'Xek', 'Хек', 'kg', null, null, null, true, 86, 16.6, 2.2, 0),
  ('Рыба и морепродукты', 'Минтай', 'Mintay', 'Минтай', 'kg', null, null, null, true, 72, 15.9, 0.9, 0),
  ('Рыба и морепродукты', 'Карп', 'Zogʻora baliq', 'Зоғора балиқ', 'kg', null, null, null, true, 112, 16, 5.3, 0),
  ('Рыба и морепродукты', 'Тунец консервированный', 'Konservalangan tunets', 'Консерваланган тунец', 'pcs', null, 185, null, true, 103, 23, 1, 0),
  ('Рыба и морепродукты', 'Креветки', 'Krevetka', 'Креветка', 'kg', null, null, 'seafood', true, 87, 18.3, 1.2, 0.8),
  ('Молочные продукты и яйца', 'Яйцо куриное', 'Tovuq tuxumi', 'Товуқ тухуми', 'pcs', null, 48, 'egg', true, 157, 12.7, 11.5, 0.7),
  ('Молочные продукты и яйца', 'Яйцо перепелиное', 'Bedana tuxumi', 'Бедана тухуми', 'pcs', null, 9.5, 'egg', true, 168, 11.9, 13.1, 0.6),
  ('Молочные продукты и яйца', 'Молоко 2,5%', 'Sut 2,5%', 'Сут 2,5%', 'l', null, null, null, true, 52, 2.8, 2.5, 4.7),
  ('Молочные продукты и яйца', 'Кефир 1%', 'Kefir 1%', 'Кефир 1%', 'l', null, null, null, true, 40, 3, 1, 4),
  ('Молочные продукты и яйца', 'Катык', 'Qatiq', 'Қатиқ', 'l', null, null, null, true, 59, 2.9, 3.2, 4),
  ('Молочные продукты и яйца', 'Йогурт натуральный', 'Tabiiy yogurt', 'Табиий йогурт', 'kg', null, null, 'yogurt', true, 68, 5, 3.2, 3.5),
  ('Молочные продукты и яйца', 'Греческий йогурт', 'Grek yogurti', 'Грек йогурти', 'kg', null, null, 'yogurt', true, 73, 10, 1.9, 3.9),
  ('Молочные продукты и яйца', 'Творог 5%', 'Tvorog 5%', 'Творог 5%', 'kg', null, null, 'yogurt', true, 121, 17.2, 5, 1.8),
  ('Молочные продукты и яйца', 'Сюзьма', 'Suzma', 'Сузма', 'kg', null, null, 'yogurt', true, 140, 12, 8, 4.5),
  ('Молочные продукты и яйца', 'Сметана 15%', 'Smetana 15%', 'Сметана 15%', 'kg', null, null, null, true, 158, 2.6, 15, 3),
  ('Молочные продукты и яйца', 'Сливки 10%', 'Slivki 10%', 'Сливки 10%', 'l', null, null, null, true, 118, 3, 10, 4),
  ('Молочные продукты и яйца', 'Сливочное масло 82,5%', 'Sariyogʻ 82,5%', 'Сариёғ 82,5%', 'kg', null, null, null, true, 748, 0.5, 82.5, 0.8),
  ('Молочные продукты и яйца', 'Сыр твёрдый', 'Qattiq pishloq', 'Қаттиқ пишлоқ', 'kg', null, null, null, true, 363, 24.1, 29.5, 0.3),
  ('Молочные продукты и яйца', 'Брынза', 'Brinza', 'Бринза', 'kg', null, null, null, true, 260, 17.9, 20.1, 0),
  ('Молочные продукты и яйца', 'Сыр фета', 'Feta pishlogʻi', 'Фета пишлоғи', 'kg', null, null, null, true, 264, 14.2, 21.3, 4.1),
  ('Овощи и зелень', 'Картофель', 'Kartoshka', 'Картошка', 'kg', null, null, null, true, 77, 2, 0.4, 16.3),
  ('Овощи и зелень', 'Морковь', 'Sabzi', 'Сабзи', 'kg', null, null, null, true, 35, 1.3, 0.1, 6.9),
  ('Овощи и зелень', 'Лук репчатый', 'Piyoz', 'Пиёз', 'kg', null, null, null, true, 41, 1.4, 0.2, 8.2),
  ('Овощи и зелень', 'Лук зелёный', 'Koʻk piyoz', 'Кўк пиёз', 'kg', null, null, 'herb', true, 19, 1.3, 0, 3.2),
  ('Овощи и зелень', 'Чеснок', 'Sarimsoq', 'Саримсоқ', 'kg', null, null, null, true, 149, 6.5, 0.5, 29.9),
  ('Овощи и зелень', 'Помидоры', 'Pomidor', 'Помидор', 'kg', null, null, null, true, 20, 1.1, 0.2, 3.7),
  ('Овощи и зелень', 'Помидоры черри', 'Cherri pomidor', 'Черри помидор', 'kg', null, null, null, true, 18, 0.9, 0.2, 3),
  ('Овощи и зелень', 'Огурцы', 'Bodring', 'Бодринг', 'kg', null, null, null, true, 15, 0.8, 0.1, 2.8),
  ('Овощи и зелень', 'Перец болгарский', 'Bulgor qalampiri', 'Булгор қалампири', 'kg', null, null, null, true, 27, 1.3, 0, 5.3),
  ('Овощи и зелень', 'Капуста белокочанная', 'Oq karam', 'Оқ карам', 'kg', null, null, 'greens', true, 27, 1.8, 0.1, 4.7),
  ('Овощи и зелень', 'Капуста цветная', 'Gulkaram', 'Гулкарам', 'kg', null, null, null, true, 30, 2.5, 0.3, 4.2),
  ('Овощи и зелень', 'Брокколи', 'Brokkoli', 'Брокколи', 'kg', null, null, 'greens', true, 34, 2.8, 0.4, 6.6),
  ('Овощи и зелень', 'Кабачки', 'Kabachok', 'Кабачок', 'kg', null, null, null, true, 24, 0.6, 0.3, 4.6),
  ('Овощи и зелень', 'Баклажаны', 'Baqlajon', 'Бақлажон', 'kg', null, null, null, true, 24, 1.2, 0.1, 4.5),
  ('Овощи и зелень', 'Тыква', 'Qovoq', 'Қовоқ', 'kg', null, null, null, true, 22, 1, 0.1, 4.4),
  ('Овощи и зелень', 'Свёкла', 'Lavlagi', 'Лавлаги', 'kg', null, null, null, true, 42, 1.5, 0.1, 8.8),
  ('Овощи и зелень', 'Редька зелёная (турп)', 'Turp', 'Турп', 'kg', null, null, null, true, 32, 2, 0.2, 6.5),
  ('Овощи и зелень', 'Шпинат', 'Ismaloq', 'Исмалоқ', 'kg', null, null, 'greens', true, 22, 2.9, 0.3, 2),
  ('Овощи и зелень', 'Салат листовой', 'Salat bargi', 'Салат барги', 'kg', null, null, 'salad', true, 14, 1.2, 0.3, 1.3),
  ('Овощи и зелень', 'Руккола', 'Rukkola', 'Руккола', 'kg', null, null, 'salad', true, 25, 2.6, 0.7, 2.1),
  ('Овощи и зелень', 'Укроп', 'Shivit', 'Шивит', 'kg', null, null, 'herb', true, 40, 2.5, 0.5, 6.3),
  ('Овощи и зелень', 'Петрушка', 'Petrushka', 'Петрушка', 'kg', null, null, 'herb', true, 47, 3.7, 0.4, 7.6),
  ('Овощи и зелень', 'Кинза', 'Kashnich', 'Кашнич', 'kg', null, null, 'herb', true, 23, 2.1, 0.5, 1.9),
  ('Овощи и зелень', 'Райхон (базилик)', 'Rayhon', 'Райҳон', 'kg', null, null, 'herb', true, 23, 3.2, 0.6, 2.7),
  ('Овощи и зелень', 'Мята', 'Yalpiz', 'Ялпиз', 'kg', null, null, 'herb', true, 44, 3.3, 0.7, 8.4),
  ('Овощи и зелень', 'Сельдерей стеблевой', 'Selderey poyasi', 'Сельдерей пояси', 'kg', null, null, 'greens', true, 13, 0.9, 0.1, 2.1),
  ('Овощи и зелень', 'Шампиньоны', 'Shampinyon', 'Шампиньон', 'kg', null, null, null, true, 27, 4.3, 1, 0.1),
  ('Овощи и зелень', 'Кукуруза консервированная', 'Konservalangan makkajoʻxori', 'Консерваланган маккажўхори', 'kg', null, null, null, true, 58, 2.2, 0.4, 11.2),
  ('Овощи и зелень', 'Зелёный горошек (замороженный)', 'Koʻk noʻxat (muzlatilgan)', 'Кўк нўхат (музлатилган)', 'kg', null, null, 'legume', true, 77, 5.2, 0.4, 13.6),
  ('Фрукты и ягоды', 'Яблоки', 'Olma', 'Олма', 'kg', null, null, null, true, 47, 0.4, 0.4, 9.8),
  ('Фрукты и ягоды', 'Груши', 'Nok', 'Нок', 'kg', null, null, null, true, 47, 0.4, 0.3, 10.3),
  ('Фрукты и ягоды', 'Бананы', 'Banan', 'Банан', 'kg', null, null, 'banana', true, 95, 1.5, 0.2, 21.8),
  ('Фрукты и ягоды', 'Апельсины', 'Apelsin', 'Апельсин', 'kg', null, null, 'citrus', true, 43, 0.9, 0.2, 8.1),
  ('Фрукты и ягоды', 'Мандарины', 'Mandarin', 'Мандарин', 'kg', null, null, 'citrus', true, 38, 0.8, 0.2, 7.5),
  ('Фрукты и ягоды', 'Лимоны', 'Limon', 'Лимон', 'kg', null, null, 'citrus', true, 34, 0.9, 0.1, 3),
  ('Фрукты и ягоды', 'Киви', 'Kivi', 'Киви', 'kg', null, null, null, true, 47, 0.8, 0.4, 8.1),
  ('Фрукты и ягоды', 'Гранат', 'Anor', 'Анор', 'kg', null, null, 'berry', true, 72, 0.7, 0.6, 14.5),
  ('Фрукты и ягоды', 'Виноград', 'Uzum', 'Узум', 'kg', null, null, 'grape', true, 72, 0.6, 0.6, 15.4),
  ('Фрукты и ягоды', 'Хурма', 'Xurmo', 'Хурмо', 'kg', null, null, null, true, 67, 0.5, 0.4, 15.3),
  ('Фрукты и ягоды', 'Абрикосы', 'Oʻrik', 'Ўрик', 'kg', null, null, null, true, 44, 0.9, 0.1, 9),
  ('Фрукты и ягоды', 'Персики', 'Shaftoli', 'Шафтоли', 'kg', null, null, null, true, 45, 0.9, 0.1, 9.5),
  ('Фрукты и ягоды', 'Айва', 'Behi', 'Беҳи', 'kg', null, null, null, true, 40, 0.6, 0.5, 9.6),
  ('Фрукты и ягоды', 'Черешня', 'Gilos', 'Гилос', 'kg', null, null, 'berry', true, 50, 1.1, 0.4, 10.6),
  ('Фрукты и ягоды', 'Клубника', 'Qulupnay', 'Қулупнай', 'kg', null, null, 'berry', true, 41, 0.8, 0.4, 7.5),
  ('Фрукты и ягоды', 'Черника', 'Chernika', 'Черника', 'kg', null, null, 'berry', true, 44, 1.1, 0.4, 7.6),
  ('Фрукты и ягоды', 'Дыня', 'Qovun', 'Қовун', 'kg', null, null, null, true, 35, 0.6, 0.3, 7.4),
  ('Фрукты и ягоды', 'Авокадо', 'Avokado', 'Авокадо', 'kg', null, null, null, true, 160, 2, 14.7, 1.8),
  ('Крупы, мука и бобовые', 'Рис белый', 'Oq guruch', 'Оқ гуруч', 'kg', null, null, null, true, 344, 6.7, 0.7, 78.9),
  ('Крупы, мука и бобовые', 'Рис бурый', 'Qoʻngʻir guruch', 'Қўнғир гуруч', 'kg', null, null, null, true, 337, 7.4, 1.8, 72.9),
  ('Крупы, мука и бобовые', 'Гречка', 'Grechka', 'Гречка', 'kg', null, null, null, true, 313, 12.6, 3.3, 57.1),
  ('Крупы, мука и бобовые', 'Булгур', 'Bulgur', 'Булгур', 'kg', null, null, null, true, 342, 12.3, 1.3, 57.6),
  ('Крупы, мука и бобовые', 'Киноа', 'Kinoa', 'Киноа', 'kg', null, null, null, true, 368, 14.1, 6.1, 57.2),
  ('Крупы, мука и бобовые', 'Овсяные хлопья', 'Suli yormasi', 'Сули ёрмаси', 'kg', null, null, null, true, 352, 12.3, 6.2, 61.8),
  ('Крупы, мука и бобовые', 'Перловка', 'Arpa yormasi', 'Арпа ёрмаси', 'kg', null, null, null, true, 315, 9.3, 1.1, 66.9),
  ('Крупы, мука и бобовые', 'Кускус', 'Kuskus', 'Кускус', 'kg', null, null, null, true, 376, 12.8, 0.6, 72.4),
  ('Крупы, мука и бобовые', 'Мука пшеничная', 'Bugʻdoy uni', 'Буғдой уни', 'kg', null, null, null, true, 334, 10.3, 1.1, 70),
  ('Крупы, мука и бобовые', 'Макароны из твёрдых сортов', 'Qattiq bugʻdoy makaroni', 'Қаттиқ буғдой макарони', 'kg', null, null, null, true, 344, 12, 1.5, 70),
  ('Крупы, мука и бобовые', 'Чечевица красная', 'Qizil yasmiq', 'Қизил ясмиқ', 'kg', null, null, 'legume', true, 314, 24, 1.5, 42.7),
  ('Крупы, мука и бобовые', 'Чечевица зелёная', 'Yashil yasmiq', 'Яшил ясмиқ', 'kg', null, null, 'legume', true, 295, 24, 1.5, 46.3),
  ('Крупы, мука и бобовые', 'Нут', 'Noʻxat', 'Нўхат', 'kg', null, null, 'legume', true, 364, 19.3, 6, 60.7),
  ('Крупы, мука и бобовые', 'Маш', 'Mosh', 'Мош', 'kg', null, null, 'legume', true, 300, 23.5, 2, 46),
  ('Крупы, мука и бобовые', 'Фасоль красная', 'Qizil loviya', 'Қизил ловия', 'kg', null, null, 'legume', true, 298, 21, 2, 47),
  ('Орехи, семена и сухофрукты', 'Грецкий орех', 'Yongʻoq', 'Ёнғоқ', 'kg', null, null, null, true, 654, 15.2, 65.2, 7),
  ('Орехи, семена и сухофрукты', 'Миндаль', 'Bodom', 'Бодом', 'kg', null, null, null, true, 609, 18.6, 57.7, 16.2),
  ('Орехи, семена и сухофрукты', 'Кешью', 'Keshyu', 'Кешью', 'kg', null, null, null, true, 600, 18.5, 48.5, 22.5),
  ('Орехи, семена и сухофрукты', 'Фундук', 'Funduq', 'Фундуқ', 'kg', null, null, null, true, 651, 13, 62.6, 9.3),
  ('Орехи, семена и сухофрукты', 'Арахис', 'Yeryongʻoq', 'Ерёнғоқ', 'kg', null, null, null, true, 552, 26.3, 45.2, 9.9),
  ('Орехи, семена и сухофрукты', 'Семена тыквы', 'Qovoq urugʻi', 'Қовоқ уруғи', 'kg', null, null, null, true, 556, 24.5, 45.8, 4.7),
  ('Орехи, семена и сухофрукты', 'Кунжут', 'Kunjut', 'Кунжут', 'kg', null, null, null, true, 565, 19.4, 48.7, 12.2),
  ('Орехи, семена и сухофрукты', 'Семена чиа', 'Chia urugʻi', 'Чиа уруғи', 'kg', null, null, null, true, 486, 16.5, 30.7, 42.1),
  ('Орехи, семена и сухофрукты', 'Семена льна', 'Zigʻir urugʻi', 'Зиғир уруғи', 'kg', null, null, null, true, 534, 18.3, 42.2, 28.9),
  ('Орехи, семена и сухофрукты', 'Изюм', 'Mayiz', 'Майиз', 'kg', null, null, 'grape', true, 264, 2.9, 0.6, 66),
  ('Орехи, семена и сухофрукты', 'Курага', 'Oʻrik qoqi', 'Ўрик қоқи', 'kg', null, null, 'apple', true, 232, 5.2, 0.3, 51),
  ('Орехи, семена и сухофрукты', 'Чернослив', 'Olxoʻri qoqi', 'Олхўри қоқи', 'kg', null, null, 'apple', true, 231, 2.3, 0.7, 57.5),
  ('Орехи, семена и сухофрукты', 'Финики', 'Arab xurmosi', 'Араб хурмоси', 'kg', null, null, 'apple', true, 274, 2.5, 0.5, 69.2),
  ('Масла и соусы', 'Масло подсолнечное', 'Kungaboqar yogʻi', 'Кунгабоқар ёғи', 'l', null, null, null, false, 827, 0, 91.9, 0),
  ('Масла и соусы', 'Масло хлопковое', 'Paxta yogʻi', 'Пахта ёғи', 'l', null, null, null, false, 827, 0, 91.9, 0),
  ('Масла и соусы', 'Масло оливковое', 'Zaytun moyi', 'Зайтун мойи', 'l', null, null, null, true, 824, 0, 91.6, 0),
  ('Масла и соусы', 'Соевый соус', 'Soya sousi', 'Соя соуси', 'l', null, null, 'sauce', true, 55, 7, 0, 6.5),
  ('Масла и соусы', 'Томатная паста', 'Tomat pastasi', 'Томат пастаси', 'kg', null, null, 'sauce', true, 82, 4.3, 0.5, 18.9),
  ('Масла и соусы', 'Горчица', 'Xantal', 'Хантал', 'kg', null, null, 'sauce', true, 162, 9.9, 12.7, 5.3),
  ('Масла и соусы', 'Тахини (кунжутная паста)', 'Taxini (kunjut pastasi)', 'Тахини (кунжут пастаси)', 'kg', null, null, 'sauce', true, 595, 17, 53.8, 21.2),
  ('Масла и соусы', 'Уксус яблочный', 'Olma sirkasi', 'Олма сиркаси', 'l', null, null, 'drop', false, 21, 0, 0, 0.9),
  ('Специи и приправы', 'Соль', 'Tuz', 'Туз', 'kg', null, null, null, false, 0, 0, 0, 0),
  ('Специи и приправы', 'Перец чёрный молотый', 'Qora murch', 'Қора мурч', 'kg', null, null, null, false, 251, 10.4, 3.3, 38.7),
  ('Специи и приправы', 'Перец красный молотый', 'Qizil murch', 'Қизил мурч', 'kg', null, null, null, false, 282, 13.5, 14.3, 49.7),
  ('Специи и приправы', 'Зира', 'Zira', 'Зира', 'kg', null, null, null, false, 375, 17.8, 22.3, 44.2),
  ('Специи и приправы', 'Паприка', 'Paprika', 'Паприка', 'kg', null, null, null, false, 282, 14.1, 12.9, 53.9),
  ('Специи и приправы', 'Куркума', 'Zarchava', 'Зарчава', 'kg', null, null, null, false, 312, 9.7, 3.3, 67.1),
  ('Специи и приправы', 'Корица', 'Doljin', 'Должин', 'kg', null, null, null, false, 247, 4, 1.2, 80.6),
  ('Специи и приправы', 'Кориандр (семена)', 'Kashnich urugʻi', 'Кашнич уруғи', 'kg', null, null, null, false, 298, 12.4, 17.8, 55),
  ('Специи и приправы', 'Лавровый лист', 'Dafna bargi', 'Дафна барги', 'kg', null, null, 'herb', false, 313, 7.6, 8.4, 75),
  ('Хлеб и выпечка', 'Лепёшка', 'Non', 'Нон', 'pcs', null, 250, null, true, 264, 8.5, 1.5, 54),
  ('Хлеб и выпечка', 'Хлеб цельнозерновой', 'Butun donli non', 'Бутун донли нон', 'pcs', null, 400, null, true, 247, 13, 3.4, 41.3),
  ('Хлеб и выпечка', 'Лаваш', 'Lavash', 'Лаваш', 'pcs', null, 90, null, true, 236, 7.9, 1, 47.6),
  ('Хлеб и выпечка', 'Тортилья цельнозерновая', 'Butun donli tortilya', 'Бутун донли тортилья', 'pack', 6, 40, null, true, 300, 9, 7, 48),
  ('Хлеб и выпечка', 'Хлебцы цельнозерновые', 'Xlebsi (butun donli)', 'Хлебцы (бутун донли)', 'pack', 10, 10, null, true, 310, 11, 2.7, 58),
  ('Упаковка', 'Контейнер 500 мл', 'Konteyner 500 ml', 'Контейнер 500 мл', 'pcs', null, 15, null, false, 0, 0, 0, 0),
  ('Упаковка', 'Контейнер 750 мл', 'Konteyner 750 ml', 'Контейнер 750 мл', 'pcs', null, 18, null, false, 0, 0, 0, 0),
  ('Упаковка', 'Контейнер для супа 500 мл', 'Shoʻrva idishi 500 ml', 'Шўрва идиши 500 мл', 'pcs', null, 12, null, false, 0, 0, 0, 0),
  ('Упаковка', 'Крышка для контейнера', 'Konteyner qopqogʻi', 'Контейнер қопқоғи', 'pcs', null, 6, null, false, 0, 0, 0, 0),
  ('Упаковка', 'Этикетки', 'Yorliqlar', 'Ёрлиқлар', 'pack', 1000, 0.5, 'label', false, 0, 0, 0, 0),
  ('Упаковка', 'Пакеты для доставки', 'Yetkazish paketlari', 'Етказиш пакетлари', 'pack', 100, 8, 'bag', false, 0, 0, 0, 0),
  ('Упаковка', 'Одноразовые приборы', 'Bir martalik vilka-qoshiq', 'Бир марталик вилка-қошиқ', 'pack', 100, 4, 'utensils', false, 0, 0, 0, 0),
  ('Прочее', 'Вода питьевая', 'Ichimlik suvi', 'Ичимлик суви', 'l', null, null, 'water', false, 0, 0, 0, 0),
  ('Прочее', 'Мёд', 'Asal', 'Асал', 'kg', null, null, 'sweet', true, 304, 0.8, 0, 81.5),
  ('Прочее', 'Какао-порошок', 'Kakao kukuni', 'Какао кукуни', 'kg', null, null, 'coffee', true, 289, 24.2, 15, 10.2),
  ('Прочее', 'Горький шоколад', 'Achchiq shokolad', 'Аччиқ шоколад', 'kg', null, null, 'cookie', true, 539, 6.2, 35.4, 48.2),
  ('Прочее', 'Сахар', 'Shakar', 'Шакар', 'kg', null, null, 'sweet', false, 398, 0, 0, 99.8),
  ('Прочее', 'Желатин', 'Jelatin', 'Желатин', 'kg', null, null, null, false, 355, 87.2, 0.4, 0.7)
) as s(
  category, name_ru, name_uz, name_uzc, unit, pieces_per_unit, piece_weight_g, icon, show_on_site,
  kcal, protein, fat, carbs
)
join public.ingredient_categories c on c.name_ru = s.category
where not exists (
  select 1
  from public.ingredients i
  where i.archived_at is null
    and (lower(btrim(i.name_ru)) = lower(btrim(s.name_ru)) or lower(btrim(i.name_uz)) = lower(btrim(s.name_uz))
         -- Also the folded names (ё as е, any apostrophe), so "Свекла" or "Yong'oq" typed by hand is not doubled.
         or private.fold_search(btrim(i.name_ru)) = private.fold_search(btrim(s.name_ru))
         or private.fold_search(btrim(i.name_uz)) = private.fold_search(btrim(s.name_uz)))
);

-- ---------- 5. ingredient_prices_save ----------
-- The price sheet's one save: p_prices = [{ id, price }], price a whole number of UZS per purchase unit (above 0, at
-- most 100 000 000 000, as the usual_price check) or null to clear it. At most 500 items, each id once.
--   bad_request (22023)   not an array, more than 500 items, an item that is not { id, price }, an id twice
--   bad_price (22023)     a price that is not a whole number in range; detail: that ingredient's id
--   not_found (P0002)     an id that is no ingredient; detail: that id
-- Archived ingredients are accepted (their price is kept for old receipts' comparisons). Only rows whose price really
-- changes are written; they are locked first in id order, so two sheets saved at the same moment wait for each other
-- instead of deadlocking. Returns how many prices changed. One audit line (0019) when anything changed:
--   catalog · changed · ingredients:prices · { count, items: [{ name_ru, name_uz, from, to }] (the first 20 by Russian
--   name; from or to left out when there was or is no price), more (how many are not listed) }
-- The audit log is the owner's to read; a manager's save shows there under the manager's name.
create or replace function public.ingredient_prices_save(p_prices jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_raw jsonb;
  v_id uuid;
  v_num numeric;
  v_ids uuid[] := '{}';
  v_prices bigint[] := '{}';
  v_missing uuid;
  v_changed int;
  v_items jsonb;
begin
  if not private.can_handle_stock() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_prices is null or jsonb_typeof(p_prices) <> 'array' or jsonb_array_length(p_prices) > 500 then
    raise exception 'bad_request' using errcode = '22023';
  end if;

  for v_item in select e.value from jsonb_array_elements(p_prices) e loop
    if jsonb_typeof(v_item) <> 'object' or not (v_item ? 'id') or not (v_item ? 'price') then
      raise exception 'bad_request' using errcode = '22023';
    end if;
    begin
      v_id := (v_item ->> 'id')::uuid;
    exception
      when invalid_text_representation then
        raise exception 'bad_request' using errcode = '22023';
    end;
    if v_id is null or v_id = any (v_ids) then
      raise exception 'bad_request' using errcode = '22023';
    end if;

    v_raw := v_item -> 'price';
    if jsonb_typeof(v_raw) = 'null' then
      v_num := null;
    elsif jsonb_typeof(v_raw) = 'number' then
      v_num := v_raw::numeric;
      if v_num <> trunc(v_num) or v_num <= 0 or v_num > 100000000000 then
        raise exception 'bad_price' using errcode = '22023', detail = v_id::text;
      end if;
    else
      raise exception 'bad_price' using errcode = '22023', detail = v_id::text;
    end if;

    v_ids := v_ids || v_id;
    v_prices := v_prices || v_num::bigint;
  end loop;

  select u.id into v_missing
  from unnest(v_ids) as u(id)
  where not exists (select 1 from public.ingredients i where i.id = u.id)
  limit 1;
  if v_missing is not null then
    raise exception 'not_found' using errcode = 'P0002', detail = v_missing::text;
  end if;

  perform 1 from public.ingredients i where i.id = any (v_ids) order by i.id for update;

  -- After the lock, so the old prices read here are the ones being replaced.
  with x as (
    select u.id, u.price, i.usual_price as old_price, i.name_ru, i.name_uz
    from unnest(v_ids, v_prices) as u(id, price)
    join public.ingredients i on i.id = u.id
    where i.usual_price is distinct from u.price
  ),
  done as (
    update public.ingredients i
    set usual_price = x.price
    from x
    where i.id = x.id
    returning i.id
  ),
  listed as (
    select x.*, row_number() over (order by x.name_ru, x.id) as n
    from x
    join done on done.id = x.id
  )
  select
    count(*)::int,
    coalesce(
      jsonb_agg(
        jsonb_build_object('name_ru', l.name_ru, 'name_uz', l.name_uz, 'from', l.old_price, 'to', l.price)
        order by l.n
      ) filter (where l.n <= 20),
      '[]'::jsonb
    )
  into v_changed, v_items
  from listed l;

  if v_changed > 0 then
    perform private.write_audit(
      'catalog',
      'changed',
      'ingredients:prices',
      jsonb_build_object('count', v_changed, 'items', v_items, 'more', greatest(v_changed - 20, 0))
    );
  end if;

  return v_changed;
end;
$$;

revoke all on function public.ingredient_prices_save(jsonb) from public, anon;
grant execute on function public.ingredient_prices_save(jsonb) to authenticated;
