/**
 * The owner group's daily menu card, as data and text (docs/plans/telegram-menu-and-changes.md, slice 2): the day's
 * dishes with their grams per calorie level, each level's nutrition totals and its money (cost price, selling price,
 * margin), the photo's caption and the same card as plain text. Pure and light (no fonts, no sharp), so the drain imports it directly; the picture is ./menuImage.ts. Imports
 * stay relative so scripts/preview-menu-image.mjs can run it under plain Node.
 */
import { portionNutrition, SLOTS, type Dish, type Nutrition, type Slot } from "../data/types";
import { formatSum } from "../../i18n/config";
import { formatDate, formatDay } from "../dates";

// ---------- the day, as read (./menuDay.ts) ----------

/**
 * A level's cost for the day, by the rule of ration_costs (0023; public.telegram_menu_costs, 0042): cost (whole UZS)
 * only when the day is full and every dish has a known cost; missing counts the menu items whose dish has none.
 */
export type MenuLevelCost = {
  cost: number | null;
  margin: number | null;
  marginPct: number | null;
  missing: number;
  /** Every meal the level needs that day has a dish (its count's meals less its skips; the menu board's "complete"). */
  full: boolean;
};

export type MenuDayLevel = {
  program: string;
  /** The program's tag colour from the catalogue, e.g. "#C7A86B"; drawn as a thin bar over its columns. */
  tagColor?: string | null;
  kcal: number;
  /** The level's selling price per day (UZS, the longest plan's), or null when not known. */
  price?: number | null;
  /** The day's cost, or null when it could not be read (the card shows "—"). */
  cost?: MenuLevelCost | null;
  items: { slot: Slot; dishId: string; weightG: number }[];
};

export type MenuDayDish = Pick<Dish, "id" | "kcal_100" | "protein_100" | "fat_100" | "carbs_100"> & {
  name: string;
  /**
   * The cost of one batch of the dish's tech card (UZS, unrounded) and the batch's cooked weight, when the card's cost is
   * known (state 'ok' of private.tech_card_rows: see techCardBatchCost); null or missing when it is not.
   */
  batchCost?: number | null;
  batchOutputG?: number | null;
};

/** Tomorrow's menu: the day, its cycle day, the active levels of the active programs in catalogue order, the dishes. */
export type MenuDayInput = { day: string; cycleDay: number; levels: MenuDayLevel[]; dishes: MenuDayDish[] };

// ---------- the cost rule (migration 0023, mirrored) ----------

/**
 * One tech card line as read: its (net) quantity and unit, and its ingredient's purchase unit, pieces per pack, price and
 * trimming loss in percent.
 */
export type CostLine = {
  quantity: number;
  unit: string;
  ingredient: { unit: string; piecesPerUnit: number | null; usualPrice: number | null; lossPct: number } | null;
};

/** private.to_purchase_qty (0023): a recipe quantity in the ingredient's purchase unit, or null when it cannot be. */
export function toPurchaseQty(quantity: number, lineUnit: string, ingredientUnit: string, pieces: number | null): number | null {
  if (!Number.isFinite(quantity)) return null;
  if (ingredientUnit === "kg" && lineUnit === "g") return quantity / 1000;
  if (ingredientUnit === "l" && lineUnit === "ml") return quantity / 1000;
  if (ingredientUnit === "pcs" && lineUnit === "pcs") return quantity;
  if (ingredientUnit === "pack" && lineUnit === "pcs" && pieces !== null && pieces > 0) return quantity / pieces;
  return null;
}

/** private.gross_qty (0058): what is bought for a net quantity; a loss of 0 changes nothing. */
export function grossQty(net: number, lossPct: number): number {
  return lossPct === 0 ? net : (net * 100) / (100 - lossPct);
}

/**
 * A batch's cost by private.tech_card_rows (0023, 0058): the sum of the lines' private.line_cost over their gross
 * quantities, known only in the card's state 'ok' (at least one line, every line converted, every ingredient with a
 * usual price); null otherwise. Unrounded, as the database keeps it until private.uzs. The admin's tech card page shows
 * the same number (it reads that function).
 */
export function techCardBatchCost(lines: readonly CostLine[]): number | null {
  if (lines.length === 0) return null;
  let sum = 0;
  for (const line of lines) {
    const ingredient = line.ingredient;
    if (!ingredient) return null;
    const qty = toPurchaseQty(grossQty(line.quantity, ingredient.lossPct), line.unit, ingredient.unit, ingredient.piecesPerUnit);
    if (qty === null || ingredient.usualPrice === null || !Number.isFinite(ingredient.usualPrice)) return null;
    sum += qty * ingredient.usualPrice;
  }
  return sum;
}

/**
 * The cost of `grams` of a dish, in whole UZS: private.uzs(private.cost_of_grams(batch cost, batch grams, grams)), the
 * rule public.telegram_menu_costs sums per level (0042). Null when the batch cost or its weight is unknown.
 */
export function portionCost(batchCost: number | null | undefined, batchG: number | null | undefined, grams: number): number | null {
  if (batchCost === null || batchCost === undefined || !Number.isFinite(batchCost)) return null;
  if (batchG === null || batchG === undefined || !(batchG > 0) || !Number.isFinite(grams)) return null;
  const value = (batchCost * grams) / batchG;
  return Math.abs(value) < 1e15 ? Math.round(value) : null;
}

// ---------- the card ----------

export type MenuCardRow = {
  name: string;
  /** The slots the dish is served in, in the day's order (a salad can be one level's snack and another's snack 2). */
  slots: Slot[];
  /** Grams per level, in the order of MenuCard.levels; null when that level does not take the dish. */
  grams: (number | null)[];
  /**
   * The cost of that portion per level (whole UZS, portionCost), in the same order; null when the level does not take
   * the dish or the dish's cost is unknown.
   */
  costs: (number | null)[];
  /** The slots the dish is served in at each level, in the order of MenuCard.levels (empty where the level skips it). */
  levelSlots: Slot[][];
};

/** Whose menu it is, seen from the day it is sent: the usual tomorrow, today (a late send), or a plain date. */
export type MenuCardWhen = "tomorrow" | "today" | "date";

export type MenuCard = {
  day: string;
  cycleDay: number;
  when: MenuCardWhen;
  levels: {
    program: string;
    tagColor: string | null;
    kcal: number;
    total: Nutrition | null;
    price: number | null;
    cost: MenuLevelCost | null;
  }[];
  rows: MenuCardRow[];
};

export const SLOT_LABELS: Record<Slot, string> = {
  breakfast: "Завтрак",
  breakfast2: "Завтрак 2",
  snack1: "Перекус",
  lunch: "Обед",
  snack2: "Перекус 2",
  lunch2: "Обед 2",
  dinner: "Ужин",
  snack3: "Перекус 3",
};

/** A dish with no numbers yet (every per-100 g value 0 or missing): its level's day total is unknown. */
function hasNumbers(dish: MenuDayDish | undefined): dish is MenuDayDish {
  if (!dish) return false;
  return [dish.kcal_100, dish.protein_100, dish.fat_100, dish.carbs_100].some((value) => Number(value) > 0);
}

/**
 * The card's rows and totals. Rows: the day's distinct dishes in the order of the first slot they are served in (ties:
 * the first level that serves them, in catalogue order). Totals: the site's rounding (portionNutrition per portion,
 * summed); a level with a dish without numbers gets no total.
 */
export function buildMenuCard(input: MenuDayInput, today: string | null = null): MenuCard {
  const dishes = new Map(input.dishes.map((dish) => [dish.id, dish]));
  const levels = input.levels.filter((level) => level.items.length > 0);

  type Acc = {
    name: string;
    firstSlot: number;
    firstLevel: number;
    slots: Set<Slot>;
    levelSlots: Set<Slot>[];
    grams: (number | null)[];
    /** The portion's cost per level, from that level's own dish; undefined until the level takes the dish. */
    costs: (number | null | undefined)[];
  };
  // One row per dish name: each calorie level has its own copy of a recipe (the kitchen PDF import), so the same dish
  // comes with a different id at every level (Jasurbek, 18 Dec 2026: the dish repeated once per level).
  const rows = new Map<string, Acc>();
  levels.forEach((level, levelIndex) => {
    for (const item of level.items) {
      const slotIndex = SLOTS.indexOf(item.slot);
      const dish = dishes.get(item.dishId);
      const name = dish?.name.trim() || "—";
      const key = dish ? name.toLocaleLowerCase("ru").replace(/\s+/g, " ") : `id:${item.dishId}`;
      let row = rows.get(key);
      if (!row) {
        row = {
          name,
          firstSlot: slotIndex,
          firstLevel: levelIndex,
          slots: new Set(),
          levelSlots: levels.map(() => new Set<Slot>()),
          grams: levels.map(() => null),
          costs: levels.map(() => undefined),
        };
        rows.set(key, row);
      }
      if (slotIndex < row.firstSlot || (slotIndex === row.firstSlot && levelIndex < row.firstLevel)) {
        row.firstSlot = slotIndex;
        row.firstLevel = levelIndex;
      }
      row.slots.add(item.slot);
      row.levelSlots[levelIndex].add(item.slot);
      // The same dish twice in one level's day (two slots): its grams together.
      const grams = Math.round(item.weightG);
      row.grams[levelIndex] = (row.grams[levelIndex] ?? 0) + grams;
      const cost = portionCost(dish?.batchCost, dish?.batchOutputG, grams);
      const before = row.costs[levelIndex];
      row.costs[levelIndex] = before === undefined ? cost : before === null || cost === null ? null : before + cost;
    }
  });

  const ordered = [...rows.values()].sort((a, b) => a.firstSlot - b.firstSlot || a.firstLevel - b.firstLevel);

  return {
    day: input.day,
    cycleDay: input.cycleDay,
    when: menuWhen(input.day, today),
    levels: levels.map((level) => {
      let total: Nutrition | null = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
      for (const item of level.items) {
        const dish = dishes.get(item.dishId);
        if (!hasNumbers(dish) || total === null) {
          total = null;
          continue;
        }
        const n = portionNutrition(dish, item.weightG);
        total = { kcal: total.kcal + n.kcal, protein: total.protein + n.protein, fat: total.fat + n.fat, carbs: total.carbs + n.carbs };
      }
      return {
        program: level.program,
        tagColor: level.tagColor ?? null,
        kcal: level.kcal,
        total,
        price: level.price ?? null,
        cost: level.cost ?? null,
      };
    }),
    rows: ordered.map((row) => ({
      name: row.name,
      slots: SLOTS.filter((slot) => row.slots.has(slot)),
      grams: row.grams,
      costs: row.costs.map((value) => value ?? null),
      levelSlots: row.levelSlots.map((set) => SLOTS.filter((slot) => set.has(slot))),
    })),
  };
}

/** The card cut into one card per program (consecutive levels of the same program), each with only its own dishes. */
export function menuCardsByProgram(card: MenuCard): MenuCard[] {
  const groups: number[][] = [];
  card.levels.forEach((level, index) => {
    const last = groups[groups.length - 1];
    if (last && card.levels[last[0]].program === level.program) last.push(index);
    else groups.push([index]);
  });
  return groups.map((indexes) => ({
    ...card,
    levels: indexes.map((i) => card.levels[i]),
    rows: card.rows
      .filter((row) => indexes.some((i) => row.grams[i] !== null))
      .map((row) => {
        const levelSlots = indexes.map((i) => row.levelSlots[i]);
        return {
          name: row.name,
          slots: SLOTS.filter((slot) => levelSlots.some((slots) => slots.includes(slot))),
          grams: indexes.map((i) => row.grams[i]),
          costs: indexes.map((i) => row.costs[i]),
          levelSlots,
        };
      })
      .sort((a, b) => SLOTS.indexOf(a.slots[0]) - SLOTS.indexOf(b.slots[0])),
  }));
}

// ---------- dates ----------

function tashkentDate(day: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T12:00:00+05:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "пн, 14 дек." (lib/dates.ts). */
export function menuWeekday(day: string): string {
  return tashkentDate(day) ? formatDay(day, "ru", { year: false }) : day;
}

/** "14 дек." (lib/dates.ts). */
export function menuDate(day: string): string {
  return tashkentDate(day) ? formatDate(day, "ru", { year: false }) : day;
}

/** The day after `day` (both "YYYY-MM-DD"). */
function nextDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** Tomorrow when `day` is the day after `today` (Tashkent), today when it is today, else a plain date. */
export function menuWhen(day: string, today: string | null): MenuCardWhen {
  if (!today || !tashkentDate(today) || !tashkentDate(day)) return "tomorrow";
  if (day === today) return "today";
  return day === nextDay(today) ? "tomorrow" : "date";
}

// ---------- texts ----------

/** "Меню на завтра", "Меню на сегодня", or "Меню на 16 дек.". */
export function menuCardTitle(card: Pick<MenuCard, "day" | "when">): string {
  if (card.when === "today") return "Меню на сегодня";
  if (card.when === "date") return `Меню на ${menuDate(card.day)}`;
  return "Меню на завтра";
}

/** The photo's caption: "Меню на завтра · 14 дек. · день 14" (the plain date once: "Меню на 16 дек. · день 16"). */
export function menuCardCaption(card: Pick<MenuCard, "day" | "cycleDay" | "when">): string {
  const title = menuCardTitle(card);
  return card.when === "date"
    ? `${title} · день ${card.cycleDay}`
    : `${title} · ${menuDate(card.day)} · день ${card.cycleDay}`;
}

const grams = (value: number | null) => (value === null ? "—" : String(value));
export const bju = (n: Nutrition) => `${n.protein}/${n.fat}/${n.carbs}`;

/** "48 200" or "—". */
export const sumOrDash = (value: number | null | undefined) =>
  value === null || value === undefined || !Number.isFinite(value) ? "—" : formatSum(value);

/** "81,3 %" or null. */
export const percentText = (value: number | null | undefined) =>
  value === null || value === undefined || !Number.isFinite(value) ? null : `${String(value).replace(".", ",")} %`;

/**
 * Why a cost price is "—", for the line under it: "нет цены: 3" while dishes lack a known cost, "день не полный" when
 * the day has fewer dishes than meals; null when the cost is known (or could not be read at all).
 */
export const missingText = (cost: MenuLevelCost | null) => {
  if (!cost || cost.cost !== null) return null;
  if (cost.missing > 0) return `нет цены: ${cost.missing}`;
  return cost.full ? null : "день не полный";
};

/**
 * The menu as text, when the pictures cannot be drawn or are refused: one short text, readable on a phone (Jasurbek, 17 Dec 2026: the tall picture with 13
 * levels was unreadable). One block per program: its levels' kcal, then each meal with its dish and the grams per level
 * in that order. Nothing else (no P/F/C, no costs or margin: Jasurbek, 18 Dec 2026).
 *
 *   Меню на завтра · пт, 18 дек. · день 5
 *
 *   BALANCE · 1200 / 1500 / 1800 ккал
 *   Завтрак — Ролл с творогом: 180 / 215 / 245 г
 *   Обед — Пита с курицей: 260 / 290 / 325 г
 */
export function menuCardText(card: MenuCard): string {
  const blocks = menuCardsByProgram(card).map((part) =>
    [
      `${part.levels[0]?.program ?? "—"} · ${part.levels.map((level) => level.kcal).join(" / ")} ккал`,
      ...part.rows.map(
        (row) =>
          `${row.slots.map((slot) => SLOT_LABELS[slot]).join(", ")} — ${row.name}: ${row.grams.map(grams).join(" / ")} г`,
      ),
    ].join("\n"),
  );
  return [`${menuCardTitle(card)} · ${menuWeekday(card.day)} · день ${card.cycleDay}`, ...blocks].join("\n\n");
}
