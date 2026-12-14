import type { SupabaseClient } from "@supabase/supabase-js";
import type { Dish } from "@/lib/data/types";

/**
 * Per-level recipe copies (migration 0050, docs/plans/kitchen-pdf-menu.md): a hidden copy of a main dish for one calorie
 * level, with its own tech card. Lists and pickers leave copies out (the main dish stands for them); lookups by id
 * (a menu cell's name, kitchen sheets, prints) still find them, so listDishes() returns every dish.
 */
export const isLevelCopy = (dish: Pick<Dish, "base_dish_id">): boolean => !!dish.base_dish_id;

/**
 * A dish id → its main dish's id (a copy's base_dish_id, else the id itself): the menu views compare dishes by it, so a
 * meal whose levels each hold their own copy of one dish is one dish, and a repeat counts the main dish.
 */
export function mainDishOf(dishes: readonly Pick<Dish, "id" | "base_dish_id">[]): (id: string) => string {
  const base = new Map(dishes.filter((dish) => dish.base_dish_id).map((dish) => [dish.id, dish.base_dish_id as string]));
  return (id) => base.get(id) ?? id;
}

/** What a copy's pages say about it: its main dish and its calorie level ("Balance 1500"); null on a main dish. */
export type LevelCopyNote = { mainId: string; level: string | null };

/**
 * The note of a copy: the main dish's id and the level's program and kcal. A failed level read leaves `level` null (the
 * note then only links to the main dish), never the page.
 */
export async function readLevelCopyNote(supabase: SupabaseClient, dish: Dish): Promise<LevelCopyNote | null> {
  if (!dish.base_dish_id) return null;
  let level: string | null = null;
  if (dish.level_variant_id) {
    const { data, error } = await supabase
      .from("program_variants")
      .select("kcal, program:programs(name)")
      .eq("id", dish.level_variant_id)
      .maybeSingle();
    if (error) console.error("level copy: level read failed", error.code);
    const row = data as { kcal: number; program: { name: string } | { name: string }[] | null } | null;
    const program = Array.isArray(row?.program) ? row.program[0] : row?.program;
    if (row) level = program?.name ? `${program.name} ${row.kcal}` : String(row.kcal);
  }
  return { mainId: dish.base_dish_id, level };
}
