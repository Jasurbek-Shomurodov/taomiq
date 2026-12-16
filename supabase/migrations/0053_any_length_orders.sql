-- Orders of any length from 1 to 60 days, with length discounts (docs/plans/any-length-orders.md, slice 1).
--
-- NOT PURELY ADDITIVE, READ FIRST: §3 UPDATEs the existing rows of public.durations (the owner's price change, asked
-- for and approved in the thread of 16 Dec 2026): the 2-day trial tier 0 %, 7 days −5 %, 14 and 30 days −10 %. Every
-- order placed after this migration is priced with these numbers; orders already placed keep their stored prices. On
-- production every markup was already 0 (set by hand on 16 Dec 2026, 07:16 UTC), so 7, 14 and 30-day orders become 5 %
-- and 10 % cheaper and the trial's price does not move. Each changed row is logged by durations_audit (0019) and sent to
-- the Telegram group as a catalogue change (0042). Nothing is dropped; no DELETE or TRUNCATE.
--
--   1. New private.length_tier_markup(days): the markup of the tier a length falls in, the durations row with the
--      greatest days ≤ the length; none (a 1-day order) → 0. Stable, search_path '', not callable by clients. Same
--      rule as lengthTier() in src/lib/data/types.ts. public.durations keeps its columns; a row now means "from this
--      many days", and a negative markup_pct is a discount.
--   2. private.order_quote(uuid, int, text) (latest: 0045 §4): CREATE OR REPLACE, same signature, outputs, security
--      (invoker, stable), search_path and grants. A length is any whole number 1..60 (else invalid_days, as before for
--      a length with no row); its markup is length_tier_markup's. The arithmetic is unchanged. submit_order,
--      staff_create_order (0045) and order_plan_price (0045) all price through it, so they take any length 1..60 with
--      no change of their own. No other function reads public.durations by exact days for a price: staff_edit_order
--      (0028) never changes the length, report_durations (0021) groups stored orders, and the audit feed (0019, 0022,
--      0025) only looks a durations row up by its subject. best_promotion (0045) is unchanged: a promotion still lists
--      exact lengths (empty = every length).
--   3. Data: the tiers above (UPDATE, see the warning).
--   4. New check durations_markup_pct_range: markup_pct between −90 and 100 (validated against the rows of §3).
-- The app's limits are ORDER_DAYS_MIN / ORDER_DAYS_MAX in src/lib/order/rules.ts: keep them at 1 and 60 with this.

-- ---------- 1. private.length_tier_markup ----------
-- The tier of a length: the durations row with the greatest days not above it. No row (shorter than every tier): 0.
create or replace function private.length_tier_markup(p_days int)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select d.markup_pct from public.durations d where d.days <= p_days order by d.days desc limit 1),
    0
  )
$$;

revoke all on function private.length_tier_markup(int) from public, anon, authenticated;

-- ---------- 2. private.order_quote (latest: 0045 §4) ----------
-- The 0045 body; the change: p_days is any whole number 1..60 (invalid_days otherwise, also for null) and the markup
-- is the length's tier (length_tier_markup) instead of the row with exactly that many days. Raises invalid_variant (no
-- such level, or it or its program is inactive) as before.
create or replace function private.order_quote(
  p_variant_id uuid,
  p_days int,
  p_code text default null,
  out program_name text,
  out kcal int,
  out regular_price_per_day int,
  out price_per_day int,
  out promotion_id uuid,
  out promotion_name text,
  out discount_pct int
)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_program_id uuid;
  v_base_price int;
  v_markup numeric;
begin
  select p.id, p.name, v.kcal, v.price_per_day
    into v_program_id, program_name, kcal, v_base_price
  from public.program_variants v
  join public.programs p on p.id = v.program_id
  where v.id = p_variant_id and v.active and p.active;
  if not found then
    raise exception 'invalid_variant';
  end if;

  -- 0053: any length from 1 to 60 days, priced by its tier.
  if p_days is null or p_days not between 1 and 60 then
    raise exception 'invalid_days';
  end if;
  v_markup := private.length_tier_markup(p_days);

  select b.promotion_id, b.promotion_name, b.discount_pct
    into promotion_id, promotion_name, discount_pct
  from private.best_promotion(v_program_id, p_days, p_code) b;
  if discount_pct is null or discount_pct not between 5 and 90 then
    promotion_id := null;
    promotion_name := null;
    discount_pct := 0;
  end if;

  regular_price_per_day := (round(v_base_price * (100 + v_markup) / 100000.0) * 1000)::int;
  price_per_day := (round(v_base_price * (100 + v_markup) * (100 - discount_pct) / 10000000.0) * 1000)::int;
end;
$$;

revoke all on function private.order_quote(uuid, int, text) from public, anon, authenticated;

-- ---------- 3. the length discounts (UPDATE of existing rows: the owner's price change) ----------
-- 2 (trial) days: 0 %; from 7 days: 5 % off; from 14 days (and the 30-day row the site's price tables list): 10 % off.
update public.durations set markup_pct = 0 where days = 2 and markup_pct is distinct from 0;
update public.durations set markup_pct = -5 where days = 7 and markup_pct is distinct from -5;
update public.durations set markup_pct = -10 where days in (14, 30) and markup_pct is distinct from -10;

-- ---------- 4. the markup's range ----------
-- A discount of at most 90 % (−90), a markup of at most 100 %.
alter table public.durations
  add constraint durations_markup_pct_range check (markup_pct between -90 and 100);
