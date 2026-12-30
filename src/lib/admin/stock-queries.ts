import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_CATEGORY_ICON, iconKeyOr, isIngredientIconKey } from "@/lib/ingredient-icons";
import {
  PRICE_HISTORY_SHOWN,
  isIngredientUnit,
  type Ingredient,
  type IngredientCategory,
  type PriceHistoryItem,
} from "./ingredients";
import { readCapped } from "./stats";
import {
  PURCHASES_PAGE_SIZE,
  isPaymentMethod,
  parseDbQuantity,
  unitOf,
  type Buyer,
  type GridRow,
  type Names,
  type Purchase,
  type PurchaseAnalytics,
  type PurchasesPage,
} from "./purchases";

/*
 * Reads of the ingredients and purchases of migration 0022, through the signed-in session. Owners and managers only:
 * RLS returns nothing to anyone else and the functions raise not_allowed. Each throws on a failed read; the pages
 * turn that into a notice. Nothing here reads public.finance_entries except purchaseEntryLinks, which the owner's
 * Finance → Records calls.
 */

const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : num(value));
const str = (value: unknown): string => (typeof value === "string" ? value : "");
/** A quantity read from the database (a line, or a period's sum) in thousandths; 0 for one that does not parse. */
const milli = (value: unknown): number => parseDbQuantity(value) ?? 0;

function names(raw: Record<string, unknown>): Names {
  return { name_ru: str(raw.name_ru), name_uz: str(raw.name_uz), name_en: str(raw.name_en) };
}

// kcal_100 … piece_weight_g: migration 0033; icon and show_on_site: 0034; loss_pct: 0058 (each applied before the code
// that reads it is deployed). One literal: the client reads the column list from the string's type.
const INGREDIENT_COLUMNS =
  "id, name_ru, name_uz, name_en, category_id, unit, usual_price, pieces_per_unit, kcal_100, protein_100, fat_100, carbs_100, piece_weight_g, loss_pct, icon, show_on_site, archived_at, updated_at";

function toIngredient(raw: Record<string, unknown>): Ingredient {
  return {
    id: String(raw.id),
    ...names(raw),
    category_id: String(raw.category_id),
    unit: isIngredientUnit(raw.unit) ? raw.unit : "pcs",
    usual_price: numOrNull(raw.usual_price),
    pieces_per_unit: numOrNull(raw.pieces_per_unit),
    kcal_100: numOrNull(raw.kcal_100),
    protein_100: numOrNull(raw.protein_100),
    fat_100: numOrNull(raw.fat_100),
    carbs_100: numOrNull(raw.carbs_100),
    piece_weight_g: numOrNull(raw.piece_weight_g),
    loss_pct: num(raw.loss_pct ?? 0),
    icon: isIngredientIconKey(raw.icon) ? raw.icon : null,
    show_on_site: raw.show_on_site !== false,
    archived_at: typeof raw.archived_at === "string" ? raw.archived_at : null,
    updated_at: str(raw.updated_at),
  };
}

/** The most ingredients the catalogue reads (a kitchen buys a few hundred). */
const INGREDIENTS_CAP = 5000;

/**
 * Every ingredient, active and archived (the catalogue is small; the screens filter it). Read page by page through
 * range() (the API returns at most 1000 rows per request), with `id` breaking ties so pages neither repeat nor skip.
 */
export async function listIngredients(supabase: SupabaseClient): Promise<Ingredient[]> {
  const page = async (start: number, end: number): Promise<Ingredient[]> => {
    const { data, error } = await supabase
      .from("ingredients")
      .select(INGREDIENT_COLUMNS)
      .order("name_ru", { ascending: true })
      .order("id", { ascending: true })
      .range(start, end);
    if (error) {
      if (error.code === "PGRST103") return [];
      throw new Error(`ingredients: ${error.code} ${error.message}`);
    }
    return ((data ?? []) as Record<string, unknown>[]).map(toIngredient);
  };
  const { rows, partial } = await readCapped(page, INGREDIENTS_CAP);
  if (partial) console.error(`ingredients: more than ${INGREDIENTS_CAP}, the list is cut`);
  return rows;
}

export async function getIngredient(supabase: SupabaseClient, id: string): Promise<Ingredient | null> {
  const { data, error } = await supabase.from("ingredients").select(INGREDIENT_COLUMNS).eq("id", id).maybeSingle();
  if (error) {
    // A malformed id is "no such ingredient", not a failure.
    if (error.code === "22P02") return null;
    throw new Error(`ingredients: ${error.code} ${error.message}`);
  }
  return data ? toIngredient(data as Record<string, unknown>) : null;
}

/**
 * An ingredient's usual-price history (migration 0037), newest first: at most PRICE_HISTORY_SHOWN changes, and how many
 * there are in all. `total` minus the listed ones is how many earlier changes are not listed: the opening row (the
 * price the ingredient already had when the history began, the oldest row) is not a change, so when it is past the
 * listed ones it is left out of the total.
 */
export async function loadPriceHistory(
  supabase: SupabaseClient,
  ingredientId: string,
): Promise<{ items: PriceHistoryItem[]; total: number }> {
  const { data, error, count } = await supabase
    .from("ingredient_price_changes")
    .select(
      "id, old_price, new_price, opening, changed_at, changed_by_name, unit, pieces_per_unit, unit_changed, old_unit, old_pieces_per_unit",
      { count: "exact" },
    )
    .eq("ingredient_id", ingredientId)
    .order("changed_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PRICE_HISTORY_SHOWN);
  if (error) throw new Error(`ingredient_price_changes: ${error.code} ${error.message}`);
  const items = ((data ?? []) as Record<string, unknown>[]).map((raw) => ({
    id: String(raw.id),
    oldPrice: numOrNull(raw.old_price),
    newPrice: numOrNull(raw.new_price),
    opening: raw.opening === true,
    changedAt: str(raw.changed_at),
    changedByName: str(raw.changed_by_name),
    // The unit of each price: migration 0039.
    unit: isIngredientUnit(raw.unit) ? raw.unit : null,
    piecesPerUnit: numOrNull(raw.pieces_per_unit),
    unitChanged: raw.unit_changed === true,
    oldUnit: isIngredientUnit(raw.old_unit) ? raw.old_unit : null,
    oldPiecesPerUnit: numOrNull(raw.old_pieces_per_unit),
  }));
  let total = count ?? items.length;
  // Only a long history gets here (more rows than are listed). A failed count leaves the total as it is.
  if (total > items.length && !items.some((item) => item.opening)) {
    const openings = await supabase
      .from("ingredient_price_changes")
      .select("id", { count: "exact", head: true })
      .eq("ingredient_id", ingredientId)
      .eq("opening", true);
    if (!openings.error && openings.count) total = Math.max(items.length, total - openings.count);
  }
  return { items, total };
}

/**
 * When each ingredient's usual price last really changed (opening rows are not changes): ingredient id → timestamp.
 * One row per ingredient that ever changed, read page by page like the catalogue (the API returns at most 1000 rows per
 * request), ordered by the ingredient id so pages neither repeat nor skip.
 */
export async function loadPriceLastChanged(supabase: SupabaseClient): Promise<Map<string, string>> {
  const page = async (start: number, end: number): Promise<Record<string, unknown>[]> => {
    const { data, error } = await supabase
      .rpc("ingredient_price_last_changed")
      .order("ingredient_id", { ascending: true })
      .range(start, end);
    if (error) {
      if (error.code === "PGRST103") return [];
      throw new Error(`ingredient_price_last_changed: ${error.code} ${error.message}`);
    }
    return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  };
  const { rows, partial } = await readCapped(page, INGREDIENTS_CAP);
  if (partial) console.error(`ingredient_price_last_changed: more than ${INGREDIENTS_CAP}, the dates are cut`);
  return new Map(
    rows.flatMap((raw) =>
      typeof raw.ingredient_id === "string" && typeof raw.changed_at === "string"
        ? [[raw.ingredient_id, raw.changed_at] as const]
        : [],
    ),
  );
}

export async function listCategories(supabase: SupabaseClient): Promise<IngredientCategory[]> {
  const { data, error } = await supabase
    .from("ingredient_categories")
    .select("id, name_ru, name_uz, name_en, sort, icon, is_food")
    .order("sort", { ascending: true })
    .order("name_ru", { ascending: true });
  if (error) throw new Error(`ingredient_categories: ${error.code} ${error.message}`);
  return ((data ?? []) as Record<string, unknown>[]).map((raw) => ({
    id: String(raw.id),
    ...names(raw),
    sort: num(raw.sort),
    icon: iconKeyOr(raw.icon, DEFAULT_CATEGORY_ICON),
    is_food: raw.is_food !== false,
  }));
}

/** Who can be named as the buyer: active payroll employees, names only (public.purchase_buyers). */
export async function loadBuyers(supabase: SupabaseClient): Promise<Buyer[]> {
  const { data, error } = await supabase.rpc("purchase_buyers");
  if (error) throw new Error(`purchase_buyers: ${error.code} ${error.message}`);
  return ((Array.isArray(data) ? data : []) as Record<string, unknown>[]).map((raw) => ({
    id: String(raw.id),
    name: str(raw.name),
  }));
}

/** One receipt with its lines in their order; null when there is none with that id. */
export async function getPurchase(supabase: SupabaseClient, id: string): Promise<Purchase | null> {
  const { data, error } = await supabase
    .from("purchases")
    .select(
      "id, day, buyer_id, buyer_name, payment_method, note, total, created_at, updated_at, " +
        "purchase_lines (ingredient_id, ingredient_name, unit, quantity, amount, usual_price, sort)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) {
    if (error.code === "22P02") return null;
    throw new Error(`purchases: ${error.code} ${error.message}`);
  }
  if (!data) return null;
  const raw = data as unknown as Record<string, unknown>;
  const lines = (Array.isArray(raw.purchase_lines) ? raw.purchase_lines : []) as Record<string, unknown>[];
  return {
    id: String(raw.id),
    day: str(raw.day),
    buyer_id: typeof raw.buyer_id === "string" ? raw.buyer_id : null,
    buyer_name: str(raw.buyer_name),
    payment_method: isPaymentMethod(raw.payment_method) ? raw.payment_method : "cash",
    note: str(raw.note),
    total: num(raw.total),
    created_at: str(raw.created_at),
    updated_at: str(raw.updated_at),
    lines: lines
      .slice()
      .sort((a, b) => num(a.sort) - num(b.sort))
      .map((line) => ({
        ingredient_id: String(line.ingredient_id),
        ingredient_name: str(line.ingredient_name),
        unit: unitOf(line.unit),
        milli: milli(line.quantity),
        amount: num(line.amount),
        usual_price: numOrNull(line.usual_price),
      })),
  };
}

/** One History page (public.purchases_page): the filters, a 1-based page clamped to the last one. */
export async function loadPurchasesPage(
  supabase: SupabaseClient,
  filters: { from: string; to: string; search: string; category: string | null; method: string | null; page: number },
): Promise<PurchasesPage> {
  const { data, error } = await supabase.rpc("purchases_page", {
    p_from: filters.from,
    p_to: filters.to,
    p_search: filters.search || null,
    p_category: filters.category,
    p_method: filters.method,
    p_page: filters.page,
    p_page_size: PURCHASES_PAGE_SIZE,
  });
  if (error) throw new Error(`purchases_page: ${error.code} ${error.message}`);
  const raw = (data ?? {}) as Record<string, unknown>;
  const rows = (Array.isArray(raw.rows) ? raw.rows : []) as Record<string, unknown>[];
  const pages = Math.max(1, num(raw.pages));
  return {
    count: num(raw.count),
    amount: num(raw.amount),
    pages,
    page: Math.min(Math.max(1, num(raw.page)), pages),
    rows: rows.map((row) => ({
      id: String(row.id),
      day: str(row.day),
      created_at: str(row.created_at),
      updated_at: str(row.updated_at),
      buyer_name: str(row.buyer_name),
      payment_method: isPaymentMethod(row.payment_method) ? row.payment_method : null,
      total: num(row.total),
      note: str(row.note),
      lines: num(row.lines),
      items: ((Array.isArray(row.items) ? row.items : []) as Record<string, unknown>[]).map(names),
    })),
  };
}

export async function loadPurchaseAnalytics(
  supabase: SupabaseClient,
  period: { from: string; to: string },
): Promise<PurchaseAnalytics> {
  const { data, error } = await supabase.rpc("purchases_analytics", { p_from: period.from, p_to: period.to });
  if (error) throw new Error(`purchases_analytics: ${error.code} ${error.message}`);
  const raw = (data ?? {}) as Record<string, unknown>;
  const list = (key: string) => (Array.isArray(raw[key]) ? (raw[key] as Record<string, unknown>[]) : []);
  return {
    total: num(raw.total),
    receipts: num(raw.receipts),
    days: num(raw.days),
    daysWithPurchases: num(raw.days_with_purchases),
    ingredients: num(raw.ingredients),
    byDay: list("by_day").map((row) => ({ day: str(row.day), amount: num(row.amount) })),
    byCategory: list("by_category").map((row) => ({ id: String(row.id), ...names(row), amount: num(row.amount) })),
    byMethod: list("by_method").map((row) => ({
      method: isPaymentMethod(row.method) ? row.method : null,
      amount: num(row.amount),
      receipts: num(row.receipts),
    })),
    byBuyer: list("by_buyer").map((row) => ({ name: str(row.name), amount: num(row.amount), receipts: num(row.receipts) })),
    top: list("top").map((row) => ({
      ingredientId: String(row.ingredient_id),
      ...names(row),
      unit: unitOf(row.unit),
      milli: milli(row.quantity),
      amount: num(row.amount),
      lines: num(row.lines),
      avgCost: numOrNull(row.avg_cost),
      latestCost: numOrNull(row.latest_cost),
      latestDay: typeof row.latest_day === "string" ? row.latest_day : null,
      usualPrice: numOrNull(row.usual_price),
    })),
  };
}

export async function loadPurchaseGrid(supabase: SupabaseClient, period: { from: string; to: string }): Promise<GridRow[]> {
  const { data, error } = await supabase.rpc("purchase_grid", { p_from: period.from, p_to: period.to });
  if (error) throw new Error(`purchase_grid: ${error.code} ${error.message}`);
  return ((Array.isArray(data) ? data : []) as Record<string, unknown>[]).map((row) => ({
    ingredientId: String(row.ingredient_id),
    ...names(row),
    categoryId: String(row.category_id),
    unit: unitOf(row.unit),
    usualPrice: numOrNull(row.usual_price),
    milli: milli(row.quantity),
    amount: num(row.amount),
    cells: ((Array.isArray(row.cells) ? row.cells : []) as Record<string, unknown>[]).map((cell) => ({
      day: str(cell.day),
      milli: milli(cell.quantity),
      amount: num(cell.amount),
      receipts: num(cell.receipts),
      buyers: (Array.isArray(cell.buyers) ? cell.buyers : []).filter((b): b is string => typeof b === "string"),
    })),
  }));
}

/** Ledger ids per lookup: a uuid filter of this many stays well inside a request URL's length. */
const LINK_CHUNK = 150;

/**
 * Finance → Records: which of the ledger rows on the page mirror a purchase (entry id → purchase id). Looks up only
 * the given entry ids, in chunks, so neither the URL nor the API's 1000-row cap is ever reached.
 */
export async function purchaseEntryLinks(
  supabase: SupabaseClient,
  entryIds: readonly string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(entryIds)];
  const links = new Map<string, string>();
  for (let i = 0; i < ids.length; i += LINK_CHUNK) {
    const chunk = ids.slice(i, i + LINK_CHUNK);
    const { data, error } = await supabase.from("purchases").select("id, finance_entry_id").in("finance_entry_id", chunk);
    if (error) throw new Error(`purchases: ${error.code} ${error.message}`);
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      links.set(String(row.finance_entry_id), String(row.id));
    }
  }
  return links;
}

/** The last day of the latest closed month, or null when none is closed (public.purchase_locked_through). */
export async function loadPurchaseLockedThrough(supabase: SupabaseClient): Promise<string | null> {
  const { data, error } = await supabase.rpc("purchase_locked_through");
  if (error) throw new Error(`purchase_locked_through: ${error.code} ${error.message}`);
  return typeof data === "string" && data ? data : null;
}
