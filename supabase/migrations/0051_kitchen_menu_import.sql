-- The kitchen menu import (docs/plans/kitchen-pdf-menu.md): one call that loads the per-level recipes and the 10-day
-- menu of TAOMIQ_Kitchen.pdf (14 Dec 2026), run by scripts/kitchen-menu/import.mjs with the server's secret key.
--
-- Additive: one new function, executable by service_role only (never anon or authenticated). It writes nothing unless
-- called with p_dry_run = false; a dry run does every step inside a sub-transaction, reads the summary and rolls it all
-- back. Re-runnable: dishes, cards and copies are matched by name, code and (main dish, level); lines and the 13
-- levels' menu rows are replaced. The first real run keeps the menu it replaces in private.menu_backup_20261214_items
-- and private.menu_backup_20261214_skips (never overwritten by a later run).
--
-- What one real run does, in one transaction:
--   1. guards: every ingredient and main dish named exists once, and the 13 calorie levels are on sale;
--   2. backup of menu_items and menu_skips (first run only);
--   3. (no new ingredient: the pies' 5–10 g of baking powder a batch is named in the method, not costed);
--   4. adds the pie dishes Д-01 and Д-02 with their batch cards if missing;
--   5. sets the kitchen code on the main dishes;
--   6. upserts one level copy per dish and level (dishes.base_dish_id / level_variant_id, 0050) with its own card,
--      grams per portion and nutrition per 100 g from the PDF;
--   7. replaces the 13 levels' menu (days 1..30: days 11..30 repeat days 1..10) and clears their menu_skips.
-- Telegram change notices are not queued: no signed-in staff member makes the change (0042).

create or replace function public.import_kitchen_menu(p_payload jsonb, p_dry_run boolean default true)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set client_min_messages = 'warning'
as $fn$
declare
  v_missing text;
  v_dupes text;
  v_levels int;
  v_summary jsonb;
begin
  if p_payload is null or p_payload->>'source' is distinct from 'TAOMIQ_Kitchen.pdf' then
    raise exception 'import: unknown payload' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.import_kitchen_menu'));
  begin
    drop table if exists imp_payload, imp_codes, imp_copies, imp_lines, imp_pie_lines, imp_menu, imp_before, imp_targets, imp_menu_ids;
    create temp table imp_payload on commit drop as select p_payload as j;
create temp table imp_codes on commit drop as select key as code, value #>> '{}' as name_ru from imp_payload, jsonb_each(j->'codes');
create temp table imp_copies on commit drop as
  select c->>0 as code, j->'levels'->((c->>1)::int)->>0 as prog, (j->'levels'->((c->>1)::int)->>1)::int as kcal,
         (c->>2)::int as yld, (c->>3)::numeric as k, (c->>4)::numeric as p, (c->>5)::numeric as f, (c->>6)::numeric as c, c->7 as ls
  from imp_payload, jsonb_array_elements(j->'copies') c;
create temp table imp_lines on commit drop as
  select x.code, x.prog, x.kcal, j->'ings'->((l->>0)::int)->>0 as ing, j->'ings'->((l->>0)::int)->>1 as unit,
         (l->>1)::numeric as qty, (o - 1)::int as sort
  from imp_copies x, imp_payload, jsonb_array_elements(x.ls) with ordinality as e(l, o);
create temp table imp_pie_lines on commit drop as
  select c->>0 as code, j->'ings'->((c->>1)::int)->>0 as ing, j->'ings'->((c->>1)::int)->>1 as unit, (c->>2)::numeric as qty,
         (row_number() over (partition by c->>0) - 1)::int as sort
  from imp_payload, jsonb_array_elements(j->'pies') c;
create temp table imp_menu on commit drop as
  select j->'levels'->((l->>0)::int)->>0 as prog, (j->'levels'->((l->>0)::int)->>1)::int as kcal,
         (m->>0)::int + 10 * r as cycle_day, m->>1 as slot, m->>2 as code, (l->>1)::int as weight_g
  from imp_payload, jsonb_array_elements(j->'menu') m, jsonb_array_elements(m->3) l, generate_series(0, 2) r;
-- ---------- guards ----------
  select string_agg(distinct n, ', ') into v_missing from (
    select ing as n from imp_lines union select ing from imp_pie_lines
  ) x where not exists (select 1 from public.ingredients i where i.name_ru = x.n and i.archived_at is null);
  if v_missing is not null then raise exception 'import: ingredients not found: %', v_missing; end if;
  select string_agg(c.name_ru, ', ') into v_missing from imp_codes c
    where not exists (select 1 from public.dishes d where d.name_ru = c.name_ru and d.base_dish_id is null and d.archived_at is null);
  if v_missing is not null then raise exception 'import: dishes not found: %', v_missing; end if;
  select string_agg(name_ru, ', ') into v_dupes from (select d.name_ru from public.dishes d join imp_codes c on c.name_ru = d.name_ru
    where d.base_dish_id is null and d.archived_at is null group by d.name_ru having count(*) > 1) x;
  if v_dupes is not null then raise exception 'import: dish names not unique: %', v_dupes; end if;
  select count(*) into v_levels from (select distinct prog, kcal from imp_menu) m
    join public.programs p on p.slug = m.prog join public.program_variants v on v.program_id = p.id and v.kcal = m.kcal and v.archived_at is null;
  if v_levels <> 13 then raise exception 'import: expected 13 calorie levels, found %', v_levels; end if;

-- ---------- backup of the menu being replaced (kept once: a re-run never overwrites it) ----------
  if to_regclass('private.menu_backup_20261214_items') is null then
    create table private.menu_backup_20261214_items as select * from public.menu_items;
    create table private.menu_backup_20261214_skips as select * from public.menu_skips;
    revoke all on private.menu_backup_20261214_items, private.menu_backup_20261214_skips from public, anon, authenticated;
  end if;

create temp table imp_before on commit drop as
select (select count(*) from public.dishes where base_dish_id is not null) copies,
       (select count(*) from public.menu_items) menu_items,
       (select count(*) from public.dishes where code is not null) coded;

-- ---------- pies: two new dishes with their batch cards ----------
-- the two pie dishes (Д-01, Д-02): inserted once, then their batch card kept as given
insert into public.dishes (code, name_ru, name_uz, name_en, default_weight_g, kcal_100, protein_100, fat_100, carbs_100,
  ingredients_ru, ingredients_uz, ingredients_en, allergens, verified)
select x->>'code', x->>'ru', x->>'uz', x->>'en', 70, (x->>'k')::numeric, (x->>'p')::numeric, (x->>'f')::numeric, (x->>'c')::numeric,
  x->>'ing_ru', x->>'ing_uz', x->>'ing_en', array['gluten', 'milk', 'egg'], true
from jsonb_array_elements(p_payload->'pie_dishes') x
where not exists (select 1 from public.dishes d where d.code = x->>'code' and d.base_dish_id is null);
insert into public.tech_cards (dish_id, batch_output_g, method)
select d.id, (x->>'batch')::int, x->>'method'
from jsonb_array_elements(p_payload->'pie_dishes') x join public.dishes d on d.code = x->>'code' and d.base_dish_id is null
on conflict (dish_id) do update set batch_output_g = excluded.batch_output_g, method = excluded.method, updated_at = now();
insert into imp_codes select x->>'code', x->>'ru' from jsonb_array_elements(p_payload->'pie_dishes') x;
delete from public.tech_card_lines l using public.dishes d
 where l.dish_id = d.id and d.base_dish_id is null and d.code in (select distinct code from imp_pie_lines);
insert into public.tech_card_lines (dish_id, ingredient_id, quantity, unit, sort)
select d.id, i.id, x.qty, x.unit, x.sort
from imp_pie_lines x
join public.dishes d on d.code = x.code and d.base_dish_id is null
join public.ingredients i on i.name_ru = x.ing and i.archived_at is null;

-- ---------- codes on the main dishes ----------
update public.dishes d set code = c.code
from imp_codes c
where c.code not like 'Д-%' and d.name_ru = c.name_ru and d.base_dish_id is null and d.archived_at is null and d.code is distinct from c.code;

-- ---------- one recipe copy per dish and calorie level ----------
create temp table imp_targets on commit drop as
select x.*, b.id as base_id, v.id as variant_id
from imp_copies x
join imp_codes c on c.code = x.code
join public.dishes b on b.name_ru = c.name_ru and b.base_dish_id is null and b.archived_at is null
join public.programs p on p.slug = x.prog
join public.program_variants v on v.program_id = p.id and v.kcal = x.kcal and v.archived_at is null;

insert into public.dishes (base_dish_id, level_variant_id, code, name_ru, name_uz, name_uzc, name_en, photo_url,
  ingredients_ru, ingredients_uz, ingredients_uzc, ingredients_en, allergens, verified, active,
  default_weight_g, kcal_100, protein_100, fat_100, carbs_100, nutrition_from_card)
select t.base_id, t.variant_id, t.code, b.name_ru, b.name_uz, b.name_uzc, b.name_en, b.photo_url,
  b.ingredients_ru, b.ingredients_uz, b.ingredients_uzc, b.ingredients_en, b.allergens, b.verified, true,
  t.yld, t.k, t.p, t.f, t.c, false
from imp_targets t join public.dishes b on b.id = t.base_id
on conflict (base_dish_id, level_variant_id) do update set
  code = excluded.code, default_weight_g = excluded.default_weight_g, kcal_100 = excluded.kcal_100,
  protein_100 = excluded.protein_100, fat_100 = excluded.fat_100, carbs_100 = excluded.carbs_100,
  nutrition_from_card = false, archived_at = null, active = true, updated_at = now();

insert into public.tech_cards (dish_id, batch_output_g, method, notes)
select d.id, t.yld, coalesce(bc.method, ''), 'Карта уровня ' || upper(t.prog) || ' ' || t.kcal || ' из свода для кухни (14.12.2026): закладка нетто на одну порцию.'
from imp_targets t
join public.dishes d on d.base_dish_id = t.base_id and d.level_variant_id = t.variant_id
left join public.tech_cards bc on bc.dish_id = t.base_id
on conflict (dish_id) do update set batch_output_g = excluded.batch_output_g, method = excluded.method, notes = excluded.notes, updated_at = now();

delete from public.tech_card_lines l using public.dishes d where l.dish_id = d.id and d.base_dish_id is not null
  and d.code in (select distinct code from imp_copies);
insert into public.tech_card_lines (dish_id, ingredient_id, quantity, unit, sort)
select d.id, i.id, x.qty, x.unit, x.sort
from imp_lines x
join imp_targets t on t.code = x.code and t.prog = x.prog and t.kcal = x.kcal
join public.dishes d on d.base_dish_id = t.base_id and d.level_variant_id = t.variant_id
join public.ingredients i on i.name_ru = x.ing and i.archived_at is null;

-- ---------- the menu: replaced for the 13 levels, days 1..30 (days 11..30 repeat 1..10) ----------
create temp table imp_menu_ids on commit drop as
select v.id as variant_id, m.cycle_day, m.slot::public.meal_slot as slot, m.weight_g,
  coalesce(
    (select d.id from imp_codes c join public.dishes b on b.name_ru = c.name_ru and b.base_dish_id is null and b.archived_at is null
       join public.dishes d on d.base_dish_id = b.id and d.level_variant_id = v.id where c.code = m.code),
    (select d.id from public.dishes d where m.code like 'Д-%' and d.code = m.code and d.base_dish_id is null and d.archived_at is null
       order by d.created_at limit 1)
  ) as dish_id
from imp_menu m
join public.programs p on p.slug = m.prog
join public.program_variants v on v.program_id = p.id and v.kcal = m.kcal and v.archived_at is null;

  if exists (select 1 from imp_menu_ids where dish_id is null) then raise exception 'import: a menu row has no dish'; end if;

delete from public.menu_skips where cycle_day between 1 and 30 and variant_id in (select distinct variant_id from imp_menu_ids);
delete from public.menu_items where cycle_day between 1 and 30 and variant_id in (select distinct variant_id from imp_menu_ids);
insert into public.menu_items (variant_id, cycle_day, slot, dish_id, weight_g)
select variant_id, cycle_day, slot, dish_id, weight_g from imp_menu_ids;


    v_summary := (select json_build_object(
  'before', (select row_to_json(b) from imp_before b),
  'after', json_build_object(
    'copies', (select count(*) from public.dishes where base_dish_id is not null),
    'copy_lines', (select count(*) from public.tech_card_lines l join public.dishes d on d.id = l.dish_id where d.base_dish_id is not null),
    'menu_items', (select count(*) from public.menu_items),
    'coded_dishes', (select count(*) from public.dishes where code is not null and base_dish_id is null),
    'pies', (select count(*) from public.dishes where code like 'Д-%' and base_dish_id is null)),
  'unpriced_ingredients', (select json_agg(distinct i.name_ru) from public.tech_card_lines l join public.dishes d on d.id = l.dish_id
      join public.ingredients i on i.id = l.ingredient_id where i.usual_price is null
      and l.dish_id in (select dish_id from public.menu_items where cycle_day between 1 and 30)),
  'days_not_full', (select count(*) from public.program_variants v cross join generate_series(1, 30) g
      where v.archived_at is null and not private.menu_day_full(v.id, g, v.meals_per_day)),
  'day1_balance1800', (select json_agg(json_build_object('slot', m.slot, 'dish', d.name_ru, 'g', m.weight_g,
      'kcal', round(m.weight_g * d.kcal_100 / 100)) order by m.slot)
    from public.menu_items m join public.dishes d on d.id = m.dish_id join public.program_variants v on v.id = m.variant_id
    join public.programs p on p.id = v.program_id where p.slug = 'balance' and v.kcal = 1800 and m.cycle_day = 1),
  'day_kcal_range', (select json_agg(x order by x->>'level') from (select json_build_object('level', p.slug || ' ' || v.kcal,
      'min', min(t), 'max', max(t)) x from (
        select m.variant_id, m.cycle_day, round(sum(m.weight_g * d.kcal_100 / 100)) t from public.menu_items m join public.dishes d on d.id = m.dish_id
        group by 1, 2) s join public.program_variants v on v.id = s.variant_id join public.programs p on p.id = v.program_id
      group by p.slug, v.kcal) y)
));
    if coalesce(p_dry_run, true) then
      raise exception 'dry_run' using errcode = 'P0001';
    end if;
  exception
    when raise_exception then
      if sqlerrm <> 'dry_run' then
        raise;
      end if;
  end;
  return jsonb_build_object('dry_run', p_dry_run, 'summary', v_summary);
end;
$fn$;

revoke all on function public.import_kitchen_menu(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.import_kitchen_menu(jsonb, boolean) to service_role;
