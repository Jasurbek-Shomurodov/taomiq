import type { Duration } from "./types";

/*
 * The trial deal (docs/plans/trial-deals.md, migration 0041): a percent off the price per day of the duration marked as
 * the trial (durations.is_trial), for every program and calorie level, switched on and off by the owner in Settings.
 * Stored in public.settings under "trial_deal" as { "enabled": bool, "percent_off": 5..90, "ends_on": null | "YYYY-MM-DD" }
 * (the last day, inclusive, Tashkent date). The database checks the shape (private.check_trial_deal_setting) and prices
 * orders with the same rule (private.trial_deal_pct, private.order_plan_price); keep them in step.
 *
 * Pure and not server-only: the order form evaluates the end date against the current Tashkent day too.
 */

export const TRIAL_DEAL_KEY = "trial_deal";

export const TRIAL_DEAL_LIMITS = { percentMin: 5, percentMax: 90 } as const;

export type TrialDeal = {
  enabled: boolean;
  /** Whole percent off, 5..90. */
  percentOff: number;
  /** The last day of the deal, inclusive ("YYYY-MM-DD", Tashkent); null: until switched off. */
  endsOn: string | null;
};

/** The deal while it applies: what the site shows and charges. */
export type ActiveTrialDeal = { percentOff: number; endsOn: string | null };

/** What a missing or malformed row means: no deal. Also the row the migration inserts. */
export const TRIAL_DEAL_OFF: TrialDeal = { enabled: false, percentOff: 20, endsOn: null };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** "2026-02-30" is not a calendar day; "2026-02-28" is. */
export function isCalendarDate(text: string): boolean {
  if (!DAY_RE.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

export function isTrialDealPercent(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= TRIAL_DEAL_LIMITS.percentMin &&
    value <= TRIAL_DEAL_LIMITS.percentMax
  );
}

/** The stored JSON value as a TrialDeal; anything malformed is no deal (TRIAL_DEAL_OFF). */
export function parseTrialDeal(value: unknown): TrialDeal {
  if (!value || typeof value !== "object" || Array.isArray(value)) return TRIAL_DEAL_OFF;
  const row = value as Record<string, unknown>;
  const endsOn = row.ends_on;
  if (typeof row.enabled !== "boolean" || !isTrialDealPercent(row.percent_off)) return TRIAL_DEAL_OFF;
  if (endsOn !== null && endsOn !== undefined && !(typeof endsOn === "string" && isCalendarDate(endsOn))) {
    return TRIAL_DEAL_OFF;
  }
  return { enabled: row.enabled, percentOff: row.percent_off, endsOn: typeof endsOn === "string" ? endsOn : null };
}

/** The stored JSON shape of a deal (public.settings.value). */
export function trialDealValue(deal: TrialDeal): { enabled: boolean; percent_off: number; ends_on: string | null } {
  return { enabled: deal.enabled, percent_off: deal.percentOff, ends_on: deal.endsOn };
}

/** Asia/Tashkent is UTC+5 all year (no daylight saving). */
const TASHKENT_OFFSET_MS = 5 * 3_600_000;

/** The calendar day in Tashkent at `now`, "YYYY-MM-DD": the day the database compares ends_on with. */
export function tashkentToday(now: Date): string {
  return new Date(now.getTime() + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
}

/** The deal when it applies on `today` (Tashkent): switched on, a valid percent, and its last day not passed. */
export function activeTrialDeal(deal: TrialDeal | null | undefined, today: string): ActiveTrialDeal | null {
  if (!deal || !deal.enabled || !isTrialDealPercent(deal.percentOff)) return null;
  if (deal.endsOn !== null && deal.endsOn < today) return null;
  return { percentOff: deal.percentOff, endsOn: deal.endsOn };
}

/** Whether a deal is switched on but its last day has passed (the admin panel says "ended"). */
export function trialDealEnded(deal: TrialDeal, today: string): boolean {
  return deal.enabled && deal.endsOn !== null && deal.endsOn < today;
}

/** The percent off a duration's price per day: the active deal's for the trial, else 0. */
export function trialDealPct(active: ActiveTrialDeal | null | undefined, duration: Pick<Duration, "is_trial">): number {
  return active && duration.is_trial ? active.percentOff : 0;
}

// ---------- the site's words (src/i18n/*.ts, durations.deal*) ----------

/** "31 дек": the deal's last day as the site writes a date (`monthNames`: the order form's short month names). */
export function dealDayLabel(iso: string, monthNames: readonly string[]): string {
  return `${Number(iso.slice(8, 10))} ${monthNames[Number(iso.slice(5, 7)) - 1] ?? ""}`.trim();
}

/** "Trial deal −20%": the order summary's line. */
export function trialDealLine(active: ActiveTrialDeal, words: { dealLine: string }): string {
  return words.dealLine.replace("{pct}", String(active.percentOff));
}

/** "Deal: the trial days are 20% cheaper — until 31 Dec inclusive.": where the site states its price rules. */
export function trialDealRule(
  active: ActiveTrialDeal,
  words: { dealRule: string; dealRuleUntil: string },
  monthNames: readonly string[],
): string {
  const text = active.endsOn === null ? words.dealRule : words.dealRuleUntil;
  return text
    .replace("{pct}", String(active.percentOff))
    .replace("{until}", active.endsOn === null ? "" : dealDayLabel(active.endsOn, monthNames));
}
