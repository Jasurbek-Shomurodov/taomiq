import type { Locale } from "@/i18n/config";

/*
 * Promotions (docs/plans/promotions.md, migration 0045): a percent off the price per day, for chosen order lengths and
 * programs, between two Tashkent days, switched on and off by the owner (admin → Programs → Promotions). They replace
 * the single trial deal of 0041.
 *
 * The database charges by the same rules: private.best_promotion picks the promotion, private.order_quote prices the
 * order with pricePerDay()'s formula (src/lib/data/types.ts). Keep them in step; supabase/local-test/promotions.test.sql
 * and e2e/promotions-engine.spec.ts check both against the same cases.
 *
 * Pure and not server-only: the order forms (site and back office) check the dates against the current Tashkent day too.
 */

export const PROMOTION_LIMITS = { percentMin: 5, percentMax: 90, nameMin: 2, nameMax: 60 } as const;

export type Promotion = {
  id: string;
  /** The name in each site language (name, name_ru, name_en). */
  names: Record<Locale, string>;
  /** Whole percent off, 5..90. */
  percentOff: number;
  /** The first day, inclusive ("YYYY-MM-DD", Tashkent). */
  startsOn: string;
  /** The last day, inclusive; null: until switched off. */
  endsOn: string | null;
  /** Order lengths in days it covers; empty: every length. */
  durations: number[];
  /** Programs (ids) it covers; empty: every program. */
  programIds: string[];
  active: boolean;
  /** Slice 2: a promotion applied only when its code is typed. Never automatic. */
  code: string | null;
  oncePerPhone: boolean;
  createdAt: string;
};

/** The promotion an order of one program and length gets: the one the summary names and the price takes off. */
export type AppliedPromotion = { id: string; pct: number; names: Record<Locale, string>; endsOn: string | null };

/** The columns parsePromotion reads (a select of public.promotions). */
export const PROMOTION_COLUMNS =
  "id, name, name_ru, name_en, percent_off, starts_on, ends_on, durations, program_ids, active, code, once_per_phone, created_at";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-02-30" is not a calendar day; "2026-02-28" is. */
export function isCalendarDate(text: string): boolean {
  if (!DAY_RE.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

export function isPromotionPercent(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= PROMOTION_LIMITS.percentMin &&
    value <= PROMOTION_LIMITS.percentMax
  );
}

const str = (value: unknown) => (typeof value === "string" ? value : "");

/** A public.promotions row as a Promotion; null when it is malformed (never shown, never applied). */
export function parsePromotion(row: unknown): Promotion | null {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const r = row as Record<string, unknown>;
  const id = str(r.id);
  const startsOn = str(r.starts_on);
  const endsOn = r.ends_on === null || r.ends_on === undefined ? null : str(r.ends_on);
  if (!id || !isPromotionPercent(r.percent_off) || !isCalendarDate(startsOn)) return null;
  if (endsOn !== null && !isCalendarDate(endsOn)) return null;
  const durations = Array.isArray(r.durations) ? r.durations : [];
  const programIds = Array.isArray(r.program_ids) ? r.program_ids : [];
  if (!durations.every((d) => Number.isInteger(d) && d > 0)) return null;
  if (!programIds.every((p) => typeof p === "string" && p !== "")) return null;
  const uz = str(r.name).trim();
  const ru = str(r.name_ru).trim();
  const en = str(r.name_en).trim();
  return {
    id,
    names: { uz: uz || ru, ru: ru || uz, en: en || ru || uz },
    percentOff: r.percent_off,
    startsOn,
    endsOn,
    durations: durations as number[],
    programIds: programIds as string[],
    active: r.active === true,
    code: typeof r.code === "string" && r.code !== "" ? r.code : null,
    oncePerPhone: r.once_per_phone === true,
    createdAt: str(r.created_at),
  };
}

/** The rows that parse, in the order given. */
export function parsePromotions(rows: readonly unknown[] | null | undefined): Promotion[] {
  return (rows ?? []).map(parsePromotion).filter((p): p is Promotion => p !== null);
}

/** Switched on, no code (an automatic promotion), started and not ended on `today` (Tashkent). */
export function promotionRunsOn(p: Promotion, today: string): boolean {
  return (
    p.active &&
    p.code === null &&
    isPromotionPercent(p.percentOff) &&
    p.startsOn <= today &&
    (p.endsOn === null || p.endsOn >= today)
  );
}

/** The automatic promotions that apply on `today`. */
export function activePromotions(list: readonly Promotion[], today: string): Promotion[] {
  return list.filter((p) => promotionRunsOn(p, today));
}

/** Whether a promotion covers an order of this program and length (an empty list covers all). */
export function promotionCovers(p: Promotion, target: { programId: string; days: number }): boolean {
  return (
    (p.durations.length === 0 || p.durations.includes(target.days)) &&
    (p.programIds.length === 0 || p.programIds.includes(target.programId))
  );
}

/**
 * The promotion an order of this program and length gets on `today`: the highest percent; ties: the one that ends
 * soonest (no last day is last), then the oldest, then by id (private.best_promotion's order). No stacking. Without
 * `today` the list is taken as already today's (getActivePromotions), so only the switch and the code are checked.
 */
export function bestPromotion(
  list: readonly Promotion[] | null | undefined,
  target: { programId: string; days: number },
  today?: string,
): AppliedPromotion | null {
  let best: Promotion | null = null;
  for (const p of list ?? []) {
    const runs = today === undefined ? p.active && p.code === null && isPromotionPercent(p.percentOff) : promotionRunsOn(p, today);
    if (!runs || !promotionCovers(p, target)) continue;
    if (!best || better(p, best)) best = p;
  }
  return best ? { id: best.id, pct: best.percentOff, names: best.names, endsOn: best.endsOn } : null;
}

function better(a: Promotion, b: Promotion): boolean {
  if (a.percentOff !== b.percentOff) return a.percentOff > b.percentOff;
  if (a.endsOn !== b.endsOn) {
    if (a.endsOn === null) return false;
    if (b.endsOn === null) return true;
    return a.endsOn < b.endsOn;
  }
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt;
  return a.id < b.id;
}

/** The percent off an order of this program and length gets (0 for none). */
export function promotionPct(
  list: readonly Promotion[] | null | undefined,
  programId: string,
  days: number,
  today?: string,
): number {
  return bestPromotion(list, { programId, days }, today)?.pct ?? 0;
}

/** Whether any program's order of this length gets a promotion (the price rules say so instead of "same as a week"). */
export function lengthHasPromotion(list: readonly Promotion[] | null | undefined, days: number, programIds: readonly string[]): boolean {
  return programIds.some((programId) => promotionPct(list, programId, days) > 0);
}

export type PromotionState = "running" | "scheduled" | "ended" | "off";

/** What the back office's list says of a promotion on `today`. */
export function promotionState(p: Promotion, today: string): PromotionState {
  if (!p.active) return "off";
  if (p.endsOn !== null && p.endsOn < today) return "ended";
  if (p.startsOn > today) return "scheduled";
  return "running";
}

/** The day after `day` ("YYYY-MM-DD"). */
function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/**
 * Whether the public site's promotions change at the coming midnight (one ends today or starts tomorrow): a cached page
 * is then kept for minutes, not hours, so it changes soon after midnight.
 */
export function promotionsTurnSoon(list: readonly Promotion[], today: string): boolean {
  const tomorrow = nextDay(today);
  return list.some((p) => p.active && p.code === null && (p.endsOn === today || p.startsOn === tomorrow));
}

// ---------- the site's words (src/i18n/*.ts, durations.promo*) ----------

/** "31 дек": a day as the site writes a date (`monthNames`: the order form's short month names). */
export function dealDayLabel(iso: string, monthNames: readonly string[]): string {
  return `${Number(iso.slice(8, 10))} ${monthNames[Number(iso.slice(5, 7)) - 1] ?? ""}`.trim();
}

/** "New Year −15%": the order summary's line. */
export function promotionLine(applied: Pick<AppliedPromotion, "pct" | "names">, locale: Locale, words: { promoLine: string }): string {
  return words.promoLine.replace("{pct}", String(applied.pct)).replace("{name}", () => applied.names[locale]);
}

/** "Offer “New Year”: −15% — until 7 Jan inclusive.": where the site states its price rules. */
export function promotionRule(
  p: Pick<Promotion, "names" | "percentOff" | "endsOn">,
  locale: Locale,
  words: { promoRule: string; promoRuleUntil: string },
  monthNames: readonly string[],
): string {
  const text = p.endsOn === null ? words.promoRule : words.promoRuleUntil;
  return text
    .replace("{pct}", String(p.percentOff))
    .replace("{until}", p.endsOn === null ? "" : dealDayLabel(p.endsOn, monthNames))
    .replace("{name}", () => p.names[locale]);
}
