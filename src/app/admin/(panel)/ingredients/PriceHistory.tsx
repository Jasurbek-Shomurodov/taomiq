import { History } from "lucide-react";
import { getAdminDictionary } from "@/i18n/admin";
import { formatSum, type Locale } from "@/i18n/config";
import {
  priceBefore,
  priceUnitLabel,
  samePriceUnit,
  type IngredientUnit,
  type PriceHistoryItem,
} from "@/lib/admin/ingredients";
import { formatDateTime } from "@/lib/admin/orders";
import { percentChange } from "@/lib/admin/stats";
import { Badge } from "../../kit/Badge";
import { ChangeBadge } from "../../kit/ChangeBadge";
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";

/**
 * The usual price's history on the ingredient form (owners and managers; docs/plans/cost-history.md, slice 1): every
 * change newest first, with its date and time (Tashkent), old → new and who made it. The row the history began with
 * (the price the ingredient already had) is labelled as such, not as a change. `history` null: the read failed.
 *
 * Each price is per its own unit (migration 0039): a row whose unit changed shows both units and "the unit changed"
 * instead of a percentage, since 10 000 per kg and 500 per piece do not compare. A row without a unit is per the
 * ingredient's unit now (`unit`, `piecesPerUnit`).
 */
export function PriceHistory({
  history,
  unit,
  piecesPerUnit,
  retryHref,
  locale,
}: {
  history: { items: PriceHistoryItem[]; total: number } | null;
  /** The ingredient's unit now. */
  unit: IngredientUnit;
  piecesPerUnit: number | null;
  retryHref: string;
  locale: Locale;
}) {
  const t = getAdminDictionary(locale);
  const ti = t.ingredients;
  const th = ti.history;
  const price = (value: number | null) => (value === null ? th.noPrice : formatSum(value));

  return (
    <Panel title={th.title} description={th.lead} flush data-testid="price-history">
      {history === null ? (
        <div className="p-4 sm:p-5">
          <Notice tone="negative" retry={{ href: retryHref, label: t.common.retry }}>
            {th.loadFailed}
          </Notice>
        </div>
      ) : history.items.length === 0 ? (
        <EmptyState icon={History}>{th.empty}</EmptyState>
      ) : (
        <>
          <ol>
            {history.items.map((item) => {
              const afterUnit = item.unit ?? unit;
              const afterPieces = item.unit ? item.piecesPerUnit : piecesPerUnit;
              const beforeUnit = item.oldUnit ?? afterUnit;
              const beforePieces = item.oldUnit ? item.oldPiecesPerUnit : afterPieces;
              const before = priceBefore(item);
              const unitChanged =
                item.unitChanged && !samePriceUnit(beforeUnit, beforePieces, afterUnit, afterPieces);
              // Two packs of different sizes side by side say their sizes.
              const withPieces = unitChanged && beforeUnit === "pack" && afterUnit === "pack";
              const per = (u: IngredientUnit, pieces: number | null) =>
                ti.prices.perUnit(priceUnitLabel(ti.units, u, pieces, withPieces));
              const change =
                !unitChanged && item.oldPrice !== null && item.newPrice !== null
                  ? percentChange(item.newPrice, item.oldPrice)
                  : null;
              return (
                <li
                  key={item.id}
                  className="adm-row flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 sm:px-5"
                  data-unit-changed={unitChanged || undefined}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold tabular-nums text-adm-text">
                      {item.opening ? (
                        <>
                          {price(item.newPrice)} {per(afterUnit, afterPieces)}
                        </>
                      ) : unitChanged ? (
                        <>
                          {before === null ? th.noPrice : `${formatSum(before)} ${per(beforeUnit, beforePieces)}`}
                          {" → "}
                          {item.newPrice === null ? th.noPrice : `${formatSum(item.newPrice)} ${per(afterUnit, afterPieces)}`}
                        </>
                      ) : (
                        <>
                          {price(item.oldPrice)} → {price(item.newPrice)} {per(afterUnit, afterPieces)}
                        </>
                      )}
                    </p>
                    <p className="text-[15px] text-adm-muted">
                      <time dateTime={item.changedAt}>{formatDateTime(item.changedAt, locale)}</time>
                      {" · "}
                      {/* The staff display name only (never an email); "—" when there is none. */}
                      {item.opening ? th.opening : item.changedByName.trim() || "—"}
                    </p>
                  </div>
                  {unitChanged ? (
                    // Prices per different units do not compare: no rise or drop.
                    <Badge tone="neutral">{th.unitChanged}</Badge>
                  ) : (
                    /* A rise in a cost is bad news: red up, green down. */
                    <ChangeBadge change={change} locale={locale} goodWhen="down" />
                  )}
                </li>
              );
            })}
          </ol>
          {history.total > history.items.length && (
            <p className="adm-caption px-4 py-3 sm:px-5" data-testid="price-history-more">
              {th.more(history.total - history.items.length)}
            </p>
          )}
        </>
      )}
    </Panel>
  );
}
