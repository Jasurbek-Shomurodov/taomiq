import type { AdminDictionary } from "@/i18n/admin";
import { formatSum } from "@/i18n/config";
import { formatMacro, type Macros, type NutritionState } from "@/lib/admin/nutrition";
import { MacroLine } from "../../kit/MacroLine";

/*
 * How a card's nutrition reads on every tech card screen (the editor, the kitchen's recipe view, the print, the dish
 * form): the values per 100 g and per portion, or "—" with the reason they are unknown, never zero
 * (docs/plans/nutrition-from-tech-cards.md, slice 2). Plain module without hooks: server and client screens both use it.
 */

/** Why the figures are unknown, in a sentence; null when they are known. */
export function nutritionReason(
  t: AdminDictionary,
  nutrition: { state: NutritionState; missingNutrition: number; missingPiece: number },
): string | null {
  const reasons = t.techCards.nutrition.reasons;
  switch (nutrition.state) {
    case "ok":
      return null;
    case "nutrition":
      return reasons.nutrition(Math.max(1, nutrition.missingNutrition));
    case "piece":
      return reasons.piece(Math.max(1, nutrition.missingPiece));
    default:
      return reasons[nutrition.state];
  }
}

/** "141,3 ккал · Б 29,5 · Ж 2,4 · У 0,5" as plain text (the print, the dish form's hint). */
export function macrosText(t: AdminDictionary, values: Macros): string {
  const c = t.common;
  return `${formatMacro(values.kcal)} ${c.kcal} · ${c.p} ${formatMacro(values.protein)} · ${c.f} ${formatMacro(values.fat)} · ${c.c} ${formatMacro(values.carbs)}`;
}

/**
 * Two rows, per 100 g and per typical portion: kcal large, protein, fat and carbs under it with their colour dots. While
 * unknown each row says "—" and `reason` (when given) says why underneath.
 */
export function NutritionFigures({
  per100,
  portion,
  portionG,
  reason,
  t,
}: {
  per100: Macros | null;
  portion: Macros | null;
  portionG: number;
  reason: string | null;
  t: AdminDictionary;
}) {
  const tn = t.techCards.nutrition;
  const rows = [
    { key: "100", label: tn.per100, values: per100, strong: true },
    { key: "portion", label: tn.perPortion(formatSum(portionG)), values: portion, strong: false },
  ];
  return (
    <div className="grid gap-3 text-sm">
      <dl className="grid gap-3">
        {rows.map((row) => (
          <div key={row.key} className="flex items-baseline justify-between gap-3">
            <dt className="text-adm-muted">{row.label}</dt>
            <dd className="text-right tabular-nums">
              {row.values ? (
                <>
                  <span className={`block whitespace-nowrap text-adm-text ${row.strong ? "text-lg font-semibold" : "font-medium"}`}>
                    {formatMacro(row.values.kcal)} {t.common.kcal}
                  </span>
                  <span className="block text-[13px] text-adm-muted">
                    <MacroLine
                      protein={formatMacro(row.values.protein)}
                      fat={formatMacro(row.values.fat)}
                      carbs={formatMacro(row.values.carbs)}
                      labels={t.common}
                    />
                  </span>
                </>
              ) : (
                <span className="text-adm-muted" aria-label={tn.unknown}>
                  —
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {reason && <p className="adm-caption text-adm-caution">{reason}</p>}
    </div>
  );
}
