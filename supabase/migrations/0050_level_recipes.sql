-- Per-level recipes for the kitchen menu (docs/plans/kitchen-pdf-menu.md).
--
-- The kitchen's summary (TAOMIQ_Kitchen.pdf, 14 Dec 2026) gives each dish its own grams of each ingredient for every
-- calorie level, not one recipe scaled. A level's recipe is kept as a hidden copy of the dish: its own row in
-- public.dishes with its own tech card, linked to the main dish and the level. Every reader that already works from a
-- dish's tech card (costs, kitchen sheets, ration needs, the Telegram card, the site) follows without a change.
--
-- Additive: three nullable columns, two checks that every existing row passes (all three columns are null), one unique
-- index, one plain index, two new triggers, and two existing check functions redefined (5, 6) with an extra rule that
-- no existing row meets (there are no copies yet). No row is changed.
--
--   1. dishes.code              the kitchen's dish code (З-31, Г-02, С-06, Д-01), shown to staff; free text up to 12.
--   2. dishes.base_dish_id      the main dish a level copy belongs to (null on a main dish). on delete cascade: a main
--                               dish that can be deleted takes its copies with it (a copy on the menu still blocks it,
--                               menu_items.dish_id is on delete restrict).
--   3. dishes.level_variant_id  the calorie level the copy is for (null on a main dish). on delete cascade likewise.
--      Both set or both null; a copy is never the main dish of another copy; one copy per main dish and level.
--   4. Trigger dishes_sync_copies: a change of a main dish's names, photo, ingredient text, allergens or verified flag
--      is copied to its level copies, so the site and the kitchen read the same words. Grams, nutrition, code and the
--      card stay the copy's own. Archiving or switching off a main dish does the same to its copies.
--   5. private.check_dish_archive (latest: 0046): a main dish whose copies are on a live level's menu cannot be archived
--      either (dish_on_menu, counting the copies' places).
--   6. private.check_menu_dish (latest: 0023): a level copy goes only on its own level's menu (dish_wrong_level).

alter table public.dishes add column code text check (code is null or char_length(code) between 1 and 12);
alter table public.dishes add column base_dish_id uuid references public.dishes (id) on delete cascade;
alter table public.dishes add column level_variant_id uuid references public.program_variants (id) on delete cascade;

alter table public.dishes add constraint dishes_level_copy_pair
  check ((base_dish_id is null) = (level_variant_id is null));
alter table public.dishes add constraint dishes_level_copy_not_self check (base_dish_id is distinct from id);

-- One copy per main dish and level (on conflict target of the import). Main dishes (both null) are not constrained.
create unique index dishes_base_level_key on public.dishes (base_dish_id, level_variant_id);
create index dishes_level_variant_idx on public.dishes (level_variant_id) where level_variant_id is not null;

-- A copy's main dish must be a main dish itself.
create or replace function private.check_dish_copy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.base_dish_id is not null
     and (exists (select 1 from public.dishes b where b.id = new.base_dish_id and b.base_dish_id is not null)
          or exists (select 1 from public.dishes c where c.base_dish_id = new.id)) then
    raise exception 'copy_of_copy' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function private.check_dish_copy() from public;

create trigger dishes_check_copy
  before insert or update of base_dish_id on public.dishes
  for each row execute function private.check_dish_copy();

-- A main dish's words, photo and allergens follow to its copies.
create or replace function private.sync_dish_copies()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.base_dish_id is not null then
    return null;
  end if;
  update public.dishes c set
    name_ru = new.name_ru, name_uz = new.name_uz, name_uzc = new.name_uzc, name_en = new.name_en,
    photo_url = new.photo_url,
    ingredients_ru = new.ingredients_ru, ingredients_uz = new.ingredients_uz,
    ingredients_uzc = new.ingredients_uzc, ingredients_en = new.ingredients_en,
    allergens = new.allergens, verified = new.verified,
    archived_at = coalesce(new.archived_at, c.archived_at), active = c.active and new.active, updated_at = now()
  where c.base_dish_id = new.id
    and (c.name_ru, c.name_uz, c.name_uzc, c.name_en, c.photo_url, c.ingredients_ru, c.ingredients_uz,
         c.ingredients_uzc, c.ingredients_en, c.allergens, c.verified, c.archived_at, c.active)
        is distinct from
        (new.name_ru, new.name_uz, new.name_uzc, new.name_en, new.photo_url, new.ingredients_ru, new.ingredients_uz,
         new.ingredients_uzc, new.ingredients_en, new.allergens, new.verified,
         coalesce(new.archived_at, c.archived_at), c.active and new.active);
  return null;
end;
$$;

revoke all on function private.sync_dish_copies() from public;

create trigger dishes_sync_copies
  after update of name_ru, name_uz, name_uzc, name_en, photo_url, ingredients_ru, ingredients_uz, ingredients_uzc,
    ingredients_en, allergens, verified, archived_at, active on public.dishes
  for each row execute function private.sync_dish_copies();

-- ---------- 5. check_dish_archive (latest: 0046 §6): the copies' menu places count too ----------
create or replace function private.check_dish_archive()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_places int;
begin
  if new.archived_at is not null and old.archived_at is null then
    select count(*)::int into v_places
    from public.menu_items m
    join public.program_variants v on v.id = m.variant_id
    where (m.dish_id = new.id or m.dish_id in (select c.id from public.dishes c where c.base_dish_id = new.id))
      and v.archived_at is null;
    if v_places > 0 then
      raise exception 'dish_on_menu' using errcode = '55000', detail = v_places::text;
    end if;
    new.active := false;
  end if;
  return new;
end;
$$;
revoke all on function private.check_dish_archive() from public;

-- ---------- 6. check_menu_dish (latest: 0023): a copy only on its own level ----------
create or replace function private.check_menu_dish()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_archived timestamptz;
  v_level uuid;
begin
  select d.archived_at, d.level_variant_id into v_archived, v_level from public.dishes d where d.id = new.dish_id for share;
  if v_archived is not null then
    raise exception 'dish_archived' using errcode = '55000';
  end if;
  if v_level is not null and v_level <> new.variant_id then
    raise exception 'dish_wrong_level' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.check_menu_dish() from public;
