import Link from "next/link";
import { getAdminDictionary } from "@/i18n/admin";
import { formatSum, type Locale } from "@/i18n/config";
import type { LevelRecipes as Recipes } from "@/lib/admin/level-recipes";
import { formatQuantity } from "@/lib/admin/purchases";
import { localized } from "@/lib/data/localized";
import { Notice } from "../../../kit/Notice";
import { Panel } from "../../../kit/Panel";

const STICKY = "sticky left-0 z-[1] min-w-44 max-w-60 px-3 py-2 text-left font-medium max-sm:min-w-32 max-sm:max-w-40";
const EMPTY = "–";

/**
 * A main dish's recipe per calorie level (docs/plans/kitchen-pdf-menu.md), as the kitchen PDF lays it out: a row per
 * ingredient (with its unit), a column per level grouped by program, each cell that level's quantity for one portion
 * (– where the level has none), then the portion's weight and kcal. A level's header opens its own tech card. Wide: it
 * scrolls sideways on a phone (data-scroll-x), the ingredient column pinned. `recipes` null: the read failed.
 */
export function LevelRecipes({
  recipes,
  dishName,
  lead,
  locale,
}: {
  recipes: Recipes | null;
  dishName: string;
  lead: string;
  locale: Locale;
}) {
  const t = getAdminDictionary(locale);
  const l = t.techCards.levelRecipes;
  if (!recipes) return <Notice tone="negative">{l.failed}</Notice>;
  const { columns, rows, programs } = recipes;
  const number = (value: number | null) => (value === null ? EMPTY : formatSum(value));

  return (
    <Panel flush title={l.title} description={lead}>
      <div className="overflow-x-auto overscroll-x-contain" data-scroll-x>
        <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
          <caption className="sr-only">{l.caption(dishName)}</caption>
          <thead className="adm-table-head">
            <tr>
              <th scope="col" className={`${STICKY} bg-adm-page`}>
                {l.ingredient}
              </th>
              {programs.map((program, index) => (
                <th
                  key={`${program.name}-${index}`}
                  scope="colgroup"
                  colSpan={program.span}
                  className="border-l border-adm-border px-2 py-2 text-center font-semibold text-adm-text"
                >
                  {program.name}
                </th>
              ))}
            </tr>
            <tr>
              <th scope="col" className={`${STICKY} border-t border-adm-border bg-adm-page font-normal`}>
                {l.level}
              </th>
              {columns.map((column, index) => {
                const name = l.openLevel(column.program, column.kcal);
                const first = index === 0 || columns[index - 1].program !== column.program;
                return (
                  <th
                    key={column.dishId}
                    scope="col"
                    className={`min-w-14 border-t border-adm-border px-2 py-1.5 text-right font-semibold tabular-nums ${first ? "border-l" : ""}`}
                  >
                    <Link
                      href={`/tech-cards/${column.dishId}`}
                      aria-label={name}
                      title={column.code ? `${name} · ${column.code}` : name}
                      className="text-adm-accent-ink underline-offset-4 hover:underline"
                    >
                      {column.kcal}
                    </Link>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 1} className="px-3 py-3 text-adm-muted">
                  {l.noLines}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className={`${STICKY} border-t border-adm-border bg-adm-surface text-adm-text`}>
                    <span className="[overflow-wrap:anywhere]">{localized(row, "name", locale)}</span>
                    <span className="font-normal text-adm-muted">, {t.techCards.units[row.unit]}</span>
                  </th>
                  {columns.map((column, index) => {
                    const milli = column.quantities.get(row.key);
                    const first = index === 0 || columns[index - 1].program !== column.program;
                    return (
                      <td
                        key={column.dishId}
                        className={`border-t border-adm-border px-2 py-2 text-right whitespace-nowrap tabular-nums ${first ? "border-l" : ""} ${milli ? "text-adm-text" : "text-adm-muted"}`}
                      >
                        {milli ? formatQuantity(milli, locale) : EMPTY}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            {(
              [
                [l.portion, (column: Recipes["columns"][number]) => number(column.portionG)],
                [l.kcal, (column: Recipes["columns"][number]) => number(column.portionKcal)],
              ] as const
            ).map(([label, value], line) => (
              <tr key={label}>
                <th
                  scope="row"
                  className={`${STICKY} bg-adm-surface-muted font-semibold text-adm-text ${line === 0 ? "border-t-2" : "border-t"} border-adm-border`}
                >
                  {label}
                </th>
                {columns.map((column, index) => {
                  const first = index === 0 || columns[index - 1].program !== column.program;
                  return (
                    <td
                      key={column.dishId}
                      className={`bg-adm-surface-muted px-2 py-2 text-right font-semibold whitespace-nowrap text-adm-text tabular-nums ${line === 0 ? "border-t-2" : "border-t"} border-adm-border ${first ? "border-l" : ""}`}
                    >
                      {value(column)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tfoot>
        </table>
      </div>
    </Panel>
  );
}
