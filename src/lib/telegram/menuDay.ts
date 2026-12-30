import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEMO_ANCHOR } from "@/lib/data/demo";
import { dayComplete } from "@/lib/admin/menu-board";
import { CYCLE_KEYS, menuCycleOf } from "@/lib/admin/menu-cycle";
import { SLOTS, cycleDayFor, type Slot } from "@/lib/data/types";
import { techCardBatchCost, type CostLine, type MenuDayInput, type MenuLevelCost } from "./menuCard";

/*
 * The menu card's data (docs/plans/telegram-menu-and-changes.md, slice 2): one Tashkent day's menu at every active
 * calorie level of every active program, in catalogue order (programs by sort, then their levels by sort), with the
 * dishes' Russian names and nutrition per 100 g. Read with the server's secret key by the drain when it sends a menu
 * row (kind 'menu', migration 0042), so the card shows the menu as it is at that moment. No personal data.
 *
 * Each level also gets its selling price (price_per_day) and the day's cost price and margin (public.telegram_menu_costs,
 * migration 0042, the rule of ration_costs). Each dish also gets its tech card's batch cost and batch weight, worked out
 * here by the same rule (techCardBatchCost in ./menuCard.ts mirrors private.tech_card_rows), so the card can show each
 * portion's cost; the per-level totals stay those of telegram_menu_costs. Two round trips (the anchor and the catalogue together, then the day's menu
 * with its dishes embedded and the costs together), all under the one AbortSignal the caller passes: the drain gives the
 * whole read one deadline. The cost read alone failing does not stop the card: its levels then show "—".
 */

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

type ProgramRow = {
  name: string;
  tag_color: string | null;
  sort: number;
  active: boolean;
  variants: { id: string; kcal: number; sort: number; active: boolean; price_per_day: number | string | null }[] | null;
};

type CostRow = {
  variant_id: string;
  meals_per_day: number | string | null;
  items: number | string | null;
  missing: number | string | null;
  cost: number | string | null;
  margin: number | string | null;
  margin_pct: number | string | null;
};

const numberOrNull = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/**
 * A level's money row. `full`: every meal the level needs that day has a dish (dayComplete, with its skips: the rule of
 * private.menu_day_full that telegram_menu_costs prices by, migration 0046).
 */
function levelCost(row: CostRow | undefined, slots: readonly Slot[], skipped: readonly Slot[]): MenuLevelCost {
  if (!row) return { cost: null, margin: null, marginPct: null, missing: 0, full: false };
  const meals = numberOrNull(row.meals_per_day);
  return {
    cost: numberOrNull(row.cost),
    margin: numberOrNull(row.margin),
    marginPct: numberOrNull(row.margin_pct),
    missing: numberOrNull(row.missing) ?? 0,
    full: meals !== null && slots.length > 0 && dayComplete(meals, slots, skipped),
  };
}

type CardIngredientRow = {
  unit: string;
  pieces_per_unit: number | string | null;
  usual_price: number | string | null;
  loss_pct: number | string;
};

type CardLineRow = {
  quantity: number | string;
  unit: string;
  ingredient: CardIngredientRow | CardIngredientRow[] | null;
};

type CardRow = { batch_output_g: number | string; lines: CardLineRow[] | null };

type DishRow = {
  id: string;
  name_ru: string;
  kcal_100: number | string;
  protein_100: number | string;
  fat_100: number | string;
  carbs_100: number | string;
  card: CardRow | CardRow[] | null;
};

function one<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

/** The dish's batch cost and weight, or nulls when it has no card or the card's cost is not known. */
function dishCost(dish: DishRow): { batchCost: number | null; batchOutputG: number | null } {
  const card = one(dish.card);
  const batchOutputG = card ? numberOrNull(card.batch_output_g) : null;
  if (!card || batchOutputG === null) return { batchCost: null, batchOutputG: null };
  const lines: CostLine[] = (card.lines ?? []).map((line) => {
    const ingredient = one(line.ingredient);
    return {
      quantity: Number(line.quantity),
      unit: line.unit,
      ingredient: ingredient
        ? {
            unit: ingredient.unit,
            piecesPerUnit: numberOrNull(ingredient.pieces_per_unit),
            usualPrice: numberOrNull(ingredient.usual_price),
            lossPct: numberOrNull(ingredient.loss_pct) ?? 0,
          }
        : null,
    };
  });
  return { batchCost: techCardBatchCost(lines), batchOutputG };
}

type ItemRow = { variant_id: string; slot: string; weight_g: number; dish: DishRow | DishRow[] | null };

const isSlot = (value: string): value is Slot => (SLOTS as readonly string[]).includes(value);

/** The day's cost rows by level, or null when they cannot be read (logged; the card shows "—"). Never throws. */
async function readCosts(supabase: SupabaseClient, cycleDay: number, signal: AbortSignal): Promise<Map<string, CostRow> | null> {
  try {
    const { data, error } = await supabase.rpc("telegram_menu_costs", { p_cycle_day: cycleDay }).abortSignal(signal);
    if (error) {
      console.error("telegram menu: cost read failed", error.code);
      return null;
    }
    return new Map(((data ?? []) as CostRow[]).map((row) => [row.variant_id, row]));
  } catch (error) {
    console.error("telegram menu: cost read failed", error instanceof Error ? error.name : "unknown error");
    return null;
  }
}

/**
 * The day's menu, or null when nothing is served that day (no active level has a dish). Throws when a read fails or
 * `signal` aborts, so the drain can try again later.
 */
export async function loadMenuDay(supabase: SupabaseClient, day: string, signal: AbortSignal): Promise<MenuDayInput | null> {
  if (!ISO_DAY.test(day)) throw new Error("menu day: bad day");

  const [cycleRead, programsRead] = await Promise.all([
    supabase.from("settings").select("key, value").in("key", [CYCLE_KEYS.anchor, CYCLE_KEYS.days]).abortSignal(signal),
    supabase
      .from("programs")
      .select("name, tag_color, sort, active, variants:program_variants(id, kcal, sort, active, price_per_day)")
      .order("sort")
      .abortSignal(signal),
  ]);
  if (cycleRead.error) throw new Error(`menu day: cycle ${cycleRead.error.code}`);
  if (programsRead.error) throw new Error(`menu day: programs ${programsRead.error.code}`);
  // The site's fallbacks (src/lib/data/catalog.ts; private.cycle_anchor of 0023, private.cycle_days of 0049).
  const cycle = menuCycleOf((cycleRead.data ?? []) as { key: string; value: unknown }[], DEMO_ANCHOR);
  const cycleDay = cycleDayFor(new Date(`${day}T00:00:00+05:00`), cycle.anchor, cycle.days);

  const variants = ((programsRead.data ?? []) as unknown as ProgramRow[])
    .filter((program) => program.active)
    .flatMap((program) =>
      [...(program.variants ?? [])]
        .filter((variant) => variant.active)
        .sort((a, b) => a.sort - b.sort || a.kcal - b.kcal)
        .map((variant) => ({
          id: variant.id,
          program: program.name,
          tagColor: program.tag_color,
          kcal: variant.kcal,
          price: numberOrNull(variant.price_per_day),
        })),
    );
  if (variants.length === 0) return null;

  const [itemsRead, skipsRead, costs] = await Promise.all([
    supabase
      .from("menu_items")
      .select(
        "variant_id, slot, weight_g, dish:dishes(id, name_ru, kcal_100, protein_100, fat_100, carbs_100, " +
          "card:tech_cards(batch_output_g, lines:tech_card_lines(quantity, unit, " +
          "ingredient:ingredients(unit, pieces_per_unit, usual_price, loss_pct))))",
      )
      .eq("cycle_day", cycleDay)
      .in(
        "variant_id",
        variants.map((variant) => variant.id),
      )
      .abortSignal(signal),
    supabase
      .from("menu_skips")
      .select("variant_id, slot")
      .eq("cycle_day", cycleDay)
      .in(
        "variant_id",
        variants.map((variant) => variant.id),
      )
      .abortSignal(signal),
    readCosts(supabase, cycleDay, signal),
  ]);
  if (itemsRead.error) throw new Error(`menu day: menu ${itemsRead.error.code}`);
  // A failed skips read counts as none (logged), as on the site: a day then needs every meal its count serves.
  if (skipsRead.error) console.error("telegram menu: skips read failed", skipsRead.error.code);
  const skipsOf = new Map<string, Slot[]>();
  for (const skip of (skipsRead.data ?? []) as { variant_id: string; slot: string }[]) {
    if (isSlot(skip.slot)) skipsOf.set(skip.variant_id, [...(skipsOf.get(skip.variant_id) ?? []), skip.slot]);
  }

  const dishes = new Map<string, DishRow>();
  const byVariant = new Map<string, { slot: Slot; dishId: string; weightG: number }[]>();
  for (const item of (itemsRead.data ?? []) as unknown as ItemRow[]) {
    const dish = Array.isArray(item.dish) ? item.dish[0] : item.dish;
    if (!isSlot(item.slot) || !dish) continue;
    dishes.set(dish.id, dish);
    byVariant.set(item.variant_id, [
      ...(byVariant.get(item.variant_id) ?? []),
      { slot: item.slot, dishId: dish.id, weightG: Number(item.weight_g) },
    ]);
  }

  const levels = variants
    .map((variant) => ({
      program: variant.program,
      tagColor: variant.tagColor,
      kcal: variant.kcal,
      price: variant.price,
      cost: costs
        ? levelCost(
            costs.get(variant.id),
            (byVariant.get(variant.id) ?? []).map((item) => item.slot),
            skipsOf.get(variant.id) ?? [],
          )
        : null,
      items: (byVariant.get(variant.id) ?? []).sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot)),
    }))
    .filter((level) => level.items.length > 0);
  if (levels.length === 0) return null;

  return {
    day,
    cycleDay,
    levels,
    dishes: [...dishes.values()].map((dish) => ({
      id: dish.id,
      name: dish.name_ru,
      kcal_100: Number(dish.kcal_100),
      protein_100: Number(dish.protein_100),
      fat_100: Number(dish.fat_100),
      carbs_100: Number(dish.carbs_100),
      ...dishCost(dish),
    })),
  };
}
