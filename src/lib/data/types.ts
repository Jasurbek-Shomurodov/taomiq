/**
 * The meals of a day, in time order (public.meal_slot, migrations 0001 and 0047). A level gets three to eight of them
 * by its meal count (servedSlots in src/lib/admin/menu-board.ts); breakfast2, lunch2 and snack3 only from six meals up.
 */
export const SLOTS = ["breakfast", "breakfast2", "snack1", "lunch", "snack2", "lunch2", "dinner", "snack3"] as const;
export type Slot = (typeof SLOTS)[number];

/**
 * The menu cycle's length (settings.cycle_days, migration 0049): the owner sets 1 to MAX_CYCLE_DAYS days on
 * Kitchen → Menu; a missing or broken value is 30 days, as private.cycle_days() reads it. Days past the length keep
 * their menu rows, out of the cycle, until it is lengthened again.
 */
export const DEFAULT_CYCLE_DAYS = 30;
export const MIN_CYCLE_DAYS = 1;
/**
 * The longest cycle: the one cap the owner's control, the save's check, the menu editor's day check and the e2e mock
 * use. 60, the database's cap since 0052_menu_cycle_sixty.sql (the cycle_day checks and set_menu_cycle).
 */
export const MAX_CYCLE_DAYS = 60;

/** A stored cycle_days value: a whole number 1..MAX_CYCLE_DAYS, else DEFAULT_CYCLE_DAYS (private.cycle_days()). */
export function readCycleDays(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= MIN_CYCLE_DAYS && value <= MAX_CYCLE_DAYS
    ? value
    : DEFAULT_CYCLE_DAYS;
}

/** The menu cycle: its first day (settings.cycle_anchor, "YYYY-MM-DD") and its length (settings.cycle_days). */
export type MenuCycle = { anchor: string; days: number };

/** Whether `day` is a day of a cycle of `length` days (1..length). */
export const isCycleDay = (day: number, length: number) => Number.isInteger(day) && day >= 1 && day <= length;

/** The day before and after `day` in a cycle of `length` days: day 1 follows the last day. */
export const prevCycleDay = (day: number, length: number) => (day <= 1 ? length : day - 1);
export const nextCycleDay = (day: number, length: number) => (day >= length ? 1 : day + 1);

export type Variant = {
  id: string;
  program_id: string;
  kcal: number;
  meals_per_day: number;
  price_per_day: number;
  sort: number;
  active: boolean;
};

export type Program = {
  id: string;
  slug: string;
  name: string;
  tag_color: string;
  tagline_uz: string;
  tagline_ru: string;
  /** English; empty means "show the Russian text" (src/lib/data/localized.ts). */
  tagline_en: string;
  description_uz: string;
  description_ru: string;
  description_en: string;
  /** Cover photo in the program-photos bucket; null means no photo (the site shows the text-only card). */
  photo_url: string | null;
  sort: number;
  active: boolean;
  variants: Variant[];
};

/**
 * A length discount range (public.durations, migrations 0053, 0054): orders of `days` to `max_days` days (inclusive;
 * null = no upper end) are priced with `markup_pct` (negative: a length discount, −5 = 5 % off). Ranges never overlap;
 * a length in no range is full price. `is_trial` marks the trial's range (a label: promotions list exact lengths).
 */
export type Duration = {
  days: number;
  max_days: number | null;
  markup_pct: number;
  is_trial: boolean;
};

/**
 * The durations rows as read from the database, as Duration: markup_pct a number (numeric comes as one, but a string is
 * taken too), max_days null when missing.
 */
export function toDurations(rows: unknown): Duration[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row: { days: number; max_days?: number | null; markup_pct: number | string; is_trial: boolean }) => ({
    days: Number(row.days),
    max_days: row.max_days === null || row.max_days === undefined ? null : Number(row.max_days),
    markup_pct: Number(row.markup_pct),
    is_trial: row.is_trial === true,
  }));
}

/** Whether a range holds a length. */
export function rangeHolds(d: Pick<Duration, "days" | "max_days">, days: number): boolean {
  return d.days <= days && (d.max_days === null || days <= d.max_days);
}

/**
 * The range a length falls in; null when no range holds it (a gap, or a length shorter than every range). Should two
 * ranges hold it (the database forbids it), the one that starts later wins. Same rule as private.length_tier_markup()
 * in the database (migration 0054).
 */
export function lengthTier(durations: readonly Duration[], days: number): Duration | null {
  let tier: Duration | null = null;
  for (const d of durations) {
    if (rangeHolds(d, days) && (!tier || d.days > tier.days)) tier = d;
  }
  return tier;
}

/** The markup of a length (its range's; 0 without one). Negative: a length discount. */
export function lengthMarkup(durations: readonly Duration[], days: number): number {
  return Number(lengthTier(durations, days)?.markup_pct ?? 0);
}

/** The length discount of a length in percent (5 for a −5 % markup); 0 when its range has none (or a markup). */
export function lengthDiscountPct(durations: readonly Duration[], days: number): number {
  const markup = lengthMarkup(durations, days);
  return markup < 0 ? -markup : 0;
}

export type Dish = {
  id: string;
  name_uz: string;
  name_ru: string;
  /** English; empty means "show the Russian text" (src/lib/data/localized.ts). */
  name_en: string;
  photo_url: string | null;
  default_weight_g: number;
  kcal_100: number;
  protein_100: number;
  fat_100: number;
  carbs_100: number;
  ingredients_uz: string;
  ingredients_ru: string;
  ingredients_en: string;
  allergens: string[];
  verified: boolean;
  active: boolean;
  /** Set when the dish is archived (migration 0023): never active, never on the menu. Absent in the demo data. */
  archived_at?: string | null;
  /**
   * The four values per 100 g follow the dish's tech card (migration 0033; the database keeps them equal while the card
   * can be calculated) instead of being typed by hand. False (by hand) in the demo data.
   */
  nutrition_from_card?: boolean;
  /** The kitchen's dish code (З-31, Г-02; migration 0050). Absent in the demo data. */
  code?: string | null;
  /**
   * A per-level recipe copy (migration 0050): the main dish it belongs to and its calorie level, both set on a copy and
   * both null on a main dish. Lists and pickers leave copies out (lib/admin/level-copies.ts). Absent in the demo data.
   */
  base_dish_id?: string | null;
  level_variant_id?: string | null;
};

export type MenuItem = {
  id: string;
  variant_id: string;
  cycle_day: number;
  slot: Slot;
  dish_id: string;
  weight_g: number;
};

export type MenuEntry = MenuItem & { dish: Dish };

export type Nutrition = { kcal: number; protein: number; fat: number; carbs: number };

/** Nutrition of one portion, from per-100 g values and the portion weight. */
export function portionNutrition(
  dish: Pick<Dish, "kcal_100" | "protein_100" | "fat_100" | "carbs_100">,
  weightG: number,
): Nutrition {
  const k = weightG / 100;
  return {
    kcal: Math.round(Number(dish.kcal_100) * k),
    protein: Math.round(Number(dish.protein_100) * k),
    fat: Math.round(Number(dish.fat_100) * k),
    carbs: Math.round(Number(dish.carbs_100) * k),
  };
}

/**
 * The drinks every order carries: two 250 ml bottles a day, about 62 kcal (the kitchen PDF, page 12;
 * docs/plans/kitchen-pdf-menu.md: each level's dishes are its target less these). A day with a dish counts them in its
 * calories, on the site (dayNutrition) and on the admin menu board (levelTotals) alike, so both show the same day total.
 */
export const DRINKS_KCAL_PER_DAY = 62;

/** A day's totals with the drinks: their calories added when the day has a dish (`drinks`: what was added, else 0). */
export function withDrinks(n: Nutrition, hasDish: boolean): Nutrition & { drinks: number } {
  const drinks = hasDish ? DRINKS_KCAL_PER_DAY : 0;
  return { ...n, kcal: n.kcal + drinks, drinks };
}

/** A menu day's totals as the customer gets them: its dishes (each portion rounded) plus the day's drinks. */
export function dayNutrition(entries: { dish: Dish; weight_g: number }[]): Nutrition & { drinks: number } {
  return withDrinks(sumNutrition(entries), entries.length > 0);
}

export function sumNutrition(entries: { dish: Dish; weight_g: number }[]): Nutrition {
  return entries.reduce<Nutrition>(
    (total, entry) => {
      const n = portionNutrition(entry.dish, entry.weight_g);
      return {
        kcal: total.kcal + n.kcal,
        protein: total.protein + n.protein,
        fat: total.fat + n.fat,
        carbs: total.carbs + n.carbs,
      };
    },
    { kcal: 0, protein: 0, fat: 0, carbs: 0 },
  );
}

/**
 * Price per day for a duration, rounded half up to the nearest 1,000 UZS: base × (100 + markup) × (100 − deal) / 10 000,
 * where `markup` is the length's tier markup (lengthMarkup(); negative for a length discount) and `dealPct` the percent
 * off of the promotion that applies (promotionPct() in ./promotions.ts; 0 for none).
 * Integer arithmetic (markup has two decimals, the percent is whole), so a value that is exactly …500 is never
 * nudged below the half by floating point. `private.order_quote()` in the database (migrations 0045, 0053), which
 * `submit_order()` and `staff_create_order()` price orders with, uses the same rule.
 */
export function pricePerDay(basePrice: number, markupPct: number, dealPct = 0): number {
  // base × (100 + markup) × 100 × (100 − deal): at most ~10^12 for any real price, well inside a safe integer.
  const scaled = Math.round(basePrice) * Math.round(10_000 + Number(markupPct) * 100) * (100 - Math.round(dealPct));
  return Math.round(scaled / 1_000_000_000) * 1000;
}

/**
 * Whether a trial is offered at the same markup (so the same price per day) as the 7-day order, or, without a 7-day
 * order, as the shortest other one. Then the site says so next to the trial, so it never reads like a discount.
 * `dealActive`: a promotion covers the trial's length now (./promotions.ts), so the trial may cost less and the line
 * would be wrong.
 */
export function trialAtWeekPrice(durations: Duration[], dealActive = false): boolean {
  if (dealActive) return false;
  const trial = durations.find((d) => d.is_trial);
  const others = durations.filter((d) => !d.is_trial).sort((a, b) => a.days - b.days);
  const week = others.find((d) => d.days === 7) ?? others[0];
  return Boolean(trial && week && Number(trial.markup_pct) === Number(week.markup_pct));
}

/**
 * The lowest catalogue price per day across the given programs' calorie levels: the "from … per day"
 * figure shown in the home hero and the phone call-to-action bar. null when there are no levels.
 */
export function lowestPricePerDay(programs: Pick<Program, "variants">[]): number | null {
  const prices = programs.flatMap((p) => p.variants.map((v) => v.price_per_day));
  return prices.length > 0 ? Math.min(...prices) : null;
}

/** Which day of a cycle of `length` days a calendar date falls on (1…length; private.cycle_day of migration 0049). */
export function cycleDayFor(date: Date, anchorIso: string, length: number): number {
  const anchor = new Date(`${anchorIso}T00:00:00+05:00`); // Tashkent time
  const days = Math.floor((date.getTime() - anchor.getTime()) / 86_400_000);
  return (((days % length) + length) % length) + 1;
}
