import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadRecipes } from "./tech-card-queries";
import type { Names, TechUnit } from "./tech-cards";

/*
 * A main dish's recipe per calorie level (docs/plans/kitchen-pdf-menu.md): its level copies (migration 0050), each with
 * its own tech card whose yield is one portion, read side by side like the kitchen PDF's table. Every staff member reads
 * it: the copies (dishes), the levels (program_variants) and the cards (public.tech_card_recipes) are staff-readable,
 * and nothing here carries a price.
 */

/** One level's column: its copy, its program and kcal, its portion (the card's yield) and the portion's kcal. */
export type LevelRecipeColumn = {
  dishId: string;
  code: string | null;
  program: string;
  kcal: number;
  /** The card's yield, grams: one portion. Null when the copy has no card. */
  portionG: number | null;
  /** The copy's kcal per 100 g × the portion; null without a portion. */
  portionKcal: number | null;
  /** Thousandths per ingredient row key (rowKey). */
  quantities: Map<string, number>;
};

/** One ingredient row: its names and the unit its quantities are in. */
export type LevelRecipeRow = Names & { key: string; unit: TechUnit };

export type LevelRecipes = { columns: LevelRecipeColumn[]; rows: LevelRecipeRow[]; programs: { name: string; span: number }[] };

const rowKey = (ingredientId: string, unit: TechUnit) => `${ingredientId}|${unit}`;

type CopyRow = { id: string; code: string | null; kcal_100: number | string; base_dish_id: string | null; level_variant_id: string | null; archived_at: string | null };
type LevelRow = { id: string; kcal: number; program: { name: string; sort: number } | { name: string; sort: number }[] | null };

/**
 * The per-level recipes of main dish `mainId`; null when it has no level copy (not archived). Columns go by program
 * (its sort) then kcal; rows are the ingredients in the order they first appear across the columns. Throws on a failed
 * read (the page says so and keeps the rest).
 */
export async function readLevelRecipes(supabase: SupabaseClient, mainId: string): Promise<LevelRecipes | null> {
  const { data, error } = await supabase
    .from("dishes")
    .select("id, code, kcal_100, base_dish_id, level_variant_id, archived_at")
    .eq("base_dish_id", mainId);
  if (error) throw new Error(`level copies: ${error.code} ${error.message}`);
  // Checked again here: a copy belongs to this dish and to a level.
  const copies = ((data ?? []) as CopyRow[]).filter((row) => row.base_dish_id === mainId && row.level_variant_id && !row.archived_at);
  if (copies.length === 0) return null;

  const [levelsRead, recipes] = await Promise.all([
    supabase
      .from("program_variants")
      .select("id, kcal, program:programs(name, sort)")
      .in("id", [...new Set(copies.map((copy) => copy.level_variant_id as string))]),
    loadRecipes(supabase, copies.map((copy) => copy.id)),
  ]);
  if (levelsRead.error) throw new Error(`level copies: levels ${levelsRead.error.code} ${levelsRead.error.message}`);
  const levels = new Map(
    ((levelsRead.data ?? []) as LevelRow[]).map((level) => {
      const program = Array.isArray(level.program) ? level.program[0] : level.program;
      return [level.id, { kcal: Number(level.kcal), program: program?.name ?? "", sort: Number(program?.sort ?? 0) }];
    }),
  );

  const rows = new Map<string, LevelRecipeRow>();
  const ordered = copies
    .map((copy) => ({ copy, level: levels.get(copy.level_variant_id as string) }))
    .filter((entry): entry is { copy: CopyRow; level: { kcal: number; program: string; sort: number } } => entry.level !== undefined)
    .sort((a, b) => a.level.sort - b.level.sort || a.level.program.localeCompare(b.level.program) || a.level.kcal - b.level.kcal);
  const columns: LevelRecipeColumn[] = ordered.map(({ copy, level }) => {
    const recipe = recipes.get(copy.id);
    const quantities = new Map<string, number>();
    for (const line of recipe?.lines ?? []) {
      const key = rowKey(line.ingredientId, line.unit);
      if (!rows.has(key)) rows.set(key, { key, unit: line.unit, name_ru: line.name_ru, name_uz: line.name_uz, name_en: line.name_en });
      quantities.set(key, (quantities.get(key) ?? 0) + line.milli);
    }
    const portionG = recipe && recipe.batchOutputG > 0 ? recipe.batchOutputG : null;
    const kcal100 = Number(copy.kcal_100);
    return {
      dishId: copy.id,
      code: copy.code,
      program: level.program,
      kcal: level.kcal,
      portionG,
      portionKcal: portionG !== null && Number.isFinite(kcal100) ? Math.round((kcal100 * portionG) / 100) : null,
      quantities,
    };
  });
  if (columns.length === 0) return null;

  const programs: { name: string; span: number }[] = [];
  for (const column of columns) {
    const last = programs[programs.length - 1];
    if (last && last.name === column.program) last.span += 1;
    else programs.push({ name: column.program, span: 1 });
  }
  return { columns, rows: [...rows.values()], programs };
}
