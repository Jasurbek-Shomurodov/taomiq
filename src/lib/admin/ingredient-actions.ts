"use server";

import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { getAdminDictionary } from "@/i18n/admin";
import { CATALOG_TAG } from "@/lib/data/catalog";
import { notifySiteChange } from "@/lib/indexnow/ping";
import { DEFAULT_CATEGORY_ICON, isIngredientIconKey } from "@/lib/ingredient-icons";
import { scheduleTelegramDrain } from "@/lib/telegram/drain";
import type { FormState } from "./actions";
import { requireOwner, requireStockAccess } from "./auth";
import {
  NUTRITION_FIELDS,
  PRICE_SHEET_MAX,
  checkCategoryName,
  checkIngredient,
  hasIngredientErrors,
  ingredientRow,
  isIngredientUnit,
  readPrice,
  type Ingredient,
  type IngredientErrors,
  type IngredientInput,
  type PriceChange,
  type QuickIngredientInput,
} from "./ingredients";

/*
 * Ingredient catalogue writes (docs/plans/zarkebab-feature-port.md, slice 6; migration 0022). Owners and managers add
 * and edit ingredients (requireStockAccess; the table's policies check the same role); only the owner adds and renames
 * categories. Ingredients are archived, never deleted. Database errors are logged with their code and shown as a
 * sentence in the staff member's language.
 *
 * An ingredient's nutrition per 100 g and piece weight (docs/plans/nutrition-from-tech-cards.md, slice 1; migration
 * 0033) are saved with the rest of the form. The database recalculates the dishes whose tech card uses the ingredient
 * and that are switched to "from the card" (the triggers of 0033); nothing here writes a dish.
 *
 * Icons, the "show on the site" switch and the price sheet (docs/plans/ingredient-catalogue-program-cards.md, slice 2;
 * migration 0034): the icon and the switch are saved with the ingredient form, a category's icon with the category,
 * and the price sheet saves all its changed prices at once through public.ingredient_prices_save.
 *
 * The trimming loss (docs/plans/review-high-fixes.md, slice 7; migration 0058) is saved with the ingredient form. It
 * changes quantities to buy and costs, worked out by the database on the next read; the site shows neither.
 *
 * A save that changes what the public site shows refreshes its cached catalogue (CATALOG_TAG): an ingredient's
 * nutrition rewrites the numbers of the dishes on "from the card" in the database, and the program pages name the
 * ingredients of each level with their icons and categories (public.program_ingredients, 0036). So: a category save,
 * an ingredient's archive or restore, and an ingredient save that changes a name, the category, the icon, the switch,
 * the nutrition or the piece weight. The price sheet and a price-only save do not: prices never reach the site.
 */

export type IngredientFormState = { fields?: IngredientErrors; error?: string; ok?: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

function readInput(form: FormData): IngredientInput {
  return {
    name_ru: text(form, "name_ru"),
    name_uz: text(form, "name_uz"),
    name_en: text(form, "name_en"),
    category_id: text(form, "category_id"),
    unit: text(form, "unit"),
    usual_price: text(form, "usual_price"),
    pieces_per_unit: text(form, "pieces_per_unit"),
    kcal_100: text(form, "kcal_100"),
    protein_100: text(form, "protein_100"),
    fat_100: text(form, "fat_100"),
    carbs_100: text(form, "carbs_100"),
    piece_weight_g: text(form, "piece_weight_g"),
    loss_pct: text(form, "loss_pct"),
    icon: text(form, "icon"),
    show_on_site: text(form, "show_on_site") === "1" ? "1" : "0",
  };
}

/**
 * A refused write → the field it is about, or null. 23505: an active ingredient has the name; 23503: no such category;
 * 23514: one of the nutrition checks of 0033 or the loss's of 0058 (the form checks the same rules first, so this is a stale or bypassed form).
 */
function dbFieldError(error: { code?: string; message: string }): IngredientErrors | null {
  if (error.code === "23505") {
    return error.message.includes("name_uz") ? { name_uz: "duplicate" } : { name_ru: "duplicate" };
  }
  if (error.code === "23503") return { category: "required" };
  if (error.code === "23514") {
    if (error.message.includes("ingredients_nutrition_all_or_none")) return { nutrition: "incomplete" };
    if (error.message.includes("ingredients_nutrition_sum")) return { nutrition: "sum" };
    if (error.message.includes("ingredients_piece_weight_range")) return { piece_weight_g: "invalid" };
    if (error.message.includes("ingredients_loss_pct_range")) return { loss_pct: "invalid" };
    if (error.message.includes("ingredients_icon_key")) return { icon: "invalid" };
    const field = NUTRITION_FIELDS.find((key) => error.message.includes(`ingredients_${key}_range`));
    if (field) {
      const fields: IngredientErrors = {};
      fields[field] = "invalid";
      return fields;
    }
  }
  return null;
}

/** Adds (no id) or saves an ingredient, then goes back to the catalogue. */
export async function saveIngredient(_prev: IngredientFormState, form: FormData): Promise<IngredientFormState> {
  const { supabase, staff } = await requireStockAccess();
  const t = getAdminDictionary(staff.locale).ingredients;
  const id = text(form, "id");
  if (id && !UUID_RE.test(id)) return { error: t.errors.notFound };

  const input = readInput(form);
  const fields = checkIngredient(input, null);
  if (hasIngredientErrors(fields)) return { fields };
  const row = ingredientRow(input);

  // What the site may show before the save, to tell a change it sees from one it does not (a price, the unit).
  let before: Record<string, unknown> | null = null;
  if (id) {
    const { data: current, error: readError } = await supabase
      .from("ingredients")
      .select(SITE_FIELDS.join(", "))
      .eq("id", id)
      .maybeSingle();
    if (readError) {
      console.error("ingredients: read before save failed", readError.code);
      return { error: t.errors.failed };
    }
    if (!current) return { error: t.errors.notFound };
    before = current as unknown as Record<string, unknown>;
  }

  const { data, error } = id
    ? await supabase.from("ingredients").update(row).eq("id", id).select("id")
    : await supabase.from("ingredients").insert(row).select("id");
  if (error) {
    const field = dbFieldError(error);
    if (field) return { fields: field };
    console.error("ingredients: save failed", error.code);
    return { error: t.errors.failed };
  }
  if (!data?.length) return { error: t.errors.notFound };

  // A new ingredient is on no tech card yet, so the site cannot show it. An edit reaches the site when it changes what
  // the site reads: the nutrition and piece weight feed the dishes on "from the card" (0033), and the names, icon,
  // category and switch are the program pages' ingredient cards (0036). A price or a unit alone does not.
  if (before && siteFieldsChanged(before, row)) {
    updateTag(CATALOG_TAG);
    notifySiteChange({ kind: "dish" });
  }
  // The owner group's change notice (migration 0042), after the response.
  scheduleTelegramDrain();
  redirect("/ingredients");
}

/** The ingredient columns the public site reads, directly or through a dish's calculated nutrition. */
const SITE_FIELDS = [
  "name_ru",
  "name_uz",
  "name_en",
  "category_id",
  "icon",
  "show_on_site",
  "piece_weight_g",
  ...NUTRITION_FIELDS,
] as const;

/** Whether a save changes one of SITE_FIELDS. Numbers compare as numbers (PostgREST may send "12.5" for numeric). */
function siteFieldsChanged(before: Record<string, unknown>, row: ReturnType<typeof ingredientRow>): boolean {
  const norm = (value: unknown) =>
    value === null || value === undefined ? null : typeof value === "number" || typeof value === "boolean" ? value : String(value);
  return SITE_FIELDS.some((field) => {
    const old = before[field];
    const next = row[field];
    if (typeof next === "number" && old !== null && old !== undefined) return Number(old) !== next;
    return norm(old) !== norm(next);
  });
}

/** Archives (archive=1) or restores an ingredient. The editor page refreshes and says which. */
export async function setIngredientArchived(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, staff } = await requireStockAccess();
  const t = getAdminDictionary(staff.locale).ingredients;
  const id = text(form, "id");
  const archive = text(form, "archive") === "1";
  if (!UUID_RE.test(id)) return { error: t.errors.notFound };

  const { data, error } = await supabase
    .from("ingredients")
    .update({ archived_at: archive ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id");
  if (error) {
    console.error("ingredients: archive failed", error.code);
    if (error.code === "23505") return { error: t.errors.duplicateRestore };
    return { error: t.errors.failed };
  }
  if (!data?.length) return { error: t.errors.notFound };
  // An archived ingredient leaves the program pages' ingredient cards (0036); a restored one comes back.
  updateTag(CATALOG_TAG);
  notifySiteChange({ kind: "dish" });
  refresh();
  scheduleTelegramDrain();
  return { ok: archive ? t.archived : t.restored };
}

/**
 * Adds an ingredient from the purchase form ("not in the catalogue"), and returns it so the form can pick it at once.
 * Called directly from the client (not through a form). Its nutrition is entered later, in the catalogue.
 */
export async function quickAddIngredient(
  input: QuickIngredientInput,
): Promise<{ ingredient?: Ingredient; fields?: IngredientErrors; error?: string }> {
  const { supabase, staff } = await requireStockAccess();
  const t = getAdminDictionary(staff.locale).ingredients;
  const clean: IngredientInput = {
    name_ru: String(input?.name_ru ?? "").trim(),
    name_uz: String(input?.name_uz ?? "").trim(),
    name_en: String(input?.name_en ?? "").trim(),
    category_id: String(input?.category_id ?? "").trim(),
    unit: String(input?.unit ?? "").trim(),
    usual_price: String(input?.usual_price ?? "").trim(),
    pieces_per_unit: "",
    kcal_100: "",
    protein_100: "",
    fat_100: "",
    carbs_100: "",
    piece_weight_g: "",
    loss_pct: "",
    icon: "",
    show_on_site: "1",
  };
  const fields = checkIngredient(clean, null);
  if (hasIngredientErrors(fields)) return { fields };

  const { data, error } = await supabase
    .from("ingredients")
    .insert(ingredientRow(clean))
    .select(
      "id, name_ru, name_uz, name_en, category_id, unit, usual_price, pieces_per_unit, icon, show_on_site, archived_at, updated_at",
    )
    .single();
  if (error || !data) {
    const field = error ? dbFieldError(error) : null;
    if (field) return { fields: field };
    console.error("ingredients: quick add failed", error?.code);
    return { error: t.errors.failed };
  }
  const raw = data as Record<string, unknown>;
  scheduleTelegramDrain();
  return {
    ingredient: {
      id: String(raw.id),
      name_ru: String(raw.name_ru ?? ""),
      name_uz: String(raw.name_uz ?? ""),
      name_en: String(raw.name_en ?? ""),
      category_id: String(raw.category_id),
      unit: isIngredientUnit(raw.unit) ? raw.unit : "pcs",
      usual_price: raw.usual_price === null ? null : Number(raw.usual_price),
      pieces_per_unit: raw.pieces_per_unit === null ? null : Number(raw.pieces_per_unit),
      kcal_100: null,
      protein_100: null,
      fat_100: null,
      carbs_100: null,
      piece_weight_g: null,
      loss_pct: 0,
      icon: isIngredientIconKey(raw.icon) ? raw.icon : null,
      show_on_site: raw.show_on_site !== false,
      archived_at: null,
      updated_at: String(raw.updated_at ?? ""),
    },
  };
}

/** Adds (no id) or renames a category, with its icon and whether it is food (0035). Owner only. */
export async function saveCategory(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, staff } = await requireOwner();
  const t = getAdminDictionary(staff.locale).ingredients.categories;
  const id = text(form, "id");
  if (id && !UUID_RE.test(id)) return { error: t.failed };
  const icon = text(form, "icon") || DEFAULT_CATEGORY_ICON;
  const row = {
    name_ru: text(form, "name_ru"),
    name_uz: text(form, "name_uz"),
    name_en: text(form, "name_en"),
    icon,
    // Not food (packaging, supplies): never printed as a dish's composition.
    is_food: form.get("is_food") === "on",
  };
  if (checkCategoryName(row.name_ru) || checkCategoryName(row.name_uz) || [...row.name_en].length > 60) {
    return { error: t.required };
  }
  if (!isIngredientIconKey(icon)) return { error: t.failed };

  const { data, error } = id
    ? await supabase.from("ingredient_categories").update(row).eq("id", id).select("id")
    : await supabase.from("ingredient_categories").insert(row).select("id");
  if (error) {
    console.error("ingredients: category save failed", error.code);
    if (error.code === "23505") return { error: t.duplicate };
    return { error: t.failed };
  }
  if (!data?.length) return { error: t.failed };
  updateTag(CATALOG_TAG);
  refresh();
  scheduleTelegramDrain();
  return { ok: t.saved };
}

export type PriceSheetResult = {
  /** How many prices changed (the same prices saved again change nothing). */
  changed?: number;
  error?: string;
  /** Ingredients whose price was refused: the sheet marks their rows. */
  invalid?: string[];
};

/**
 * Saves the price sheet's changes in one transaction (public.ingredient_prices_save, 0034): each a whole number of UZS
 * per purchase unit, or null to clear it. Called directly from the client. Checked here as the sheet checks them and
 * again by the database; on any error nothing is written and the sheet keeps what was typed.
 */
export async function savePrices(changes: PriceChange[]): Promise<PriceSheetResult> {
  const { supabase, staff } = await requireStockAccess();
  const t = getAdminDictionary(staff.locale).ingredients.prices;
  if (!Array.isArray(changes) || changes.length === 0 || changes.length > PRICE_SHEET_MAX) return { error: t.failed };

  const seen = new Set<string>();
  const invalid: string[] = [];
  const clean: PriceChange[] = [];
  for (const change of changes) {
    const id = typeof change?.id === "string" ? change.id : "";
    if (!UUID_RE.test(id) || seen.has(id)) return { error: t.failed };
    seen.add(id);
    const price = change.price;
    if (price !== null && (typeof price !== "number" || readPrice(String(price)) !== price)) {
      invalid.push(id);
      continue;
    }
    clean.push({ id, price });
  }
  if (invalid.length) return { error: t.invalid, invalid };

  const { data, error } = await supabase.rpc("ingredient_prices_save", { p_prices: clean });
  if (error) {
    console.error("ingredients: price sheet save failed", error.code);
    if (error.message === "bad_price" && typeof error.details === "string") return { error: t.invalid, invalid: [error.details] };
    if (error.code === "P0002") return { error: t.notFound };
    return { error: t.failed };
  }
  refresh();
  scheduleTelegramDrain();
  return { changed: typeof data === "number" ? data : clean.length };
}
