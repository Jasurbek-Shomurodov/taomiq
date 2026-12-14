import { PROMOTION_LIMITS, isCalendarDate } from "@/lib/data/promotions";

/*
 * The Promotions tab's form rules (docs/plans/promotions.md, slice 1). Pure and not server-only: the form checks with
 * them before it sends, the action (promotions.ts) checks again, and the table's constraints (migration 0045) a third
 * time. Keep them in step with the table.
 */

export type PromotionField = "name" | "nameRu" | "nameEn" | "percent" | "startsOn" | "endsOn" | "durations" | "programs";

export type PromotionProblem = "required" | "too_short" | "too_long" | "invalid" | "before_start" | "past";

export type PromotionErrors = Partial<Record<PromotionField, PromotionProblem>>;

/** The form as typed: texts, and the ticked lengths and programs. */
export type PromotionInput = {
  name: string;
  nameRu: string;
  nameEn: string;
  percent: string;
  startsOn: string;
  endsOn: string;
  durations: readonly string[];
  programIds: readonly string[];
  active: boolean;
};

/** A row of public.promotions as the form writes it. */
export type PromotionRow = {
  name: string;
  name_ru: string;
  name_en: string;
  percent_off: number;
  starts_on: string;
  ends_on: string | null;
  durations: number[];
  program_ids: string[];
  active: boolean;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function nameProblem(text: string): PromotionProblem | undefined {
  const name = text.trim();
  if (name === "") return "required";
  if ([...name].length < PROMOTION_LIMITS.nameMin) return "too_short";
  if ([...name].length > PROMOTION_LIMITS.nameMax) return "too_long";
  return undefined;
}

/** The percent typed ("15"), or null when it is not a whole number in 5..90. */
export function readPromotionPercent(text: string): number | null {
  const value = text.trim();
  if (!/^\d{1,2}$/.test(value)) return null;
  const pct = Number(value);
  return pct >= PROMOTION_LIMITS.percentMin && pct <= PROMOTION_LIMITS.percentMax ? pct : null;
}

/**
 * Each field's problem. `today` (Tashkent) only refuses a last day already passed on a promotion switched on: it would
 * never apply. The first day may be in the past (a running promotion keeps its first day when edited).
 * `known`: the order lengths and program ids the form offered; anything else is refused.
 */
export function checkPromotion(
  input: PromotionInput,
  today: string,
  known: { durations: readonly number[]; programIds: readonly string[] },
): PromotionErrors {
  const errors: PromotionErrors = {};
  const set = (field: PromotionField, problem: PromotionProblem | undefined) => {
    if (problem) errors[field] = problem;
  };
  set("name", nameProblem(input.name));
  set("nameRu", nameProblem(input.nameRu));
  set("nameEn", nameProblem(input.nameEn));
  if (input.percent.trim() === "") errors.percent = "required";
  else if (readPromotionPercent(input.percent) === null) errors.percent = "invalid";

  const startsOn = input.startsOn.trim();
  const endsOn = input.endsOn.trim();
  if (startsOn === "") errors.startsOn = "required";
  else if (!isCalendarDate(startsOn)) errors.startsOn = "invalid";
  if (endsOn !== "") {
    if (!isCalendarDate(endsOn)) errors.endsOn = "invalid";
    else if (isCalendarDate(startsOn) && endsOn < startsOn) errors.endsOn = "before_start";
    else if (input.active && endsOn < today) errors.endsOn = "past";
  }

  const days = input.durations.map((d) => Number(d));
  if (days.some((d) => !Number.isInteger(d) || !known.durations.includes(d)) || days.length > 20) {
    errors.durations = "invalid";
  }
  if (
    input.programIds.some((id) => !UUID_RE.test(id) || !known.programIds.includes(id)) ||
    input.programIds.length > 50
  ) {
    errors.programs = "invalid";
  }
  return errors;
}

export const hasPromotionErrors = (errors: PromotionErrors) => Object.keys(errors).length > 0;

/** The row to write; call after checkPromotion found nothing. Lengths sorted, both lists without repeats. */
export function promotionRow(input: PromotionInput): PromotionRow {
  const endsOn = input.endsOn.trim();
  return {
    name: input.name.trim(),
    name_ru: input.nameRu.trim(),
    name_en: input.nameEn.trim(),
    percent_off: readPromotionPercent(input.percent) ?? 0,
    starts_on: input.startsOn.trim(),
    ends_on: endsOn === "" ? null : endsOn,
    durations: [...new Set(input.durations.map((d) => Number(d)))].sort((a, b) => a - b),
    program_ids: [...new Set(input.programIds)],
    active: input.active,
  };
}
