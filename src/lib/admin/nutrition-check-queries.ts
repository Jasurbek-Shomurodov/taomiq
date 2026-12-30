import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NutritionDiff } from "./nutrition-check";
import { readCapped } from "./stats";
import { loadDishNutrition } from "./tech-card-queries";

/** The API returns at most this many rows per request. */
const API_PAGE = 1000;
/** The most dishes the check reads (main dishes and their level copies; about 600 in December 2026). */
const DISHES_CAP = 10_000;

type DishRow = {
  id: string;
  name_ru: string;
  name_uz: string;
  name_en: string | null;
  code: string | null;
  kcal_100: number | string;
  protein_100: number | string;
  fat_100: number | string;
  carbs_100: number | string;
  active: boolean;
  archived_at: string | null;
  nutrition_from_card: boolean;
  base_dish_id: string | null;
  level_variant_id: string | null;
};
type LevelRow = { id: string; kcal: number; archived_at: string | null; program: { name: string } | { name: string }[] | null };

export type NutritionCheck = {
  /** Dishes typed by hand whose card can be calculated and gives other numbers, in no order. */
  diffs: NutritionDiff[];
  /** Dishes typed by hand whose card is missing or cannot be calculated, so there is nothing to compare with. */
  unknown: number;
};

/**
 * Every dish in use whose numbers are typed by hand, against its tech card (public.dish_nutrition, migration 0033: the
 * database does the sum and the comparison). Main dishes and level copies; not archived dishes, nor the copies of an
 * archived level. Dishes already on "from the card" follow it by themselves. Throws on a failed read. The screen lists
 * this and the action switches only what this returns at that moment.
 */
export async function loadNutritionCheck(supabase: SupabaseClient): Promise<NutritionCheck> {
  const page = async (from: number, to: number): Promise<DishRow[]> => {
    const { data, error } = await supabase
      .from("dishes")
      .select(
        "id, name_ru, name_uz, name_en, code, kcal_100, protein_100, fat_100, carbs_100, active, archived_at, nutrition_from_card, base_dish_id, level_variant_id",
      )
      .order("id", { ascending: true })
      .range(from, to);
    if (error) {
      if (error.code === "PGRST103") return [];
      throw new Error(`dishes: ${error.code} ${error.message}`);
    }
    return (data ?? []) as DishRow[];
  };
  const [dishes, nutrition, levelsRead] = await Promise.all([
    readCapped(page, DISHES_CAP, API_PAGE),
    loadDishNutrition(supabase),
    supabase.from("program_variants").select("id, kcal, archived_at, program:programs(name)"),
  ]);
  if (levelsRead.error) throw new Error(`levels: ${levelsRead.error.code} ${levelsRead.error.message}`);
  if (dishes.partial) console.error(`nutrition check: more than ${DISHES_CAP} dishes, the list is cut`);
  const levels = new Map(((levelsRead.data ?? []) as LevelRow[]).map((level) => [level.id, level]));

  const diffs: NutritionDiff[] = [];
  let unknown = 0;
  for (const dish of dishes.rows) {
    if (dish.archived_at || dish.nutrition_from_card) continue;
    const level = dish.level_variant_id ? levels.get(dish.level_variant_id) : undefined;
    if (level?.archived_at) continue;
    const card = nutrition.get(dish.id);
    if (!card || card.per100 === null) {
      unknown += 1;
      continue;
    }
    if (card.differs !== true) continue;
    const program = Array.isArray(level?.program) ? level.program[0] : level?.program;
    diffs.push({
      id: dish.id,
      name_ru: dish.name_ru,
      name_uz: dish.name_uz,
      name_en: dish.name_en ?? "",
      code: dish.code || null,
      copy: Boolean(dish.base_dish_id),
      level: level ? `${program?.name ?? ""} ${level.kcal}`.trim() : null,
      active: dish.active,
      stored: {
        kcal: Number(dish.kcal_100),
        protein: Number(dish.protein_100),
        fat: Number(dish.fat_100),
        carbs: Number(dish.carbs_100),
      },
      card: card.per100,
    });
  }
  return { diffs, unknown };
}
