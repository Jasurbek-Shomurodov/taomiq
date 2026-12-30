import { htmlLang, type Locale } from "@/i18n/config";
import { exclusionTagsOf, type AllergenKey } from "@/lib/allergens";
import { localized } from "@/lib/data/localized";
import { SLOTS, type Dish, type MenuItem, type Program, type Slot } from "@/lib/data/types";

/*
 * The production sheet's rows and sums (docs/plans/kitchen-day-sheet.md, slice 1), from what ./kitchen.ts reads. Pure
 * and not server-only, so it is checked without a database (e2e/admin-kitchen-sheet.spec.ts).
 */

// ---------- rows ----------

/** Firm orders are cooked for; confirmed ones are awaiting payment and only counted. */
export type KitchenStatus = "confirmed" | "paid" | "active";

/** One row of public.kitchen_orders_v2(date). No name, phone, address, comment or note. */
export type KitchenOrder = {
  number: number;
  variant_id: string;
  status: KitchenStatus;
  day_index: number;
  days: number;
  exclusions: string;
  /** The allergens ticked on the order form, in the list's order; [] for none (and before migration 0031). */
  exclusion_tags: AllergenKey[];
};

export function isFirm(status: string): boolean {
  return status === "paid" || status === "active";
}

/** The dish columns the sheet needs. */
export type SheetDish = Pick<
  Dish,
  "id" | "name_uz" | "name_ru" | "name_en" | "active" | "verified" | "base_dish_id" | "level_variant_id"
>;

export type SheetMenuItem = Pick<MenuItem, "variant_id" | "slot" | "dish_id" | "weight_g">;

/** A calorie level as the sheet names it: "BALANCE 1800". `order` is its place in the catalogue. */
export type SheetVariant = { id: string; programName: string; kcal: number; order: number };

/** Calorie levels in catalogue order (program sort, then variant sort), inactive ones included. */
export function sheetVariants(programs: readonly Program[]): SheetVariant[] {
  return programs.flatMap((p) => p.variants).map((v, order) => {
    const program = programs.find((p) => p.id === v.program_id);
    return { id: v.id, programName: program?.name ?? "", kcal: v.kcal, order };
  });
}

// ---------- aggregation ----------

/** One weight of one dish: `portions` portions of `weight_g` grams. */
export type SheetLine = { weight_g: number; portions: number; grams: number };

/**
 * Whose recipe a dish is: a level copy's calorie level (migration 0050: a hidden copy of a main dish with that level's
 * own recipe). `label` is "BALANCE 1200", or null when the level is not in the catalogue read.
 */
export type SheetDishLevel = { label: string | null };

/**
 * One recipe (one dish id) of a slot. Levels cooking the same recipe share the row; a level copy has a row of its own
 * even when its name and weight match another's, and `level` tells the two apart.
 */
export type SheetDishRow = {
  dishId: string;
  /** Set on a level copy; null on a main dish (and on a dish that is missing from the catalogue). */
  level: SheetDishLevel | null;
  /** In the staff member's language; null when the dish row is missing. */
  name: string | null;
  /** Lightest first. */
  lines: SheetLine[];
  portions: number;
  grams: number;
};

export type SheetSlot = { slot: Slot; dishes: SheetDishRow[]; portions: number; grams: number };

/** Rations of one level that leave out the same allergens: "of them 1 without milk". */
export type SheetTagGroup = { tags: AllergenKey[]; count: number };

export type SheetLevel = {
  variantId: string;
  /** "BALANCE 1800"; null when the level is not in the catalogue read. */
  label: string | null;
  /** Rations to cook (paid or active). */
  firm: number;
  /** The firm rations with allergens ticked at order, one group per set of allergens: largest first. */
  tagGroups: SheetTagGroup[];
  /** Confirmed, awaiting payment: not cooked. */
  awaiting: number;
  /** Whether the menu has any line for this level on the day. */
  hasMenu: boolean;
};

/**
 * One firm order with something to leave out: its allergens and the text, by exclusionTagsOf (src/lib/allergens.ts):
 * the text is the source of truth, so an edit by staff after the order wins over the tags stored at order. When the
 * text starts with the allergens in words ("Без: молоко. …", as the order form writes it), `text` is only what follows,
 * so the sheet does not say it twice; otherwise the whole text, as the customer or staff wrote it.
 */
export type SheetExclusion = { number: number; label: string | null; tags: AllergenKey[]; text: string };

/** The groups of a level's tagged rations: one per distinct set, the largest first, then in the list's order. */
function tagGroupsOf(sets: readonly AllergenKey[][]): SheetTagGroup[] {
  const byKey = new Map<string, SheetTagGroup>();
  for (const tags of sets) {
    if (tags.length === 0) continue;
    const key = tags.join(",");
    const group = byKey.get(key) ?? { tags, count: 0 };
    group.count += 1;
    byKey.set(key, group);
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count || a.tags.join(",").localeCompare(b.tags.join(",")));
}

/**
 * Something the cook must know before trusting the sheet. Shown, never hidden:
 * - `no-menu`: a level has rations to cook but no menu on this cycle day;
 * - `dish`: a dish being cooked is missing from the catalogue, hidden (inactive) or has no verified card.
 */
export type SheetProblem =
  | { kind: "no-menu"; variantId: string; label: string | null; rations: number }
  | { kind: "dish"; dishId: string; name: string | null; level: SheetDishLevel | null; missing: boolean; hidden: boolean; unverified: boolean };

export type ProductionSheet = {
  /** Total rations to cook (firm orders). */
  firm: number;
  /** Confirmed orders awaiting payment, not in the totals. */
  awaiting: number;
  levels: SheetLevel[];
  /** Slots with something to cook, in SLOTS order. */
  slots: SheetSlot[];
  /** Firm orders with exclusions, by number. */
  exclusions: SheetExclusion[];
  problems: SheetProblem[];
};

const levelLabel = (variant: SheetVariant | undefined) =>
  variant ? `${variant.programName} ${variant.kcal}`.trim() : null;

/**
 * The production sheet: firm orders grouped by calorie level, each menu line of that level multiplied by its
 * count, merged by slot → dish id → weight. Awaiting-payment orders are counted per level but never cooked.
 * Pure: `orders` are the rows that deliver on the day, `menuItems` that day's menu for every level.
 */
export function buildProductionSheet(
  orders: readonly KitchenOrder[],
  menuItems: readonly SheetMenuItem[],
  dishes: readonly SheetDish[],
  variants: readonly SheetVariant[],
  locale: Locale,
): ProductionSheet {
  const variantById = new Map(variants.map((v) => [v.id, v]));
  const dishById = new Map(dishes.map((d) => [d.id, d]));
  const collator = new Intl.Collator(htmlLang[locale]);

  const firmBy = new Map<string, number>();
  const tagsBy = new Map<string, AllergenKey[][]>();
  const awaitingBy = new Map<string, number>();
  let firm = 0;
  let awaiting = 0;
  const exclusions: SheetExclusion[] = [];
  for (const order of orders) {
    if (isFirm(order.status)) {
      firm += 1;
      firmBy.set(order.variant_id, (firmBy.get(order.variant_id) ?? 0) + 1);
      const { tags, text } = exclusionTagsOf(order.exclusions ?? "", order.exclusion_tags ?? []);
      tagsBy.set(order.variant_id, [...(tagsBy.get(order.variant_id) ?? []), tags]);
      if (text || tags.length > 0) {
        exclusions.push({ number: order.number, label: levelLabel(variantById.get(order.variant_id)), tags, text });
      }
    } else if (order.status === "confirmed") {
      awaiting += 1;
      awaitingBy.set(order.variant_id, (awaitingBy.get(order.variant_id) ?? 0) + 1);
    }
  }
  exclusions.sort((a, b) => a.number - b.number);

  const menuVariants = new Set(menuItems.map((m) => m.variant_id));
  const placeOf = (id: string) => variantById.get(id)?.order ?? Number.MAX_SAFE_INTEGER;
  const levels: SheetLevel[] = [...new Set([...firmBy.keys(), ...awaitingBy.keys()])]
    .map((variantId) => ({
      variantId,
      label: levelLabel(variantById.get(variantId)),
      firm: firmBy.get(variantId) ?? 0,
      tagGroups: tagGroupsOf(tagsBy.get(variantId) ?? []),
      awaiting: awaitingBy.get(variantId) ?? 0,
      hasMenu: menuVariants.has(variantId),
    }))
    .sort((a, b) => placeOf(a.variantId) - placeOf(b.variantId) || a.variantId.localeCompare(b.variantId));

  // slot → dish → weight → portions
  const bySlot = new Map<Slot, Map<string, Map<number, number>>>();
  for (const item of menuItems) {
    const count = firmBy.get(item.variant_id) ?? 0;
    if (count === 0) continue;
    const byDish = bySlot.get(item.slot) ?? new Map<string, Map<number, number>>();
    const byWeight = byDish.get(item.dish_id) ?? new Map<number, number>();
    byWeight.set(item.weight_g, (byWeight.get(item.weight_g) ?? 0) + count);
    byDish.set(item.dish_id, byWeight);
    bySlot.set(item.slot, byDish);
  }

  const dishLevel = (dish: SheetDish | undefined): SheetDishLevel | null =>
    dish?.base_dish_id ? { label: levelLabel(variantById.get(dish.level_variant_id ?? "")) } : null;
  // Recipes of one main dish stand together: the main recipe first, then its level copies in catalogue order.
  const recipeOrder = (a: SheetDishRow, b: SheetDishRow) => {
    const [x, y] = [dishById.get(a.dishId), dishById.get(b.dishId)];
    return (
      (x?.base_dish_id ?? a.dishId).localeCompare(y?.base_dish_id ?? b.dishId) ||
      (a.level ? 1 : 0) - (b.level ? 1 : 0) ||
      placeOf(x?.level_variant_id ?? "") - placeOf(y?.level_variant_id ?? "") ||
      a.dishId.localeCompare(b.dishId)
    );
  };
  const dishName = (dish: SheetDish | undefined) => (dish ? localized(dish, "name", locale) : null);

  const slots: SheetSlot[] = SLOTS.flatMap((slot) => {
    const byDish = bySlot.get(slot);
    if (!byDish) return [];
    const rows: SheetDishRow[] = [...byDish].map(([dishId, byWeight]) => {
      const lines = [...byWeight]
        .map(([weight_g, portions]) => ({ weight_g, portions, grams: weight_g * portions }))
        .sort((a, b) => a.weight_g - b.weight_g);
      return {
        dishId,
        level: dishLevel(dishById.get(dishId)),
        name: dishName(dishById.get(dishId)),
        lines,
        portions: lines.reduce((sum, l) => sum + l.portions, 0),
        grams: lines.reduce((sum, l) => sum + l.grams, 0),
      };
    });
    rows.sort(
      (a, b) =>
        (a.name === null ? 1 : 0) - (b.name === null ? 1 : 0) ||
        collator.compare(a.name ?? "", b.name ?? "") ||
        recipeOrder(a, b),
    );
    return [
      {
        slot,
        dishes: rows,
        portions: rows.reduce((sum, r) => sum + r.portions, 0),
        grams: rows.reduce((sum, r) => sum + r.grams, 0),
      },
    ];
  });

  const problems: SheetProblem[] = [];
  for (const level of levels) {
    if (level.firm > 0 && !level.hasMenu) {
      problems.push({ kind: "no-menu", variantId: level.variantId, label: level.label, rations: level.firm });
    }
  }
  const seen = new Set<string>();
  for (const slot of slots) {
    for (const row of slot.dishes) {
      if (seen.has(row.dishId)) continue;
      seen.add(row.dishId);
      const dish = dishById.get(row.dishId);
      const missing = !dish;
      const hidden = !!dish && !dish.active;
      const unverified = !!dish && !dish.verified;
      if (missing || hidden || unverified) {
        problems.push({ kind: "dish", dishId: row.dishId, name: row.name, level: row.level, missing, hidden, unverified });
      }
    }
  }

  return { firm, awaiting, levels, slots, exclusions, problems };
}
