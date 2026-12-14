-- Up to eight meals a day (docs/plans/eight-meals.md), after 0047 (the three new meal_slot values).
--
-- Additive: CREATE OR REPLACE of three functions with the same signatures, outputs, security and grants. No table,
-- column, row, policy or grant is dropped; no DELETE, UPDATE or TRUNCATE of existing rows.
--   1. private.served_slots(int) (0046 §9b, never redefined since): the meals a count serves, for 3 to 8 (was: five
--      or more → the five). src/lib/admin/menu-board.ts servedSlots says the same:
--        3 → breakfast, lunch, dinner; 4 → + snack1; 5 → + snack2; 6 → + snack3; 7 → + breakfast2; 8 → + lunch2.
--      private.menu_day_full (0046 §9b), and through it private.cost_compute, public.ration_costs and
--      public.telegram_menu_costs (0046 §8, §10, §11), and the skip pruning trigger (private.prune_menu_skips) read it,
--      so a level with 6 to 8 meals needs its new meals for a full day from here on. Not redefined: they call it.
--      (program_variants.meals_per_day already allows 1 to 8, 0001; a level already set to 6 to 8 meals through the
--      owner's Programs form counted as five until now and counts its own meals from this migration.)
--   2. public.add_program_level(uuid, int, int, int) (0046 §5, never redefined since): meals 3 to 8 (was 3 to 5).
--   3. public.update_program_level(uuid, int, int) (0046 §5, never redefined since): meals 3 to 8 (was 3 to 5).
-- No other SQL lists the meals or orders them by name: ORDER BY slot follows the enum, which 0047 keeps in time order.

-- ---------- 1. private.served_slots (0046 §9b) ----------

-- The meals a meal count serves (src/lib/admin/menu-board.ts servedSlots), in time order: three or fewer → breakfast,
-- lunch and dinner; four → + the first snack; five → + the second snack; six → + the evening snack; seven → + the second
-- breakfast; eight or more → + the second lunch.
create or replace function private.served_slots(p_meals int)
returns public.meal_slot[]
language sql
immutable
set search_path = ''
as $$
  select case
    when p_meals >= 8 then
      array['breakfast', 'breakfast2', 'snack1', 'lunch', 'snack2', 'lunch2', 'dinner', 'snack3']::public.meal_slot[]
    when p_meals = 7 then array['breakfast', 'breakfast2', 'snack1', 'lunch', 'snack2', 'dinner', 'snack3']::public.meal_slot[]
    when p_meals = 6 then array['breakfast', 'snack1', 'lunch', 'snack2', 'dinner', 'snack3']::public.meal_slot[]
    when p_meals = 5 then array['breakfast', 'snack1', 'lunch', 'snack2', 'dinner']::public.meal_slot[]
    when p_meals = 4 then array['breakfast', 'snack1', 'lunch', 'dinner']::public.meal_slot[]
    else array['breakfast', 'lunch', 'dinner']::public.meal_slot[]
  end;
$$;

revoke all on function private.served_slots(int) from public, anon, authenticated;

-- ---------- 2 and 3. the level RPCs (0046 §5): meals 3 to 8 ----------
-- The 0046 bodies; only the meals' range changes (servedSlots serves at least breakfast, lunch and dinner, and at
-- most the eight meals).

create or replace function public.add_program_level(p_program_id uuid, p_kcal int, p_meals int, p_price int default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_archived timestamptz;
  v_id uuid;
begin
  if not private.can_edit_levels() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- The price is the owner's: anyone else adds a level at 0, hidden, until the owner prices it.
  if p_price is not null and not private.is_owner() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_program_id is null
     or p_kcal is null or p_kcal not between 500 and 6000
     or p_meals is null or p_meals not between 3 and 8
     or (p_price is not null and p_price < 0) then
    raise exception 'invalid_level' using errcode = '22023';
  end if;

  perform 1 from public.programs p where p.id = p_program_id for no key update;
  if not found then
    raise exception 'invalid_level' using errcode = '22023';
  end if;

  select v.archived_at into v_archived
  from public.program_variants v
  where v.program_id = p_program_id and v.kcal = p_kcal;
  if found then
    if v_archived is not null then
      raise exception 'duplicate_kcal_archived' using errcode = '23505';
    end if;
    raise exception 'duplicate_kcal' using errcode = '23505';
  end if;

  insert into public.program_variants (program_id, kcal, meals_per_day, price_per_day, sort, active)
  values (p_program_id, p_kcal, p_meals, coalesce(p_price, 0), 0, false)
  returning id into v_id;

  perform private.sort_program_levels(p_program_id);
  return v_id;
end;
$$;

revoke all on function public.add_program_level(uuid, int, int, int) from public, anon;
grant execute on function public.add_program_level(uuid, int, int, int) to authenticated;

create or replace function public.update_program_level(p_id uuid, p_kcal int, p_meals int)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_program uuid;
  v_row public.program_variants;
  v_live int;
  v_other timestamptz;
begin
  if not private.can_edit_levels() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_kcal is null or p_kcal not between 500 and 6000 or p_meals is null or p_meals not between 3 and 8 then
    raise exception 'invalid_level' using errcode = '22023';
  end if;

  -- The program first, then the level: the same order as add_program_level, so two calls never wait on each other.
  select v.program_id into v_program from public.program_variants v where v.id = p_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform 1 from public.programs p where p.id = v_program for no key update;
  select * into v_row from public.program_variants v where v.id = p_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_row.archived_at is not null then
    raise exception 'archived' using errcode = '55000';
  end if;
  if v_row.kcal = p_kcal and v_row.meals_per_day = p_meals then
    return;
  end if;
  -- A level on the site is the owner's to change: a manager asks the owner to take it off first.
  if v_row.active and not private.is_owner() then
    raise exception 'level_on_site' using errcode = '55000';
  end if;

  -- A paying customer keeps the level they bought: its calories and its meals.
  v_live := private.level_live_orders(p_id);
  if v_live > 0 then
    raise exception 'live_orders' using errcode = '55000', detail = v_live::text;
  end if;

  if v_row.kcal <> p_kcal then
    select v.archived_at into v_other
    from public.program_variants v
    where v.program_id = v_row.program_id and v.kcal = p_kcal and v.id <> p_id;
    if found then
      if v_other is not null then
        raise exception 'duplicate_kcal_archived' using errcode = '23505';
      end if;
      raise exception 'duplicate_kcal' using errcode = '23505';
    end if;
  end if;

  update public.program_variants v set kcal = p_kcal, meals_per_day = p_meals where v.id = p_id;
  if v_row.kcal <> p_kcal then
    perform private.sort_program_levels(v_row.program_id);
  end if;
end;
$$;

revoke all on function public.update_program_level(uuid, int, int) from public, anon;
grant execute on function public.update_program_level(uuid, int, int) to authenticated;
