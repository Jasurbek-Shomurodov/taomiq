-- Length discounts as editable ranges, edited by owners and managers (docs/plans/any-length-orders.md, slice 3).
--
-- NOT PURELY ADDITIVE, READ FIRST:
--   * §2 UPDATEs the existing rows of public.durations, but only the new column max_days: each row ends the day before
--     the next row starts and the last one has no end (on production 2→6, 7→13, 14→29, 30→none). That is exactly the
--     tier rule of 0053, so every length keeps the price it has today. markup_pct, is_trial and days are not touched.
--     The audit trigger (§5's body is installed after §2, so the old one runs) logs nothing for these updates: it only
--     compares days, markup_pct and is_trial.
--   * §4 and §5 CREATE OR REPLACE two functions (same signatures, security, search_path and grants).
--   * §6 adds a SECURITY DEFINER function managers can call: they change the length discounts only through it, within
--     its checks (discounts 0..90 %, at most one trial row). The table's write policy stays owner only (0003).
-- Nothing is dropped; no DELETE or TRUNCATE; no column type changes.
--
--   1. New column public.durations.max_days int null: the last day of the range ("to", inclusive); null = no upper end
--      (up to 60, the longest order). A row is now the range days..max_days; days stays the primary key ("from").
--   2. Data: max_days of the existing rows (see the warning).
--   3. Constraints: days 1..60 (durations_days_range); max_days null or days..60 (durations_max_days_range); no two rows
--      cover one length (durations_no_overlap, an exclusion constraint on int4range(days, coalesce(max_days, 60), '[]')
--      with &&: GiST on a range type is built in, no extension needed). Gaps are allowed: a length in no range is full
--      price.
--   4. private.length_tier_markup(days) (0053): the markup of the row whose range holds the length; none → 0. Same rule
--      as lengthTier() in src/lib/data/types.ts. order_quote (0053) and through it submit_order, staff_create_order and
--      order_plan_price price with it, unchanged.
--   5. private.audit_duration() (0019): the same, with max_days in the added / deleted summaries and among the fields
--      whose change is logged. No end is written as max_days 0 (write_audit and the Telegram outbox strip JSON nulls,
--      so a null would vanish); src/lib/admin/audit.ts and src/lib/telegram/render.ts read 0 as "and longer".
--   6. New function public.save_length_discounts(p_rows jsonb): the settings card's one save, atomic (one call, one
--      transaction, the table locked against a second save meanwhile). Owner or manager (not_allowed, 42501, else);
--      SECURITY DEFINER, so a manager writes the table only through it (the "staff write durations" policy stays owner
--      only). Takes 1..12 rows { days, max_days, discount, is_trial }; refuses bad input (bad_length_ranges, 22023) and
--      overlapping ranges (length_ranges_overlap, 23P01) before writing; deletes the rows that are gone, updates the
--      rows that changed (only those, so the audit log and the Telegram group hear only real changes) and inserts the
--      new ones. Executable by authenticated only.
-- The app's limits are ORDER_DAYS_MIN / ORDER_DAYS_MAX (src/lib/order/rules.ts) and LENGTH_RANGES_MAX
-- (src/lib/data/length-ranges.ts): keep them at 1, 60 and 12 with this.

-- ---------- 1. the range's end ----------
alter table public.durations add column max_days int;

-- ---------- 2. the existing rows' ends (UPDATE of the new column only) ----------
-- Each row ends the day before the next row starts; the last has no end: the 0053 tier rule, so no price moves.
update public.durations d
set max_days = n.next_days - 1
from (
  select x.days, lead(x.days) over (order by x.days) as next_days
  from public.durations x
) n
where n.days = d.days and n.next_days is not null and d.max_days is distinct from n.next_days - 1;

-- ---------- 3. a range is 1..60 and no two overlap ----------
alter table public.durations
  add constraint durations_days_range check (days between 1 and 60),
  add constraint durations_max_days_range check (max_days is null or max_days between days and 60),
  add constraint durations_no_overlap exclude using gist (int4range(days, coalesce(max_days, 60), '[]') with &&);

-- ---------- 4. private.length_tier_markup (latest: 0053) ----------
-- The markup of the range that holds the length. No such range (a gap, or shorter than every range): 0. Should two
-- rows ever hold it (the exclusion constraint forbids it), the one that starts later wins, as in 0053.
create or replace function private.length_tier_markup(p_days int)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (
      select d.markup_pct
      from public.durations d
      where d.days <= p_days and (d.max_days is null or d.max_days >= p_days)
      order by d.days desc
      limit 1
    ),
    0
  )
$$;

revoke all on function private.length_tier_markup(int) from public, anon, authenticated;

-- ---------- 5. private.audit_duration (latest: 0019 §3j) ----------
-- The 0019 body with max_days added to the summaries and to the fields compared on an update; no end is written as 0.
create or replace function private.audit_duration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changes jsonb;
begin
  if tg_op = 'INSERT' then
    perform private.write_audit(
      'catalog', 'added', 'durations:' || new.days,
      jsonb_build_object(
        'days', new.days, 'max_days', coalesce(new.max_days, 0), 'markup_pct', new.markup_pct, 'is_trial', new.is_trial
      )
    );
  elsif tg_op = 'DELETE' then
    perform private.write_audit(
      'catalog', 'deleted', 'durations:' || old.days,
      jsonb_build_object(
        'days', old.days, 'max_days', coalesce(old.max_days, 0), 'markup_pct', old.markup_pct, 'is_trial', old.is_trial
      )
    );
  else
    -- No end is 0 here too, so the change to or from an open end keeps both sides.
    v_changes := private.audit_changes(
      to_jsonb(old) || jsonb_build_object('max_days', coalesce(old.max_days, 0)),
      to_jsonb(new) || jsonb_build_object('max_days', coalesce(new.max_days, 0)),
      array['days', 'max_days', 'markup_pct', 'is_trial']
    );
    if v_changes <> '{}'::jsonb then
      perform private.write_audit(
        'catalog', 'changed', 'durations:' || new.days,
        jsonb_build_object(
          'days', new.days, 'max_days', coalesce(new.max_days, 0), 'markup_pct', new.markup_pct,
          'is_trial', new.is_trial, 'changes', v_changes
        )
      );
    end if;
  end if;
  return null;
end;
$$;

revoke all on function private.audit_duration() from public;

-- ---------- 6. public.save_length_discounts ----------
-- p_rows: a JSON array of 1..12 objects { "days": 7, "max_days": 13 | null, "discount": 5, "is_trial": false }. days and
-- max_days whole numbers, days..max_days inside 1..60; discount 0..90 (percent off, two decimals kept, stored as the
-- negative markup_pct); is_trial optional (false), at most one row. The list replaces the table: rows whose days is not
-- in it are deleted.
create or replace function public.save_length_discounts(p_rows jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_days int[] := '{}';
  v_max int[] := '{}';
  v_markup numeric[] := '{}';
  v_trial boolean[] := '{}';
  v_from int;
  v_to int;
  v_discount numeric;
  v_is_trial boolean;
  i int;
  j int;
begin
  if not private.can_handle_orders() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- One save at a time: a second one waits until this one is committed, then reads the table as it left it.
  lock table public.durations in share row exclusive mode;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 12 then
    raise exception 'bad_length_ranges' using errcode = '22023';
  end if;

  for v_row in select e from jsonb_array_elements(p_rows) e loop
    if jsonb_typeof(v_row) <> 'object'
      or jsonb_typeof(v_row -> 'days') is distinct from 'number'
      or coalesce(jsonb_typeof(v_row -> 'max_days'), 'null') not in ('number', 'null')
      or jsonb_typeof(v_row -> 'discount') is distinct from 'number'
      or coalesce(jsonb_typeof(v_row -> 'is_trial'), 'null') not in ('boolean', 'null')
    then
      raise exception 'bad_length_ranges' using errcode = '22023';
    end if;
    -- Whole numbers 1..60 only: 7.5 days is refused, not rounded (and checked before the cast to int).
    if (v_row ->> 'days')::numeric not between 1 and 60
      or (v_row ->> 'days')::numeric <> trunc((v_row ->> 'days')::numeric)
      or (jsonb_typeof(v_row -> 'max_days') = 'number'
          and ((v_row ->> 'max_days')::numeric not between 1 and 60
               or (v_row ->> 'max_days')::numeric <> trunc((v_row ->> 'max_days')::numeric)))
    then
      raise exception 'bad_length_ranges' using errcode = '22023';
    end if;
    v_from := (v_row ->> 'days')::numeric::int;
    v_to := case when jsonb_typeof(v_row -> 'max_days') = 'number' then (v_row ->> 'max_days')::numeric::int end;
    v_discount := round((v_row ->> 'discount')::numeric, 2);
    v_is_trial := coalesce((v_row ->> 'is_trial')::boolean, false);
    if (v_to is not null and v_to < v_from) or v_discount not between 0 and 90 then
      raise exception 'bad_length_ranges' using errcode = '22023';
    end if;
    v_days := array_append(v_days, v_from);
    v_max := array_append(v_max, v_to);
    v_markup := array_append(v_markup, case when v_discount = 0 then 0 else -v_discount end);
    v_trial := array_append(v_trial, v_is_trial);
  end loop;

  if (select count(*) from unnest(v_trial) t where t) > 1 then
    raise exception 'bad_length_ranges' using errcode = '22023';
  end if;

  -- Two ranges that share a day (also two rows with the same first day).
  for i in 1 .. array_length(v_days, 1) loop
    for j in i + 1 .. array_length(v_days, 1) loop
      if v_days[i] <= coalesce(v_max[j], 60) and v_days[j] <= coalesce(v_max[i], 60) then
        raise exception 'length_ranges_overlap' using errcode = '23P01';
      end if;
    end loop;
  end loop;

  -- Gone first, then the changed rows, then the new ones: no step leaves two rows over one day. A kept row keeps its
  -- first day, and in both the old and the new list it ends before the next kept row starts, so the updates never
  -- overlap each other; the new rows go in once every kept row has its new end.
  delete from public.durations d where d.days <> all (v_days);

  for i in 1 .. array_length(v_days, 1) loop
    update public.durations d
    set max_days = v_max[i], markup_pct = v_markup[i], is_trial = v_trial[i]
    where d.days = v_days[i]
      and (d.max_days is distinct from v_max[i] or d.markup_pct is distinct from v_markup[i]
           or d.is_trial is distinct from v_trial[i]);
  end loop;

  insert into public.durations (days, max_days, markup_pct, is_trial)
  select n.days, n.max_days, n.markup_pct, n.is_trial
  from unnest(v_days, v_max, v_markup, v_trial) as n (days, max_days, markup_pct, is_trial)
  where not exists (select 1 from public.durations d where d.days = n.days);
end;
$$;

revoke all on function public.save_length_discounts(jsonb) from public, anon;
grant execute on function public.save_length_discounts(jsonb) to authenticated;
