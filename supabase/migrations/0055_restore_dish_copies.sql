-- A main dish switched back on, or restored from the archive, brings its level copies back
-- (docs/plans/review-high-fixes.md, slice 2).
--
-- Until now private.sync_dish_copies (0050 §4, its only definition before this one) only ever took copies away: a main
-- dish switched off or archived did the same to its copies, and switching it on or restoring it left them off and
-- archived.
--
-- Additive: one function replaced. No row is changed, nothing is dropped; the trigger dishes_sync_copies stays as it is
-- (it already fires on active and archived_at).
--
-- The words, photo, ingredient text, allergens and verified flag follow as before. What is new:
--
--   archived_at  The copies archived with the main dish carry its own archived_at, to the microsecond, and are restored
--                with it. A copy archived by itself has a time of its own: archiving the main dish no longer overwrites
--                that time, so the copy stays archived when the main dish comes back.
--   active       Main dish off, or the copy archived: the copy is off. Main dish switched off -> on: ALL its copies that
--                are not archived go on, also one that staff had switched off by itself before. Nothing stored tells such
--                a copy apart from those switched off with the main dish (updated_at is rewritten by every later save),
--                and the plan accepts this. While the main dish stays on, a copy switched off by itself stays off
--                whatever else is saved on the main dish.
--
-- A dish restored from the archive is off until someone switches it on (0023), and so are its copies: they come out of
-- the archive with it and go on with it.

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
  -- Every value is worked out from the copy's own row (c), so a change to a copy saved at the same moment is not lost.
  --   archived_at: a copy not archived, or archived with the main dish, follows it; one archived by itself keeps its time.
  --   active: never on while the copy stays archived (dishes_archived_not_active, 0023).
  update public.dishes c set
    name_ru = new.name_ru, name_uz = new.name_uz, name_uzc = new.name_uzc, name_en = new.name_en,
    photo_url = new.photo_url,
    ingredients_ru = new.ingredients_ru, ingredients_uz = new.ingredients_uz,
    ingredients_uzc = new.ingredients_uzc, ingredients_en = new.ingredients_en,
    allergens = new.allergens, verified = new.verified,
    archived_at = case when c.archived_at is null or c.archived_at = old.archived_at then new.archived_at else c.archived_at end,
    active = coalesce(new.active and (c.active or not old.active) and (c.archived_at is null or c.archived_at = old.archived_at), false),
    updated_at = now()
  where c.base_dish_id = new.id
    and (c.name_ru, c.name_uz, c.name_uzc, c.name_en, c.photo_url, c.ingredients_ru, c.ingredients_uz,
         c.ingredients_uzc, c.ingredients_en, c.allergens, c.verified, c.archived_at, c.active)
        is distinct from
        (new.name_ru, new.name_uz, new.name_uzc, new.name_en, new.photo_url, new.ingredients_ru, new.ingredients_uz,
         new.ingredients_uzc, new.ingredients_en, new.allergens, new.verified,
         case when c.archived_at is null or c.archived_at = old.archived_at then new.archived_at else c.archived_at end,
         coalesce(new.active and (c.active or not old.active) and (c.archived_at is null or c.archived_at = old.archived_at), false));
  return null;
end;
$$;

revoke all on function private.sync_dish_copies() from public;
