import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readCycleDays } from "@/lib/data/types";
import type { PricesInput, PricesItem } from "./pricesCard";

/*
 * The ingredient price card's data (./pricesCard.ts): every ingredient that is not archived and that a tech card of a
 * dish on the menu uses (menu_items → tech_card_lines → ingredients, any level, any day within the cycle's length; days
 * kept from a longer cycle do not count, migration 0049), with its category, purchase unit, usual price and the weight
 * of one piece. Categories that are not food (ingredient_categories.is_food, 0035: packaging) are left out. Read with
 * the server's secret key by the drain when it sends a prices row (kind 'menu', payload view 'prices'). Prices only,
 * no personal data.
 *
 * Three round trips under the one AbortSignal the caller passes: the cycle's length, the dishes on the menu (each dish
 * once, with one menu item embedded to prove it is there, so a full menu is not read row by row), then the ingredients
 * their cards use (each ingredient once, one card line embedded; in parallel parts of 80 dishes when the menu has more).
 */

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** More than any kitchen's catalogue; a read past it would be cut by the API's row limit anyway. */
const MAX_ROWS = 1000;
/** Dish ids per ingredients read (about 3 KB of address). */
const ID_CHUNK = 80;

type CategoryRow = { name_ru: string; sort: number | string; is_food: boolean };

type IngredientRow = {
  id: string;
  name_ru: string;
  unit: string;
  usual_price: number | string | null;
  piece_weight_g: number | string | null;
  ingredient_categories: CategoryRow | CategoryRow[] | null;
};

const numberOrNull = (value: unknown) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** The card's data for `day` (the "as of" date only). Throws when a read fails or `signal` aborts. */
export async function loadPricesDay(supabase: SupabaseClient, day: string, signal: AbortSignal): Promise<PricesInput> {
  if (!ISO_DAY.test(day)) throw new Error("prices day: bad day");

  // The cycle's length (settings.cycle_days; a missing row is 30, as private.cycle_days()).
  const lengthRead = await supabase.from("settings").select("value").eq("key", "cycle_days").abortSignal(signal);
  if (lengthRead.error) throw new Error(`prices day: cycle ${lengthRead.error.code}`);
  const cycleDays = readCycleDays(((lengthRead.data ?? []) as { value: unknown }[])[0]?.value);

  const dishesRead = await supabase
    .from("dishes")
    .select("id, menu_items!inner(id)")
    .lte("menu_items.cycle_day", cycleDays)
    .limit(1, { referencedTable: "menu_items" })
    .limit(MAX_ROWS)
    .abortSignal(signal);
  if (dishesRead.error) throw new Error(`prices day: dishes ${dishesRead.error.code}`);
  const dishIds = ((dishesRead.data ?? []) as { id: string }[]).map((dish) => dish.id);
  if (dishIds.length === 0) return { day, items: [] };

  // The dish ids go in the address: in parts, so a long menu never makes it too long.
  const parts: string[][] = [];
  for (let i = 0; i < dishIds.length; i += ID_CHUNK) parts.push(dishIds.slice(i, i + ID_CHUNK));
  const reads = await Promise.all(
    parts.map((ids) =>
      supabase
        .from("ingredients")
        .select(
          "id, name_ru, unit, usual_price, piece_weight_g, " +
            "ingredient_categories!inner(name_ru, sort, is_food), tech_card_lines!inner(dish_id)",
        )
        .is("archived_at", null)
        .eq("ingredient_categories.is_food", true)
        .in("tech_card_lines.dish_id", ids)
        .limit(1, { referencedTable: "tech_card_lines" })
        .limit(MAX_ROWS)
        .abortSignal(signal),
    ),
  );
  const rows = new Map<string, IngredientRow>();
  for (const read of reads) {
    if (read.error) throw new Error(`prices day: ingredients ${read.error.code}`);
    for (const row of (read.data ?? []) as unknown as IngredientRow[]) rows.set(row.id, row);
  }

  const items: PricesItem[] = [];
  for (const row of rows.values()) {
    const category = Array.isArray(row.ingredient_categories) ? row.ingredient_categories[0] : row.ingredient_categories;
    if (!category || category.is_food === false) continue;
    items.push({
      category: category.name_ru,
      categorySort: numberOrNull(category.sort) ?? 100,
      name: row.name_ru,
      unit: row.unit,
      price: numberOrNull(row.usual_price),
      pieceWeightG: numberOrNull(row.piece_weight_g),
    });
  }
  return { day, items };
}
