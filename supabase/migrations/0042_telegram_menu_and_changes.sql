-- Telegram, round three (the daily menu card and the back office's change notices in the owner group): every change a
-- staff member makes in the back office that no message covers yet becomes one short Russian notice (kind 'change'),
-- and each morning the group gets tomorrow's menu as a picture (kind 'menu'). Plan: docs/plans/telegram-menu-and-changes.md,
-- slices 1 and 2.
--
-- Additive. No table, column or row is dropped or changed; no DELETE, UPDATE or TRUNCATE of existing rows. THE ONE DROP
-- STATEMENT: the check constraint telegram_outbox_kind_check (0026, the inline check on telegram_outbox.kind) is dropped
-- and added again in the same transaction with a longer list ('menu' and 'change' added). Every existing row passes the
-- new check; nothing else about the table changes.
--   1. telegram_outbox.kind also accepts 'menu' and 'change'.
--   2. private.telegram_kind_on (0026; same signature, security and grants): 'test', 'menu' and 'change' are always on
--      (no owner switch); payroll and team now default to on when the owner has stored no choice (the owner asked for
--      every change). A stored choice still wins for the eight switchable kinds (finance, investor, purchase, order,
--      payroll, close, team, digest); private.check_telegram_setting (0026) is not changed.
--   3. New private helpers:
--        telegram_row_diff(old, new, ignore, safe)  { fields: names of the changed columns, changes: { column: { from,
--                                                   to } } for the listed safe columns only } or null when nothing but
--                                                   the ignored columns changed
--        telegram_merge_detail(old, new)            two such details as one: fields together, each change's first from
--                                                   and last to
--        telegram_plain_value(value)                a setting value fit to quote: a short string, number or boolean, or
--                                                   a short list of them
--        telegram_enqueue_change(table, action, item, detail)   the one writer of 'change' rows (below)
--   4. telegram_enqueue_change: only for a signed-in staff member (auth.uid() with a staff row): customers, the server's
--      secret key, scheduled jobs and migrations never queue a notice. One save is one message: the back office often
--      saves in several requests (a menu day upserts and then deletes; a program writes each level on its own), each its
--      own transaction, so a change joins the pending 'change' row of the same table and the same staff member queued
--      in the last 2 minutes, if there is one (taken with for update skip locked: a row a drain is claiming is left
--      alone and a new one is started). Otherwise a new row, dedupe_key 'change:<table>:<staff user id>:<txid>'.
--      Payload: table, actions (distinct), items (distinct labels, at most 50; items_more counts the rest), count,
--      detail (kept only while every change of the row is about one item), actor (private.telegram_actor of the staff
--      name). It has no exception block of its own (one savepoint per row is enough on a bulk save): every caller (the
--      row trigger, the lines triggers and telegram_from_audit) calls it inside its own block that swallows any error,
--      so a notice never fails a save.
--   5. New AFTER row triggers <table>_telegram_change (security definer, function private.telegram_change_row) on the
--      tables the back office writes that no message covers:
--        dishes                 name_ru; added / changed / archived / restored / deleted. Not a notice: an update
--                               that only recalculates kcal, protein, fat and carbs of a dish "from the card" (0033,
--                               the consequence of a tech card or ingredient save, which has its own notice).
--        menu_items             "день N · <program> <kcal>"; no values (a day's grams stay in the back office).
--        tech_cards             the dish's name_ru; added / changed (batch, method or notes; only batch is quoted).
--                               Nothing when the dish is gone (a card deleted with its dish).
--        tech_card_lines        not a row trigger: tech_card_save (0023) deletes every line and inserts them again, so
--                               two statement triggers (transition tables) compare the card's lines before and after.
--                               The DELETE trigger keeps the deleted lines per dish in a transaction-local setting
--                               (taomiq.telegram_card_lines); the INSERT trigger compares each dish's new lines
--                               (ingredient, quantity, unit, order) with them and queues table tech_cards, action
--                               'lines', the dish's name only when they differ. A save that changes nothing queues
--                               nothing; a new card's first lines are part of its 'added'; lines deleted with no insert
--                               after (a card deleted with its dish) queue nothing.
--        ingredients            name_ru; added / changed / archived / restored. Price, unit, nutrition, piece weight
--                               and the site switch are quoted; names in other languages, category and icon by name.
--        ingredient_categories  name_ru; added / changed (the Russian name, order and "food" switch quoted).
--        equipment              name; added / changed / archived / restored / counted (the count confirmed, nothing
--                               else changed). The count and name are quoted; the note and photo by name only.
--        customer_notes         no item and no detail at all (the key is the customer's phone and the note is free
--                               text): "заметка о клиенте добавлена / изменена / удалена".
--        orders                 insert (a staff-created order: staff_create_order, 0018) and, on update of status or
--                               staff_note, a status move other than paid and cancelled (those are order messages
--                               already, 0026 telegram_from_order) and a change of the staff note (never its text).
--                               Item "№ <number>"; the status move is quoted (from, to).
--      Not covered here, on purpose: order_pauses (each pause add or cancel writes an order event that 0029 already
--      sends as an order message), programs / program_variants / durations / settings / finance_fee_rates (through the
--      audit log, 6). Updates that change nothing, or only updated_at, created_at, created_by or updated_by, queue
--      nothing. No customer name, phone, address, comment, exclusions, note text or staff free text is ever in a
--      payload. Every trigger body swallows any error, as every 0026 trigger does.
--   6. private.telegram_from_audit (0026; same signature, security, grants and trigger): the finance, payroll and team
--      branches are byte-for-byte as in 0026. New branches, each through telegram_enqueue_change:
--        settings          table settings, item the key; old → new value when the key is not secret-looking (0019
--                          already hides those) and the values are short plain values (telegram_plain_value)
--        settings:finance_fee_rates (0024)   table finance_fee_rates, item the payment method, detail rate_bp and since
--        catalog programs          item the name; the changed fields and their old → new (name, active)
--        catalog program_variants  item "<program> <kcal>"; old → new (price_per_day, active)
--        catalog durations         item the number of days; old → new (markup_pct, is_trial)
--      Other catalog subjects (the ingredient price sheet, 0034) are left to the ingredients row trigger (5).
--   7. New public.telegram_queue_menu(p_day) for the server (execute for service_role only, like telegram_queue_digest):
--      queues kind 'menu' for p_day once (dedupe_key 'menu:<day>', payload { day, cycle_day }). Returns 'queued',
--      'exists', or 'no_menu' when no active level of an active program has a dish on that day's cycle day
--      (private.cycle_day and private.cycle_anchor, 0023). The picture is drawn when the row is sent, from the menu as it
--      is then (src/lib/telegram/menuDay.ts, menuImage.ts).
--   8. New public.telegram_menu_costs(p_cycle_day) for the server (execute for service_role only): the menu card's money
--      rows, per calorie level for one cycle day, by exactly the rule of public.ration_costs (0023, not changed): cost =
--      Σ private.cost_of_grams(batch cost of a tech card in state 'ok', its batch grams, the menu grams), known only
--      when the day is full (items >= meals_per_day) and no dish of it lacks a cost; missing = the day's menu items
--      whose dish has no known cost; margin = price_per_day - cost; margin_pct to one decimal. Money in whole UZS
--      (private.uzs). Without the owner check of ration_costs, which is why only service_role may run it.
--
-- The Supabase advisor flags security definer functions; that is intended here, as in 0026: none of the new ones is
-- executable by anon or authenticated.

-- ---------- 1. kind ----------
-- The name is Postgres's default for the inline check of 0026. A plain drop (no "if exists"), so a different name fails
-- the migration instead of leaving the old, narrower check in place (as 0005 does for orders.locale).
alter table public.telegram_outbox drop constraint telegram_outbox_kind_check;
alter table public.telegram_outbox add constraint telegram_outbox_kind_check
  check (kind in ('finance', 'investor', 'purchase', 'order', 'payroll', 'close', 'team', 'digest', 'test', 'menu', 'change'));

-- ---------- 2. telegram_kind_on ----------
-- The owner's switch for a kind: the stored boolean, else the default (every switchable kind on). test, menu and change
-- are always on.
create or replace function private.telegram_kind_on(p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_kind in ('test', 'menu', 'change') or coalesce(
    (
      select case when jsonb_typeof(s.value -> p_kind) = 'boolean' then (s.value ->> p_kind)::boolean end
      from public.settings s
      where s.key = 'telegram_owner_kinds' and jsonb_typeof(s.value) = 'object'
    ),
    p_kind in ('finance', 'investor', 'purchase', 'order', 'payroll', 'close', 'team', 'digest')
  );
$$;

revoke all on function private.telegram_kind_on(text) from public, anon, authenticated;

-- ---------- 3a. telegram_row_diff ----------
-- What an update changed: { fields: [changed column names, sorted], changes: { column: { from, to } } for the columns
-- in p_safe only }, or null when no column outside p_ignore changed.
create or replace function private.telegram_row_diff(p_old jsonb, p_new jsonb, p_ignore text[], p_safe text[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  with d as (
    select k.key
    from jsonb_object_keys(p_new) as k(key)
    where not (k.key = any (coalesce(p_ignore, '{}'::text[])))
      and (p_old -> k.key) is distinct from (p_new -> k.key)
  )
  select case when exists (select 1 from d) then jsonb_strip_nulls(jsonb_build_object(
    'fields', (select jsonb_agg(d.key order by d.key) from d),
    'changes', (
      select jsonb_object_agg(d.key, jsonb_build_object('from', p_old -> d.key, 'to', p_new -> d.key))
      from d
      where d.key = any (coalesce(p_safe, '{}'::text[]))
    )
  )) end;
$$;

revoke all on function private.telegram_row_diff(jsonb, jsonb, text[], text[]) from public, anon, authenticated;

-- ---------- 3b. telegram_merge_detail ----------
-- Two details of the same item as one: the other keys of the newer one win, fields are put together, and each change
-- keeps its first from and its last to.
create or replace function private.telegram_merge_detail(p_old jsonb, p_new jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when jsonb_typeof(p_old) is distinct from 'object' then p_new
    when jsonb_typeof(p_new) is distinct from 'object' then p_old
    else (p_old || p_new) || jsonb_strip_nulls(jsonb_build_object(
      'fields', (
        select jsonb_agg(f.value order by f.value)
        from (
          select jsonb_array_elements_text(case when jsonb_typeof(p_old -> 'fields') = 'array' then p_old -> 'fields' else '[]'::jsonb end)
          union
          select jsonb_array_elements_text(case when jsonb_typeof(p_new -> 'fields') = 'array' then p_new -> 'fields' else '[]'::jsonb end)
        ) as f(value)
      ),
      'changes', (
        select jsonb_object_agg(
          k.key,
          jsonb_strip_nulls(jsonb_build_object(
            'from', case when (p_old -> 'changes') ? k.key then p_old #> array['changes', k.key, 'from'] else p_new #> array['changes', k.key, 'from'] end,
            'to', case when (p_new -> 'changes') ? k.key then p_new #> array['changes', k.key, 'to'] else p_old #> array['changes', k.key, 'to'] end
          ))
        )
        from (
          select jsonb_object_keys(case when jsonb_typeof(p_old -> 'changes') = 'object' then p_old -> 'changes' else '{}'::jsonb end)
          union
          select jsonb_object_keys(case when jsonb_typeof(p_new -> 'changes') = 'object' then p_new -> 'changes' else '{}'::jsonb end)
        ) as k(key)
      )
    ))
  end;
$$;

revoke all on function private.telegram_merge_detail(jsonb, jsonb) from public, anon, authenticated;

-- ---------- 3c. telegram_plain_value ----------
-- A setting value fit to quote in a message: missing, a string, number or boolean of at most 200 characters as JSON, or
-- a list of such values of at most 300 characters as JSON. An object (the trial deal, the Telegram switches) is not.
create or replace function private.telegram_plain_value(p_value jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_value is null or jsonb_typeof(p_value) = 'null' then true
    when jsonb_typeof(p_value) in ('string', 'number', 'boolean') then char_length(p_value::text) <= 200
    when jsonb_typeof(p_value) = 'array' then char_length(p_value::text) <= 300 and not exists (
      select 1 from jsonb_array_elements(p_value) as e(v) where jsonb_typeof(e.v) not in ('string', 'number', 'boolean')
    )
    else false
  end;
$$;

revoke all on function private.telegram_plain_value(jsonb) from public, anon, authenticated;

-- ---------- 4. telegram_enqueue_change ----------
-- No exception block here: each caller wraps the call in its own (see the header, 4).
create or replace function private.telegram_enqueue_change(p_table text, p_action text, p_item text, p_detail jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_prefix text;
  v_item text := nullif(left(btrim(coalesce(p_item, '')), 120), '');
  v_row record;
  v_items jsonb;
  v_more int;
  v_actions jsonb;
  v_detail jsonb;
begin
  if v_uid is null or p_table is null or p_action is null then
    return;
  end if;
  -- A staff member only: a customer, the secret key (no user), a scheduled job or a migration queues nothing.
  select s.name into v_name from public.staff s where s.user_id = v_uid;
  if not found then
    return;
  end if;

  v_prefix := 'change:' || p_table || ':' || v_uid::text || ':';

  -- The same staff member's pending notice about the same table from the last 2 minutes: the earlier requests of the
  -- same save. A row a drain is claiming right now is locked: skipped, and a new row is started.
  select o.id, o.payload
    into v_row
  from public.telegram_outbox o
  where o.kind = 'change'
    and o.status = 'pending'
    and o.created_at >= now() - interval '2 minutes'
    and left(o.dedupe_key, char_length(v_prefix)) = v_prefix
  order by o.id desc
  limit 1
  for update skip locked;

  if found then
    v_items := case when jsonb_typeof(v_row.payload -> 'items') = 'array' then v_row.payload -> 'items' else '[]'::jsonb end;
    v_more := coalesce((v_row.payload ->> 'items_more')::int, 0);
    if v_item is not null and not (v_items @> jsonb_build_array(v_item)) then
      if jsonb_array_length(v_items) < 50 then
        v_items := v_items || jsonb_build_array(v_item);
      else
        v_more := v_more + 1;
      end if;
    end if;
    v_actions := case when jsonb_typeof(v_row.payload -> 'actions') = 'array' then v_row.payload -> 'actions' else '[]'::jsonb end;
    if not (v_actions @> jsonb_build_array(p_action)) then
      v_actions := v_actions || jsonb_build_array(p_action);
    end if;
    -- The detail (what changed, old → new) only while every change of the row is about one and the same item.
    v_detail := case
      when jsonb_array_length(v_items) <= 1 and v_more = 0 then private.telegram_merge_detail(v_row.payload -> 'detail', p_detail)
    end;

    update public.telegram_outbox o
    set payload = jsonb_strip_nulls(v_row.payload || jsonb_build_object(
      'items', v_items,
      'items_more', nullif(v_more, 0),
      'actions', v_actions,
      'count', coalesce((v_row.payload ->> 'count')::int, 1) + 1,
      'detail', v_detail
    ))
    where o.id = v_row.id;
  else
    insert into public.telegram_outbox (kind, dedupe_key, payload)
    values (
      'change',
      v_prefix || txid_current()::text,
      jsonb_strip_nulls(jsonb_build_object(
        'table', p_table,
        'actions', jsonb_build_array(p_action),
        'items', case when v_item is null then '[]'::jsonb else jsonb_build_array(v_item) end,
        'count', 1,
        'detail', p_detail,
        'actor', private.telegram_actor(v_name)
      ))
    )
    on conflict (dedupe_key) do nothing;
  end if;
end;
$$;

revoke all on function private.telegram_enqueue_change(text, text, text, jsonb) from public, anon, authenticated;

-- ---------- 5. the row triggers ----------
create or replace function private.telegram_change_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_table text := tg_table_name;
  v_action text := case tg_op when 'INSERT' then 'added' when 'DELETE' then 'deleted' else 'changed' end;
  v_item text;
  v_label text;
  v_detail jsonb;
  v_keep_detail boolean := true;
  v_ignore text[] := array['updated_at', 'created_at', 'created_by', 'updated_by'];
  v_safe text[] := '{}'::text[];
  v_nutrition text[] := array['kcal_100', 'protein_100', 'fat_100', 'carbs_100'];
begin
  begin
    -- Cheap first test; private.telegram_enqueue_change checks the staff row.
    if auth.uid() is null then
      return null;
    end if;
    if tg_op <> 'INSERT' then
      v_old := to_jsonb(old);
    end if;
    if tg_op <> 'DELETE' then
      v_new := to_jsonb(new);
    end if;
    v_row := coalesce(v_new, v_old);

    if tg_table_name = 'dishes' then
      v_item := v_row ->> 'name_ru';
      v_ignore := v_ignore || array['archived_at'];
      v_safe := array['name_ru', 'default_weight_g', 'kcal_100', 'protein_100', 'fat_100', 'carbs_100', 'active', 'verified'];
      if tg_op = 'UPDATE' then
        -- The numbers of a dish "from the card" recalculated by the database (0033): the card's or ingredient's save is
        -- the notice.
        if coalesce((v_old ->> 'nutrition_from_card')::boolean, false)
           and coalesce((v_new ->> 'nutrition_from_card')::boolean, false)
           and (v_old - v_nutrition - 'updated_at') = (v_new - v_nutrition - 'updated_at') then
          return null;
        end if;
        if v_old ->> 'archived_at' is null and v_new ->> 'archived_at' is not null then
          v_action := 'archived';
        elsif v_old ->> 'archived_at' is not null and v_new ->> 'archived_at' is null then
          v_action := 'restored';
        end if;
      end if;

    elsif tg_table_name = 'menu_items' then
      v_item := 'день ' || (v_row ->> 'cycle_day');
      select p.name || ' ' || v.kcal
        into v_label
      from public.program_variants v
      join public.programs p on p.id = v.program_id
      where v.id = (v_row ->> 'variant_id')::uuid;
      if v_label is not null then
        v_item := v_item || ' · ' || v_label;
      end if;
      v_keep_detail := false;

    elsif tg_table_name = 'tech_cards' then
      select d.name_ru into v_item from public.dishes d where d.id = (v_row ->> 'dish_id')::uuid;
      if v_item is null then
        -- The card went with its dish (on delete cascade): the dish's own notice is enough.
        return null;
      end if;
      v_safe := array['batch_output_g'];

    elsif tg_table_name = 'ingredients' then
      v_item := v_row ->> 'name_ru';
      v_ignore := v_ignore || array['archived_at'];
      v_safe := array[
        'name_ru', 'usual_price', 'unit', 'pieces_per_unit', 'kcal_100', 'protein_100', 'fat_100', 'carbs_100',
        'piece_weight_g', 'show_on_site'
      ];
      if tg_op = 'UPDATE' then
        if v_old ->> 'archived_at' is null and v_new ->> 'archived_at' is not null then
          v_action := 'archived';
        elsif v_old ->> 'archived_at' is not null and v_new ->> 'archived_at' is null then
          v_action := 'restored';
        end if;
      end if;

    elsif tg_table_name = 'ingredient_categories' then
      v_item := v_row ->> 'name_ru';
      v_safe := array['name_ru', 'sort', 'is_food'];

    elsif tg_table_name = 'equipment' then
      v_item := v_row ->> 'name';
      v_ignore := v_ignore || array['archived_at', 'counted_at', 'counted_by', 'counted_by_name'];
      v_safe := array['name', 'count'];
      if tg_op = 'UPDATE' then
        if v_old ->> 'archived_at' is null and v_new ->> 'archived_at' is not null then
          v_action := 'archived';
        elsif v_old ->> 'archived_at' is not null and v_new ->> 'archived_at' is null then
          v_action := 'restored';
        elsif (v_old -> 'counted_at') is distinct from (v_new -> 'counted_at')
              and private.telegram_row_diff(v_old, v_new, v_ignore, v_safe) is null then
          -- The count confirmed as it was (equipment_confirm_count, 0025).
          v_action := 'counted';
        end if;
      end if;

    elsif tg_table_name = 'customer_notes' then
      -- The key is the customer's phone and the note is free text: neither is ever sent.
      if tg_op = 'UPDATE' and (v_old -> 'note') is not distinct from (v_new -> 'note') then
        return null;
      end if;
      perform private.telegram_enqueue_change('customer_notes', v_action, null, null);
      return null;

    elsif tg_table_name = 'orders' then
      v_item := '№ ' || (v_row ->> 'number');
      if tg_op = 'INSERT' then
        perform private.telegram_enqueue_change('orders', 'added', v_item, null);
      elsif tg_op = 'UPDATE' then
        -- A move to paid or cancelled is an order message already (0026 telegram_from_order).
        if (v_old -> 'status') is distinct from (v_new -> 'status') and (v_new ->> 'status') not in ('paid', 'cancelled') then
          perform private.telegram_enqueue_change(
            'orders',
            'status',
            v_item,
            jsonb_build_object('changes', jsonb_build_object('status', jsonb_build_object('from', v_old -> 'status', 'to', v_new -> 'status')))
          );
        end if;
        if (v_old -> 'staff_note') is distinct from (v_new -> 'staff_note') then
          perform private.telegram_enqueue_change('orders', 'note', v_item, null);
        end if;
      end if;
      return null;

    else
      return null;
    end if;

    if tg_op = 'UPDATE' then
      v_detail := private.telegram_row_diff(v_old, v_new, v_ignore, v_safe);
      if v_detail is null and v_action = 'changed' then
        return null;
      end if;
      if v_action in ('archived', 'restored', 'counted') then
        v_detail := null;
      end if;
    end if;
    if not v_keep_detail then
      v_detail := null;
    end if;

    perform private.telegram_enqueue_change(v_table, v_action, v_item, v_detail);
  exception
    when others then
      null;
  end;
  return null;
end;
$$;

revoke all on function private.telegram_change_row() from public, anon, authenticated;

create trigger dishes_telegram_change
  after insert or update or delete on public.dishes
  for each row execute function private.telegram_change_row();

create trigger menu_items_telegram_change
  after insert or update or delete on public.menu_items
  for each row execute function private.telegram_change_row();

create trigger tech_cards_telegram_change
  after insert or update or delete on public.tech_cards
  for each row execute function private.telegram_change_row();

-- ---------- 5b. tech card lines: compared before and after a save ----------
-- A card's lines as one comparable value: [ingredient, quantity, unit, order] per line, by ingredient.
create or replace function private.telegram_card_lines_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kept jsonb;
  v_deleted jsonb;
begin
  begin
    if auth.uid() is null then
      return null;
    end if;
    select jsonb_object_agg(g.dish_id::text, g.lines)
      into v_deleted
    from (
      select o.dish_id, jsonb_agg(jsonb_build_array(o.ingredient_id, o.quantity, o.unit, o.sort) order by o.ingredient_id) as lines
      from old_lines o
      group by o.dish_id
    ) as g;
    if v_deleted is null then
      return null;
    end if;
    v_kept := coalesce(nullif(current_setting('taomiq.telegram_card_lines', true), '')::jsonb, '{}'::jsonb);
    -- The first delete of the transaction for a dish is its state before the save.
    perform set_config('taomiq.telegram_card_lines', (v_deleted || v_kept)::text, true);
  exception
    when others then
      null;
  end;
  return null;
end;
$$;

revoke all on function private.telegram_card_lines_deleted() from public, anon, authenticated;

create or replace function private.telegram_card_lines_inserted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kept jsonb;
  v_card record;
  v_item text;
begin
  begin
    if auth.uid() is null then
      return null;
    end if;
    v_kept := coalesce(nullif(current_setting('taomiq.telegram_card_lines', true), '')::jsonb, '{}'::jsonb);
    for v_card in
      select n.dish_id, jsonb_agg(jsonb_build_array(n.ingredient_id, n.quantity, n.unit, n.sort) order by n.ingredient_id) as lines
      from new_lines n
      group by n.dish_id
    loop
      -- No lines before: a new card, whose tech_cards insert is the notice. The same lines: nothing changed.
      if not (v_kept ? v_card.dish_id::text) or (v_kept -> v_card.dish_id::text) = v_card.lines then
        continue;
      end if;
      select d.name_ru into v_item from public.dishes d where d.id = v_card.dish_id;
      if v_item is not null then
        perform private.telegram_enqueue_change('tech_cards', 'lines', v_item, null);
      end if;
    end loop;
    perform set_config(
      'taomiq.telegram_card_lines',
      (v_kept - array(select distinct n.dish_id::text from new_lines n))::text,
      true
    );
  exception
    when others then
      null;
  end;
  return null;
end;
$$;

revoke all on function private.telegram_card_lines_inserted() from public, anon, authenticated;

create trigger tech_card_lines_telegram_deleted
  after delete on public.tech_card_lines
  referencing old table as old_lines
  for each statement execute function private.telegram_card_lines_deleted();

create trigger tech_card_lines_telegram_inserted
  after insert on public.tech_card_lines
  referencing new table as new_lines
  for each statement execute function private.telegram_card_lines_inserted();

create trigger ingredients_telegram_change
  after insert or update or delete on public.ingredients
  for each row execute function private.telegram_change_row();

create trigger ingredient_categories_telegram_change
  after insert or update or delete on public.ingredient_categories
  for each row execute function private.telegram_change_row();

create trigger equipment_telegram_change
  after insert or update or delete on public.equipment
  for each row execute function private.telegram_change_row();

create trigger customer_notes_telegram_change
  after insert or update or delete on public.customer_notes
  for each row execute function private.telegram_change_row();

create trigger orders_telegram_change
  after insert or update of status, staff_note on public.orders
  for each row execute function private.telegram_change_row();

-- ---------- 6. audit_log → finance, investor, payroll, team (0026), and change ----------
-- The finance, payroll and team branches are those of 0026, unchanged. New: settings (with the fee rates of 0024) and
-- catalog (programs, levels, durations), each a 'change' through private.telegram_enqueue_change.
create or replace function private.telegram_from_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_entry text;
  v_record text;
  v_payload jsonb;
  v_fee jsonb;
  v_changes jsonb;
begin
  begin
    if new.area = 'finance' and split_part(new.subject, ':', 1) = 'finance_entries' then
      v_entry := new.summary ->> 'entry_id';
      -- A ledger row that mirrors a purchase (0022): purchase_save edits it with taomiq.purchase_entry set, and
      -- purchase_delete writes the purchase's event before removing it. Its message is the purchase's own.
      if coalesce(current_setting('taomiq.purchase_entry', true), '') = v_entry
         or exists (select 1 from public.purchase_events pe where pe.finance_entry_id = v_entry::uuid) then
        return null;
      end if;
      v_kind := case when new.summary ->> 'category' = 'investor_support' then 'investor' else 'finance' end;
      v_payload := jsonb_build_object(
        'action', new.action,
        'entry_id', v_entry,
        'entry_type', new.summary ->> 'entry_type',
        'category', new.summary ->> 'category',
        'amount', new.summary -> 'amount',
        'entry_date', new.summary ->> 'entry_date',
        'payment_method', new.summary ->> 'payment_method',
        'fields', private.telegram_changed_fields(new.summary -> 'changes'),
        'actor', private.telegram_actor(new.actor_name)
      );

    elsif new.area = 'payroll' then
      v_kind := 'payroll';
      v_record := case split_part(new.subject, ':', 1)
        when 'finance_salary_events' then 'event'
        when 'finance_salary_rates' then 'rate'
        when 'finance_employees' then 'employee'
      end;
      if v_record is null then
        return null;
      end if;
      v_payload := jsonb_build_object(
        'action', new.action,
        'record', v_record,
        'employee_name', private.telegram_actor(new.summary ->> 'employee_name'),
        'event_kind', new.summary ->> 'kind',
        'amount', new.summary -> 'amount',
        'event_date', new.summary ->> 'event_date',
        'payment_method', new.summary ->> 'payment_method',
        'rate_unit', new.summary ->> 'rate_unit',
        'effective_from', new.summary ->> 'effective_from',
        'joined_at', new.summary ->> 'joined_at',
        'ended_at', coalesce(new.summary ->> 'ended_at', new.summary ->> 'was_ended_at'),
        'fields', private.telegram_changed_fields(new.summary -> 'changes'),
        'actor', private.telegram_actor(new.actor_name)
      );

    elsif new.area = 'team' then
      v_kind := 'team';
      v_payload := jsonb_build_object(
        'action', new.action,
        'name', private.telegram_actor(new.summary ->> 'name'),
        'role', new.summary ->> 'role',
        'from_role', case when new.action = 'role_changed' then new.summary ->> 'from' end,
        'to_role', case when new.action = 'role_changed' then new.summary ->> 'to' end,
        'actor', private.telegram_actor(new.actor_name)
      );

    -- 0042: a setting (0019, keys that look secret come without values) or a fee rate (0024).
    elsif new.area = 'settings' then
      if split_part(new.subject, ':', 2) = 'finance_fee_rates' then
        v_fee := coalesce(new.summary -> 'to', new.summary -> 'from');
        perform private.telegram_enqueue_change(
          'finance_fee_rates',
          new.action,
          v_fee ->> 'method',
          jsonb_strip_nulls(jsonb_build_object('rate_bp', v_fee -> 'rate_bp', 'since', v_fee ->> 'effective_from'))
        );
      else
        perform private.telegram_enqueue_change(
          'settings',
          new.action,
          new.summary ->> 'key',
          case
            when coalesce((new.summary ->> 'hidden')::boolean, false) then null
            when private.telegram_plain_value(new.summary -> 'from') and private.telegram_plain_value(new.summary -> 'to') then
              jsonb_build_object('changes', jsonb_build_object('value', jsonb_strip_nulls(jsonb_build_object(
                'from', new.summary -> 'from',
                'to', new.summary -> 'to'
              ))))
          end
        );
      end if;
      return null;

    -- 0042: the catalogue (0019): programs, calorie levels and durations. Their changes hold no personal data.
    elsif new.area = 'catalog' then
      v_record := split_part(new.subject, ':', 1);
      v_changes := case when jsonb_typeof(new.summary -> 'changes') = 'object' then new.summary -> 'changes' end;
      if v_record not in ('programs', 'program_variants', 'durations') then
        -- The ingredient price sheet (0034): the ingredients row trigger is its notice.
        return null;
      end if;
      perform private.telegram_enqueue_change(
        v_record,
        new.action,
        case v_record
          when 'programs' then new.summary ->> 'name'
          when 'program_variants' then concat_ws(' ', new.summary ->> 'program_name', new.summary ->> 'kcal')
          else new.summary ->> 'days'
        end,
        case when v_changes is not null then
          jsonb_build_object('fields', private.telegram_changed_fields(v_changes), 'changes', v_changes)
        end
      );
      return null;

    else
      return null;
    end if;

    perform private.telegram_enqueue(v_kind, 'audit:' || new.id, v_payload);
  exception
    when others then
      -- Never fail the owner's change: the savepoint of this block undoes only the outbox write.
      null;
  end;
  return null;
end;
$$;

revoke all on function private.telegram_from_audit() from public, anon, authenticated;

-- ---------- 7. telegram_queue_menu ----------
-- 'queued', 'exists' (already queued for that day: a repeated call sends nothing twice) or 'no_menu' (no active level
-- of an active program has a dish on that day).
create or replace function public.telegram_queue_menu(p_day date)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cycle int;
  v_count int;
begin
  if p_day is null then
    raise exception 'bad_day' using errcode = '22023';
  end if;
  if exists (select 1 from public.telegram_outbox t where t.dedupe_key = 'menu:' || p_day::text) then
    return 'exists';
  end if;
  v_cycle := private.cycle_day(p_day, private.cycle_anchor());
  if not exists (
    select 1
    from public.menu_items m
    join public.program_variants v on v.id = m.variant_id
    join public.programs p on p.id = v.program_id
    where m.cycle_day = v_cycle and v.active and p.active
  ) then
    return 'no_menu';
  end if;
  insert into public.telegram_outbox (kind, dedupe_key, payload)
  values ('menu', 'menu:' || p_day::text, jsonb_build_object('day', p_day, 'cycle_day', v_cycle))
  on conflict (dedupe_key) do nothing;
  get diagnostics v_count = row_count;
  return case when v_count > 0 then 'queued' else 'exists' end;
end;
$$;

revoke all on function public.telegram_queue_menu(date) from public, anon, authenticated;
grant execute on function public.telegram_queue_menu(date) to service_role;

-- ---------- 8. telegram_menu_costs ----------
-- One row per calorie level (every level; the card keeps the ones it shows) for one cycle day: price_per_day,
-- meals_per_day, items, missing, cost, margin and margin_pct, by the rule of public.ration_costs (0023) for that day.
create or replace function public.telegram_menu_costs(p_cycle_day int)
returns table (
  variant_id uuid,
  price_per_day bigint,
  meals_per_day int,
  items int,
  missing int,
  cost bigint,
  margin bigint,
  margin_pct numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  with costs as materialized (
    select r.dish_id, case when r.state = 'ok' then r.batch_cost end as batch_cost, r.batch_output_g
    from private.tech_card_rows() r
  ),
  it as (
    select
      mi.variant_id,
      count(*)::int as items,
      count(*) filter (where c.batch_cost is null)::int as missing,
      sum(private.cost_of_grams(c.batch_cost, c.batch_output_g, mi.weight_g)) as cost
    from public.menu_items mi
    left join costs c on c.dish_id = mi.dish_id
    where mi.cycle_day = p_cycle_day
    group by mi.variant_id
  ),
  lv as (
    select
      v.id,
      v.price_per_day,
      v.meals_per_day,
      coalesce(it.items, 0) as items,
      coalesce(it.missing, 0) as missing,
      case when it.items >= v.meals_per_day and it.missing = 0 then it.cost end as day_cost
    from public.program_variants v
    left join it on it.variant_id = v.id
  )
  select
    lv.id,
    lv.price_per_day::bigint,
    lv.meals_per_day,
    lv.items,
    lv.missing,
    private.uzs(lv.day_cost),
    private.uzs(lv.price_per_day - lv.day_cost),
    case when lv.price_per_day > 0 and lv.day_cost is not null
      then round((lv.price_per_day - lv.day_cost) * 100 / lv.price_per_day, 1) end
  from lv
  where p_cycle_day between 1 and 30;
$$;

revoke all on function public.telegram_menu_costs(int) from public, anon, authenticated;
grant execute on function public.telegram_menu_costs(int) to service_role;
