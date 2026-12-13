import type { Locale } from "@/i18n/config";
import { DEFAULT_CATEGORY_ICON, iconKeyOr, type IngredientIconKey } from "@/lib/ingredient-icons";
import { ingredientImage } from "@/lib/ingredient-images";
import { localized } from "./localized";

/*
 * What a calorie level is cooked from, for the program page's ingredient cards (docs/plans/
 * ingredient-catalogue-program-cards.md, slice 5). The rows come from public.program_ingredients()
 * (migration 0036): names, icon, category and order only, never a price, quantity or dish. Shared by the
 * data layer (catalog.ts), the demo catalogue and the components; plain module, no server-only code.
 */

/** One item of a level's list in public.program_ingredients(), as PostgREST sends it. */
export type ProgramIngredientItem = {
  ingredient_id: string;
  name_ru: string;
  name_uz: string;
  /** Empty (or absent before migration 0043): the site shows the Russian name (src/lib/data/localized.ts). */
  name_en: string;
  /** The ingredient's own icon, else its category's (an icon key of src/lib/ingredient-icons.ts). */
  icon: string;
  category_id: string;
  category_name_ru: string;
  category_name_uz: string;
  category_name_en: string;
  category_sort: number;
  /** 1, 2, 3 … within the level: the ingredient used most over the 30-day menu first. */
  rank: number;
};

/** One row of public.program_ingredients(): a level and its items (one row per level, so no row cap can cut a list). */
export type ProgramIngredientRow = {
  variant_id: string;
  items: ProgramIngredientItem[];
};

export type LevelIngredient = {
  id: string;
  name_ru: string;
  name_uz: string;
  name_en: string;
  icon: IngredientIconKey;
  /**
   * The card's picture (/ingredients/tomato.webp), else null and the card shows `icon`. Today a generic picture picked
   * from the Russian name (src/lib/ingredient-images.ts), worked out here on the server so the mapping never ships to
   * the browser; a product's own photo, once the catalogue has one, would take its place.
   */
  image: string | null;
  rank: number;
};

export type LevelIngredientGroup = {
  id: string;
  name_ru: string;
  name_uz: string;
  name_en: string;
  items: LevelIngredient[];
};

/** A level's ingredients: categories by their sort, inside each the most used first. */
export type LevelIngredients = {
  /** How many ingredients (the cards rendered). */
  count: number;
  groups: LevelIngredientGroup[];
};

/** Calorie level id → its ingredients. A level without a list has no entry. */
export type ProgramIngredients = Record<string, LevelIngredients>;

const str = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : Number(value));

/**
 * Groups each level's items by category. An item without an id or a name is dropped (a database answer of another
 * shape must not put an empty card on the page); an unknown icon key falls back to the default one.
 */
export function groupProgramIngredients(rows: unknown): ProgramIngredients {
  if (!Array.isArray(rows)) return {};
  type Group = LevelIngredientGroup & { sort: number };
  const levels = new Map<string, Map<string, Group>>();

  for (const level of rows as Record<string, unknown>[]) {
    if (!level || typeof level !== "object" || !Array.isArray(level.items)) continue;
    const variantId = str(level.variant_id);
    if (!variantId) continue;
    for (const raw of level.items as Record<string, unknown>[]) {
      if (!raw || typeof raw !== "object") continue;
      const id = str(raw.ingredient_id);
      const categoryId = str(raw.category_id);
      const nameRu = str(raw.name_ru).trim();
      const nameUz = str(raw.name_uz).trim();
      if (!id || !categoryId || !nameRu || !nameUz) continue;

      let groups = levels.get(variantId);
      if (!groups) {
        groups = new Map();
        levels.set(variantId, groups);
      }
      let group = groups.get(categoryId);
      if (!group) {
        const sort = num(raw.category_sort);
        group = {
          id: categoryId,
          name_ru: str(raw.category_name_ru),
          name_uz: str(raw.category_name_uz),
          name_en: str(raw.category_name_en),
          sort: Number.isFinite(sort) ? sort : Number.MAX_SAFE_INTEGER,
          items: [],
        };
        groups.set(categoryId, group);
      }
      if (group.items.some((item) => item.id === id)) continue;
      const rank = num(raw.rank);
      const icon = iconKeyOr(raw.icon, DEFAULT_CATEGORY_ICON);
      group.items.push({
        id,
        name_ru: nameRu,
        name_uz: nameUz,
        name_en: str(raw.name_en).trim(),
        icon,
        image: ingredientImage(nameRu, icon),
        rank: Number.isFinite(rank) ? rank : Number.MAX_SAFE_INTEGER,
      });
    }
  }

  const result: ProgramIngredients = {};
  for (const [variantId, groups] of levels) {
    const list = [...groups.values()]
      .sort((a, b) => a.sort - b.sort || a.name_ru.localeCompare(b.name_ru, "ru"))
      .map((group) => ({
        id: group.id,
        name_ru: group.name_ru,
        name_uz: group.name_uz,
        name_en: group.name_en,
        items: group.items.sort((a, b) => a.rank - b.rank || a.name_ru.localeCompare(b.name_ru, "ru")),
      }));
    result[variantId] = { count: list.reduce((sum, group) => sum + group.items.length, 0), groups: list };
  }
  return result;
}

/** How many cards the strip on /order and /menu shows (docs/plans/ingredient-catalogue-program-cards.md, slice 6). */
export const STRIP_SIZE = 12;

/** A level's first `size` ingredients by rank, across categories: the most used first. */
export function topIngredients(level: LevelIngredients | undefined, size = STRIP_SIZE): LevelIngredient[] {
  if (!level) return [];
  return level.groups
    .flatMap((group) => group.items)
    .sort((a, b) => a.rank - b.rank || a.name_ru.localeCompare(b.name_ru, "ru"))
    .slice(0, size);
}

/** The strip's cards of a level (IngredientStrip): the first twelve by rank, names in the page's language. */
export function stripIngredients(
  level: LevelIngredients | undefined,
  locale: Locale,
): { id: string; name: string; icon: IngredientIconKey; image: string | null }[] {
  return topIngredients(level).map((item) => ({
    id: item.id,
    name: localized(item, "name", locale),
    icon: item.icon,
    image: item.image,
  }));
}
