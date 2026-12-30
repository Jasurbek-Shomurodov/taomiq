"use server";

import { refresh, updateTag } from "next/cache";
import { getAdminDictionary } from "@/i18n/admin";
import { CATALOG_TAG } from "@/lib/data/catalog";
import { SLOTS } from "@/lib/data/types";
import { notifySiteChange } from "@/lib/indexnow/ping";
import { scheduleTelegramDrain } from "@/lib/telegram/drain";
import type { FormState } from "./actions";
import { requireLevelsAccess, requireOwner } from "./auth";
import { LEVELS_MANAGERS_KEY } from "./roles";
import {
  firstWithDish,
  levelsByNearness,
  menuChanges,
  menuComplete,
  menuForNewLevel,
  nearestLevel,
  ownRecipeShare,
  refitLevel,
  rowsForLevel,
  type LevelMenuRow,
  type LevelSkip,
} from "./level-menu";
import { levelRecipesOf, type BoardDishFigures, type LevelRecipes } from "./menu-board";
import { readMenuCycle } from "./queries";

/*
 * Calorie levels on the Programs page (docs/plans/calorie-levels.md, slice 1): add a level, change its calories and
 * meals, archive, restore, delete one nothing refers to. Every write goes through the security definer functions of
 * migration 0046 (add_program_level, update_program_level, archive_program_level, restore_program_level,
 * delete_program_level), which check who may (the owner; a manager while the owner's switch is on, slice 2) and refuse
 * what would hurt an order: those rules live in the database, these actions only put their answers into words. Each
 * action checks the same rule first (requireLevelsAccess); a manager's new level never carries a price (it is added at
 * 0, hidden, until the owner prices it).
 *
 * A new level's 30 days are filled at once from the nearest level of its program, and a change of calories or meals
 * re-fits its grams (level-menu.ts). Dishes taken from another level are placed as on the menu board: this level's own
 * recipe copy when it has one, else the main dish (a new level has no copies, so it cooks the main recipes scaled by
 * weight until the kitchen gives it its own). A re-fit never moves the portion of the level's own recipes, and the
 * answer says so. That menu write comes after the level's own write and is not one transaction with
 * it: when it fails, the level is saved and the answer says to open the menu board.
 */

type Client = Awaited<ReturnType<typeof requireLevelsAccess>>["supabase"];
type Dict = ReturnType<typeof getAdminDictionary>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type LevelState = FormState & { id?: string };

const KCAL_MIN = 500;
const KCAL_MAX = 6000;
// servedSlots (menu-board.ts) serves breakfast, lunch and dinner at the least, and at most the eight meals
// (docs/plans/eight-meals.md; add_program_level and update_program_level since 0048).
const MEALS_MIN = 3;
const MEALS_MAX = 8;

const whole = (value: unknown) => (typeof value === "number" ? value : Number(String(value ?? "").trim().replace(",", ".")));
const isKcal = (n: number) => Number.isInteger(n) && n >= KCAL_MIN && n <= KCAL_MAX;
const isMeals = (n: number) => Number.isInteger(n) && n >= MEALS_MIN && n <= MEALS_MAX;

/** The database's refusal in words. */
function refusal(error: { message: string; details?: string | null; code?: string }, t: Dict): string {
  const l = t.levels;
  const count = Number(error.details);
  const n = Number.isSafeInteger(count) && count > 0 ? count : 1;
  const message = error.message ?? "";
  if (message.includes("duplicate_kcal_archived")) return l.duplicateArchived;
  if (message.includes("duplicate_kcal") || error.code === "23505") return l.duplicate;
  if (message.includes("level_on_site")) return l.onSite;
  if (message.includes("live_orders")) return l.liveOrders(n);
  if (message.includes("has_orders")) return l.hasOrders(n);
  if (message.includes("has_cost_history")) return l.hasCostHistory;
  if (message.includes("invalid_level")) return l.invalid(KCAL_MIN, KCAL_MAX, MEALS_MIN, MEALS_MAX);
  if (message.includes("archived")) return l.archivedLevel;
  if (message.includes("not_found")) return l.notFound;
  if (message.includes("not_allowed") || error.code === "42501") return l.notAllowed;
  return t.common.saveFailed(message);
}

type LevelRow = { id: string; program_id: string; kcal: number; meals_per_day: number; active: boolean; archived_at: string | null };

async function readLevel(supabase: Client, id: string): Promise<LevelRow | null> {
  const { data, error } = await supabase
    .from("program_variants")
    .select("id, program_id, kcal, meals_per_day, active, archived_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as LevelRow | null) ?? null;
}

async function programSlug(supabase: Client, programId: string): Promise<string | null> {
  const { data } = await supabase.from("programs").select("slug").eq("id", programId).maybeSingle();
  return typeof data?.slug === "string" ? data.slug : null;
}

/** The program's other levels that are not archived: where a new or changed level takes its dishes from. */
async function siblingLevels(supabase: Client, programId: string): Promise<{ id: string; kcal: number }[]> {
  const { data, error } = await supabase.from("program_variants").select("id, kcal, archived_at").eq("program_id", programId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; kcal: number; archived_at: string | null }[]).filter((level) => !level.archived_at);
}

/** A level's skipped meals (menu_skips, migration 0046: the menu board's per-level tick). */
async function readSkips(supabase: Client, variantId: string): Promise<LevelSkip[]> {
  const { data, error } = await supabase.from("menu_skips").select("cycle_day, slot").eq("variant_id", variantId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as LevelSkip[]).filter((row) => (SLOTS as readonly string[]).includes(row.slot));
}

type SavedRow = LevelMenuRow & { id: string };

async function readMenu(supabase: Client, variantId: string): Promise<SavedRow[]> {
  const { data, error } = await supabase.from("menu_items").select("id, cycle_day, slot, dish_id, weight_g").eq("variant_id", variantId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as SavedRow[]).filter((row) => (SLOTS as readonly string[]).includes(row.slot));
}

/** A menu row without its id, as level-menu.ts works with it. */
const plain = ({ cycle_day, slot, dish_id, weight_g }: LevelMenuRow): LevelMenuRow => ({ cycle_day, slot, dish_id, weight_g });

type DishRow = {
  id: string;
  kcal_100: number | string;
  protein_100: number | string;
  fat_100: number | string;
  carbs_100: number | string;
  default_weight_g: number;
  base_dish_id: string | null;
  level_variant_id: string | null;
  active: boolean;
  archived_at: string | null;
};
type RecipeDish = BoardDishFigures & { id: string; level: string | null; active: boolean };

const DISH_COLUMNS = "id, kcal_100, protein_100, fat_100, carbs_100, default_weight_g, base_dish_id, level_variant_id, active, archived_at";

const recipeDish = (row: DishRow): RecipeDish => ({
  id: row.id,
  kcal: Number(row.kcal_100),
  protein: Number(row.protein_100),
  fat: Number(row.fat_100),
  carbs: Number(row.carbs_100),
  weight: Number(row.default_weight_g),
  base: row.base_dish_id,
  level: row.level_variant_id,
  active: row.active && !row.archived_at,
});

/**
 * The dishes a level's menu is worked out from: those of its own rows (`own`) and of the level it takes meals from
 * (`source`), and for the latter their main dishes and this level's own recipe copies of them (rowsForLevel).
 */
async function readRecipes(supabase: Client, levelId: string, own: readonly LevelMenuRow[], source: readonly LevelMenuRow[]): Promise<LevelRecipes> {
  const ids = [...new Set([...own, ...source].map((row) => row.dish_id))];
  if (ids.length === 0) return levelRecipesOf([]);
  const { data, error } = await supabase.from("dishes").select(DISH_COLUMNS).in("id", ids);
  if (error) throw new Error(error.message);
  const dishes = new Map(((data ?? []) as DishRow[]).map((row) => [row.id, recipeDish(row)]));

  const mains = [...new Set(source.map((row) => dishes.get(row.dish_id)?.base ?? row.dish_id))];
  if (mains.length > 0) {
    const missing = mains.filter((id) => !dishes.has(id));
    const reads = await Promise.all([
      supabase.from("dishes").select(DISH_COLUMNS).eq("level_variant_id", levelId).in("base_dish_id", mains),
      ...(missing.length > 0 ? [supabase.from("dishes").select(DISH_COLUMNS).in("id", missing)] : []),
    ]);
    for (const read of reads) {
      if (read.error) throw new Error(read.error.message);
      for (const row of (read.data ?? []) as DishRow[]) dishes.set(row.id, recipeDish(row));
    }
  }
  return levelRecipesOf(dishes.values());
}

/** Writes a level's new 30 days: the new or changed rows, then the rows that go. Throws on a failed write. */
async function writeMenu(supabase: Client, variantId: string, before: SavedRow[], after: LevelMenuRow[]): Promise<boolean> {
  const { upsert, remove } = menuChanges(before.map(plain), after);
  if (upsert.length > 0) {
    const { error } = await supabase
      .from("menu_items")
      .upsert(upsert.map((row) => ({ variant_id: variantId, ...plain(row) })), { onConflict: "variant_id,cycle_day,slot" });
    if (error) throw new Error(error.message);
  }
  const ids = before
    .filter((row) => remove.some((gone) => gone.cycle_day === row.cycle_day && gone.slot === row.slot))
    .map((row) => row.id);
  if (ids.length > 0) {
    const { error } = await supabase.from("menu_items").delete().in("id", ids);
    if (error) throw new Error(error.message);
  }
  return upsert.length > 0 || ids.length > 0;
}

/** After any level change: the site's catalogue cache, the page, the owner group's notice. */
function settle(change: { slug: string | null; onSite: boolean; menuOf?: string }) {
  updateTag(CATALOG_TAG);
  if (change.onSite) notifySiteChange({ kind: "program", slug: change.slug });
  if (change.menuOf && change.onSite) notifySiteChange({ kind: "menu", variantId: change.menuOf });
  refresh();
  scheduleTelegramDrain();
}

/**
 * Adds a calorie level to a program: hidden, at the price the owner gives (else 0), its 30 days filled from the
 * program's level with the nearest calories and fitted to its own.
 */
export async function addLevel(input: { programId: string; kcal: unknown; meals: unknown; price?: unknown }): Promise<LevelState> {
  const { supabase, staff, isOwner } = await requireLevelsAccess();
  const t = getAdminDictionary(staff.locale);
  const l = t.levels;
  const kcal = whole(input.kcal);
  const meals = whole(input.meals);
  // The price is the owner's: anything a manager's request carries is left out (add_program_level refuses it).
  const rawPrice =
    !isOwner || input.price === undefined || input.price === null || String(input.price).trim() === "" ? null : whole(input.price);
  if (!UUID_RE.test(String(input.programId ?? ""))) return { error: l.notFound };
  if (!isKcal(kcal) || !isMeals(meals)) return { error: l.invalid(KCAL_MIN, KCAL_MAX, MEALS_MIN, MEALS_MAX) };
  if (rawPrice !== null && !(Number.isInteger(rawPrice) && rawPrice >= 0)) return { error: l.priceInvalid };

  let source: { id: string; kcal: number } | null = null;
  // When the program's levels cannot be read, the level is still added, and the answer says its menu was not filled
  // (not that the program had no level to fill it from).
  let sourceFailed = false;
  try {
    source = nearestLevel(await siblingLevels(supabase, input.programId), kcal);
  } catch (error) {
    console.error("levels: program read failed", error instanceof Error ? error.message : error);
    sourceFailed = true;
  }

  const { data: id, error } = await supabase.rpc("add_program_level", {
    p_program_id: input.programId,
    p_kcal: kcal,
    p_meals: meals,
    p_price: rawPrice,
  });
  if (error || typeof id !== "string") {
    if (error) console.error("levels: add failed", error.code, error.message);
    return { error: error ? refusal(error, t) : t.common.saveFailed("") };
  }

  let menuError = false;
  let skipsError = false;
  let filled: "all" | "some" | "none" = "none";
  if (source) {
    try {
      const [rows, sourceSkips, cycle] = await Promise.all([
        readMenu(supabase, source.id),
        readSkips(supabase, source.id),
        readMenuCycle(supabase),
      ]);
      const recipes = await readRecipes(supabase, id, [], rows);
      const menu = menuForNewLevel(rowsForLevel(rows.map(plain), recipes, id, kcal, meals), recipes.dishes, kcal, meals, sourceSkips);
      await writeMenu(supabase, id, [], menu.rows);
      // A level served more meals than its source, or a source with gaps, leaves meals for the chef to fill.
      if (menu.rows.length > 0) filled = menuComplete(menu.rows, menu.skips, meals, cycle.days) ? "all" : "some";
      if (menu.skips.length > 0) {
        const { error: skipError } = await supabase
          .from("menu_skips")
          .insert(menu.skips.map((skip) => ({ variant_id: id, cycle_day: skip.cycle_day, slot: skip.slot })));
        // The dishes are saved by now: the menu is filled, only the skipped meals are not marked.
        if (skipError) {
          console.error("levels: skips failed", skipError.code, skipError.message);
          skipsError = true;
        }
      }
    } catch (failure) {
      console.error("levels: menu fill failed", failure instanceof Error ? failure.message : failure);
      menuError = true;
    }
  }

  // A new level is hidden: the public site does not show it yet.
  settle({ slug: null, onSite: false });
  if (menuError || sourceFailed) return { error: l.menuNotFilled, id };
  if (skipsError) return { error: l.skipsNotSaved, id };
  return { ok: filled === "all" ? l.added : filled === "some" ? l.addedPartly : l.addedEmpty, id };
}

/**
 * Changes a level's calories and meals; its 30 days are re-fitted to them, all but the level's own recipes, which keep the
 * kitchen's portions. The answer says what happened: to the portions when the calories changed, to the meals when their
 * number did, with a word when a meal is left without a dish.
 */
export async function updateLevel(input: { id: string; kcal: unknown; meals: unknown }): Promise<LevelState> {
  const { supabase, staff } = await requireLevelsAccess();
  const t = getAdminDictionary(staff.locale);
  const l = t.levels;
  const kcal = whole(input.kcal);
  const meals = whole(input.meals);
  if (!UUID_RE.test(String(input.id ?? ""))) return { error: l.notFound };
  if (!isKcal(kcal) || !isMeals(meals)) return { error: l.invalid(KCAL_MIN, KCAL_MAX, MEALS_MIN, MEALS_MAX) };

  let before: LevelRow | null;
  try {
    before = await readLevel(supabase, input.id);
  } catch (error) {
    console.error("levels: read failed", error instanceof Error ? error.message : error);
    return { error: t.common.saveFailed(error instanceof Error ? error.message : "") };
  }
  if (!before) return { error: l.notFound };
  if (before.kcal === kcal && before.meals_per_day === meals) return { ok: t.common.saved };

  const { error } = await supabase.rpc("update_program_level", { p_id: input.id, p_kcal: kcal, p_meals: meals });
  if (error) {
    console.error("levels: update failed", error.code, error.message);
    return { error: refusal(error, t) };
  }

  let menuError = false;
  let menuChanged = false;
  let ownRecipes: ReturnType<typeof ownRecipeShare> = "none";
  let complete = true;
  const mealsChanged = before.meals_per_day !== meals;
  try {
    // The level's skips after the change: a new meal count has dropped the ones it no longer serves (0046), the rest
    // stay, and a skipped meal stays out of the re-fitted days.
    const [own, skips, cycle, siblings] = await Promise.all([
      readMenu(supabase, input.id),
      readSkips(supabase, input.id),
      readMenuCycle(supabase),
      mealsChanged ? siblingLevels(supabase, before.program_id) : [],
    ]);
    // A meal the level has no dish for comes from the nearest level that has one there.
    const nearest = levelsByNearness(siblings.filter((level) => level.id !== input.id), kcal);
    const source = firstWithDish(await Promise.all(nearest.map((level) => readMenu(supabase, level.id))));
    const recipes = await readRecipes(supabase, input.id, own, source);
    const menu = refitLevel(own.map(plain), recipes.dishes, kcal, meals, {
      source: rowsForLevel(source.map(plain), recipes, input.id, kcal, meals),
      mealsChanged,
      skips,
    });
    menuChanged = await writeMenu(supabase, input.id, own, menu);
    ownRecipes = ownRecipeShare(menu.filter((row) => row.cycle_day <= cycle.days), recipes.dishes);
    complete = menuComplete(menu, skips, meals, cycle.days);
  } catch (failure) {
    console.error("levels: menu refit failed", failure instanceof Error ? failure.message : failure);
    menuError = true;
  }

  settle({ slug: before.active ? await programSlug(supabase, before.program_id) : null, onSite: before.active, menuOf: menuChanged ? input.id : undefined });
  if (menuError) return { error: l.menuNotFitted };
  const kept = before.kcal === kcal || ownRecipes === "none" ? null : ownRecipes === "all" ? l.savedOwnRecipes : l.savedSomeOwnRecipes;
  if (!mealsChanged) return { ok: kept ?? t.common.saved };
  return { ok: [kept ?? l.savedMeals, ...(complete ? [] : [l.mealsEmpty])].join(" ") };
}

/** Archives a level: off the site and out of the menu board; its menu, orders and cost history stay. */
export async function archiveLevel(id: string): Promise<LevelState> {
  const { supabase, staff } = await requireLevelsAccess();
  const t = getAdminDictionary(staff.locale);
  if (!UUID_RE.test(String(id ?? ""))) return { error: t.levels.notFound };
  let before: LevelRow | null = null;
  try {
    before = await readLevel(supabase, id);
  } catch (error) {
    console.error("levels: read failed", error instanceof Error ? error.message : error);
  }
  const { error } = await supabase.rpc("archive_program_level", { p_id: id });
  if (error) {
    console.error("levels: archive failed", error.code, error.message);
    return { error: refusal(error, t) };
  }
  const onSite = before?.active === true;
  settle({ slug: onSite && before ? await programSlug(supabase, before.program_id) : null, onSite });
  return { ok: t.levels.archived };
}

/** Brings an archived level back, hidden: the owner checks its price and menu and turns it on. */
export async function restoreLevel(id: string): Promise<LevelState> {
  const { supabase, staff, isOwner } = await requireLevelsAccess();
  const t = getAdminDictionary(staff.locale);
  if (!UUID_RE.test(String(id ?? ""))) return { error: t.levels.notFound };
  // The answer is how many menu rows went because their dish was archived while the level was (migration 0046).
  const { data: dropped, error } = await supabase.rpc("restore_program_level", { p_id: id });
  if (error) {
    console.error("levels: restore failed", error.code, error.message);
    return { error: refusal(error, t) };
  }
  settle({ slug: null, onSite: false });
  const n = Number(dropped);
  return { ok: Number.isSafeInteger(n) && n > 0 ? t.levels.restoredDropped(n) : isOwner ? t.levels.restored : t.levels.restoredManager };
}

/** Deletes a level nothing refers to (no order, no cost history), with its menu. Cannot be undone. */
export async function deleteLevel(id: string): Promise<LevelState> {
  const { supabase, staff } = await requireLevelsAccess();
  const t = getAdminDictionary(staff.locale);
  if (!UUID_RE.test(String(id ?? ""))) return { error: t.levels.notFound };
  let before: LevelRow | null = null;
  try {
    before = await readLevel(supabase, id);
  } catch (error) {
    console.error("levels: read failed", error instanceof Error ? error.message : error);
  }
  const { error } = await supabase.rpc("delete_program_level", { p_id: id });
  if (error) {
    console.error("levels: delete failed", error.code, error.message);
    return { error: refusal(error, t) };
  }
  const onSite = before?.active === true;
  settle({ slug: onSite && before ? await programSlug(supabase, before.program_id) : null, onSite });
  return { ok: t.levels.deleted };
}

/**
 * The owner's switch on Settings (slice 2): `enabled` = "on" lets managers work on calorie levels (never prices). Owner
 * only, like every setting (requireOwner; the settings write policy, 0003). The database checks the value is a boolean
 * (settings_check_levels_managers, 0046); the audit trigger records the change and the owner group hears of it.
 */
export async function saveLevelsManagers(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, staff } = await requireOwner();
  const s = getAdminDictionary(staff.locale).settings;
  const value = form.get("enabled") === "on";
  const { error } = await supabase.from("settings").upsert({ key: LEVELS_MANAGERS_KEY, value }, { onConflict: "key" });
  if (error) {
    console.error("settings: save failed", LEVELS_MANAGERS_KEY, error.code, error.message);
    if (error.code === "42501") return { error: s.errors.denied };
    if (error.code === "23514") return { error: s.errors.invalid };
    return { error: s.errors.saveFailed };
  }
  refresh();
  // The change notice of the save (migration 0042), after the response.
  scheduleTelegramDrain();
  return { ok: s.saved };
}
