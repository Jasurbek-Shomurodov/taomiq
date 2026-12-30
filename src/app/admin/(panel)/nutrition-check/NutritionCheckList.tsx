"use client";

import { CircleCheck, Filter, ListFilter, Percent } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useRef, useState, useTransition } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { formatMacro, type Macros } from "@/lib/admin/nutrition";
import {
  ANY_DIFFERENCE,
  DEFAULT_THRESHOLD,
  DIFF_THRESHOLDS,
  kcalChange,
  overThreshold,
  parseThreshold,
  signedPercent,
  type DiffThreshold,
  type NutritionDiff,
} from "@/lib/admin/nutrition-check";
import { takeNutritionFromCards } from "@/lib/admin/nutrition-check-actions";
import { localized } from "@/lib/data/localized";
import { ConfirmDialog } from "../../ConfirmDialog";
import { Badge } from "../../kit/Badge";
import { ChipFilter } from "../../kit/ChipFilter";
import { EmptyState } from "../../kit/EmptyState";
import { MacroLine } from "../../kit/MacroLine";
import { Panel } from "../../kit/Panel";
import { Toast, type ToastMessage } from "../../kit/Toast";
import { macrosText } from "../tech-cards/NutritionFigures";

/** The running switch when it is "all shown", not one dish's id. */
const ALL = "all";

/**
 * The dishes to check, worst first, with the filter by the kcal change (?min=, 5 % by default). Every switch asks first:
 * the typed numbers are replaced and are not kept. The answer is a toast, since the pressed row leaves the list. Uses
 * useSearchParams: the page renders it inside <Suspense>.
 */
export function NutritionCheckList({ diffs, locale }: { diffs: NutritionDiff[]; locale: Locale }) {
  const t = getAdminDictionary(locale);
  const tn = t.nutritionCheck;
  const searchParams = useSearchParams();
  const [threshold, setThreshold] = useState<DiffThreshold | null>(() => parseThreshold(searchParams.get("min")));
  const [running, setRunning] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastSeq = useRef(0);
  const dismissToast = useCallback(() => setToast(null), []);

  const shown = diffs.filter((diff) => overThreshold(diff, threshold));

  function changeThreshold(next: DiffThreshold | null) {
    setThreshold(next);
    const url = new URL(window.location.href);
    if (next === DEFAULT_THRESHOLD) url.searchParams.delete("min");
    else url.searchParams.set("min", next ?? ANY_DIFFERENCE);
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }

  function take(key: string, dishes: NutritionDiff[]) {
    setRunning(key);
    startTransition(async () => {
      let answer: { ok?: string; error?: string };
      try {
        answer = await takeNutritionFromCards(dishes.map(({ id, stored, card }) => ({ id, stored, card })));
      } catch {
        // The connection broke: the switch may or may not have gone through.
        answer = { error: tn.switchFailed };
      }
      toastSeq.current += 1;
      setToast({ id: toastSeq.current, text: answer.error ?? answer.ok ?? "", tone: answer.error ? "error" : "success" });
    });
  }

  const values = (macros: Macros) => (
    <>
      <span className="block whitespace-nowrap font-semibold text-adm-text">
        {formatMacro(macros.kcal)} {t.common.kcal}
      </span>
      <span className="adm-caption block">
        <MacroLine
          protein={formatMacro(macros.protein)}
          fat={formatMacro(macros.fat)}
          carbs={formatMacro(macros.carbs)}
          labels={t.common}
        />
      </span>
    </>
  );

  return (
    <div className="grid gap-4">
      {diffs.length > 0 && (
        <>
          <ChipFilter
            label={tn.filterLabel}
            value={threshold}
            onChange={changeThreshold}
            // The default first: on a phone the row scrolls, and the chosen chip is in sight.
            chips={[
              ...DIFF_THRESHOLDS.map((key) => ({
                key,
                label: tn.moreThan(key),
                icon: Percent,
                count: diffs.filter((diff) => overThreshold(diff, key)).length,
              })),
              { key: null, label: tn.anyDifference, icon: ListFilter, count: diffs.length },
            ]}
          />
          <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="adm-caption tabular-nums" aria-live="polite">
              {tn.countOf(shown.length, diffs.length)}
            </p>
            {shown.length > 0 && (
              <ConfirmDialog
                trigger={tn.takeAll(shown.length)}
                triggerClassName="adm-btn adm-btn-primary"
                disabled={pending}
                title={tn.confirmAllTitle(shown.length)}
                description={tn.confirmAllText(shown.length)}
                confirmLabel={tn.confirmAll(shown.length)}
                pendingLabel={tn.switching}
                cancelLabel={t.common.cancel}
                pending={pending && running === ALL}
                onConfirm={() => take(ALL, shown)}
              />
            )}
          </div>
        </>
      )}

      {shown.length === 0 ? (
        <Panel>
          {diffs.length === 0 ? (
            <EmptyState icon={CircleCheck}>{tn.empty}</EmptyState>
          ) : (
            <EmptyState
              icon={Filter}
              action={
                <button type="button" onClick={() => changeThreshold(null)} className="adm-btn adm-btn-outline">
                  {tn.showAny}
                </button>
              }
            >
              {tn.filteredEmpty}
            </EmptyState>
          )}
        </Panel>
      ) : (
        <Panel flush className="@container overflow-x-auto">
          <table className="adm-stack-lg w-full text-left text-sm">
            <thead className="adm-table-head">
              <tr>
                <th className="px-4 py-2.5 font-medium">{tn.columns.dish}</th>
                <th className="px-4 py-2.5 text-right font-medium">{tn.columns.stored}</th>
                <th className="px-4 py-2.5 text-right font-medium">{tn.columns.card}</th>
                <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">{tn.columns.change}</th>
                <th className="px-4 py-2.5 text-right font-medium">
                  <span className="sr-only">{tn.columns.action}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((diff) => {
                const title = localized(diff, "name", locale);
                const kind = diff.copy ? (diff.level ?? tn.levelCopy) : tn.mainDish;
                const change = kcalChange(diff);
                return (
                  <tr key={diff.id} className="adm-row">
                    <td data-cell="lead" className="px-4 py-3">
                      <Link href={`/tech-cards/${diff.id}`} className="block w-fit">
                        <span className="block font-semibold text-adm-text [overflow-wrap:anywhere] hover:underline">{title}</span>
                        <span className="block text-[16px] text-adm-muted">{diff.code ? `${kind} · ${diff.code}` : kind}</span>
                      </Link>
                      {!diff.active && <Badge className="mt-1">{t.dishes.hidden}</Badge>}
                    </td>
                    <td data-label={tn.columns.stored} className="px-4 py-3 text-right tabular-nums">
                      {values(diff.stored)}
                    </td>
                    <td data-label={tn.columns.card} className="px-4 py-3 text-right tabular-nums">
                      {values(diff.card)}
                    </td>
                    <td data-label={tn.columns.change} className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-adm-text">
                      {change === null ? tn.fromZero : tn.percent(signedPercent(change))}
                    </td>
                    <td data-cell="wide" className="px-4 py-3 text-right">
                      <ConfirmDialog
                        trigger={
                          <>
                            {tn.take}
                            <span className="sr-only">{`: ${title}, ${kind}`}</span>
                          </>
                        }
                        triggerClassName="adm-btn adm-btn-outline adm-btn-sm"
                        disabled={pending}
                        title={tn.confirmOneTitle(`${title}, ${kind}`)}
                        description={tn.confirmOneText(macrosText(t, diff.stored), macrosText(t, diff.card))}
                        confirmLabel={tn.take}
                        pendingLabel={tn.switching}
                        cancelLabel={t.common.cancel}
                        pending={pending && running === diff.id}
                        onConfirm={() => take(diff.id, [diff])}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
      <Toast message={toast} onDismiss={dismissToast} dismissLabel={t.shell.live.dismiss} />
    </div>
  );
}
