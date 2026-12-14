-- Menu cycles up to 60 days (docs/plans/menu-cycle-length.md). 0049 made the length editable within 1..30; this
-- raises the cap to 60.
--
-- NOT PURELY ADDITIVE, READ FIRST: three check constraints are dropped and added again wider (§1). The old checks
-- allowed cycle days 1..30, the new ones 1..60, so every row that passed before passes now: no row is read differently,
-- changed or deleted. Plain drops (no "if exists"), so a constraint under another name fails the migration instead of
-- leaving the old, narrower check in place (as 0042 does for telegram_outbox_kind_check). Nothing else is dropped; no
-- DELETE, UPDATE or TRUNCATE of existing rows; no settings row is written.
--   1. Cycle-day checks 1..30 → 1..60 (drop, then add; the add validates the rows already there, all within 1..30):
--        menu_items_cycle_day_check  (public.menu_items.cycle_day, 0001)
--        menu_skips_cycle_day_check  (public.menu_skips.cycle_day, 0046 §9)
--        cost_days_cycle_day_check   (public.cost_days.cycle_day, 0038 §2a; a stored day's cycle day, which can now be
--                                     past 30)
--   2. The cap 30 → 60, CREATE OR REPLACE from their latest definition (0049; same signatures, security and grants, the
--      trigger settings_check_cycle_days of 0049 stays and calls the new body):
--        private.check_cycle_days_setting()  latest: 0049 §2   cycle_days a whole number 1..60 (was 1..30)
--        private.cycle_days()                latest: 0049 §3   a stored 31..60 is read (was: 30 instead)
--        public.set_menu_cycle(int)          latest: 0049 §5   invalid_cycle outside 1..60 (was 1..30)
-- The app reads the cap from MAX_CYCLE_DAYS (src/lib/data/types.ts): raise it to 60 with this migration.

-- ---------- 1. cycle-day checks 1..30 → 1..60 ----------
-- DROP CONSTRAINT: each is added again at once, wider; no row changes.

alter table public.menu_items drop constraint menu_items_cycle_day_check;
alter table public.menu_items add constraint menu_items_cycle_day_check check (cycle_day between 1 and 60);

alter table public.menu_skips drop constraint menu_skips_cycle_day_check;
alter table public.menu_skips add constraint menu_skips_cycle_day_check check (cycle_day between 1 and 60);

alter table public.cost_days drop constraint cost_days_cycle_day_check;
alter table public.cost_days add constraint cost_days_cycle_day_check check (cycle_day between 1 and 60);

-- ---------- 2a. private.check_cycle_days_setting (latest: 0049 §2) ----------
-- The 0049 body; 1..60 instead of 1..30.
create or replace function private.check_cycle_days_setting()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.key <> 'cycle_days' then
    return new;
  end if;
  -- Checked as text: a whole number written without a fraction or exponent (10, never 10.0 or 1e1).
  if jsonb_typeof(new.value) <> 'number'
     or (new.value #>> '{}') !~ '^[0-9]{1,2}$'
     or (new.value #>> '{}')::int not between 1 and 60 then
    raise exception 'bad_setting' using errcode = '23514', detail = new.key;
  end if;
  return new;
end;
$$;

revoke all on function private.check_cycle_days_setting() from public;

-- ---------- 2b. private.cycle_days (latest: 0049 §3) ----------
-- The 0049 body; a stored 31..60 is read.
create or replace function private.cycle_days()
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select (s.value #>> '{}')::int
      from public.settings s
      where s.key = 'cycle_days'
        and jsonb_typeof(s.value) = 'number'
        and (s.value #>> '{}') ~ '^[0-9]{1,2}$'
        and (s.value #>> '{}')::int between 1 and 60
    ),
    30
  );
$$;

revoke all on function private.cycle_days() from public, anon, authenticated;

-- ---------- 2c. public.set_menu_cycle (latest: 0049 §5) ----------
-- The 0049 body; invalid_cycle outside 1..60 instead of 1..30.
create or replace function public.set_menu_cycle(p_days int)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Tashkent')::date;
  v_old int;
  v_anchor date;
  v_day int;
  v_new_day int;
  v_new_anchor date;
begin
  if not private.is_owner() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_days is null or p_days < 1 or p_days > 60 then
    raise exception 'invalid_cycle' using errcode = '22023';
  end if;

  -- One change at a time: two saves at once would each move the anchor from the same old length.
  perform pg_advisory_xact_lock(hashtext('public.set_menu_cycle'));

  v_old := private.cycle_days();
  v_anchor := private.cycle_anchor();
  v_day := private.cycle_day(v_today, v_anchor, v_old);
  if p_days = v_old then
    return jsonb_build_object(
      'days', v_old, 'anchor', v_anchor, 'today_day', v_day, 'previous_days', v_old, 'previous_today_day', v_day
    );
  end if;

  v_new_day := case when v_day <= p_days then v_day else 1 end;
  v_new_anchor := v_today - (v_new_day - 1);

  insert into public.settings (key, value) values ('cycle_days', to_jsonb(p_days))
  on conflict (key) do update set value = excluded.value;
  if v_new_anchor is distinct from v_anchor then
    insert into public.settings (key, value) values ('cycle_anchor', to_jsonb(to_char(v_new_anchor, 'YYYY-MM-DD')))
    on conflict (key) do update set value = excluded.value;
  end if;

  return jsonb_build_object(
    'days', p_days,
    'anchor', v_new_anchor,
    'today_day', v_new_day,
    'previous_days', v_old,
    'previous_today_day', v_day
  );
end;
$$;

revoke all on function public.set_menu_cycle(int) from public, anon;
grant execute on function public.set_menu_cycle(int) to authenticated;
