import { History } from "lucide-react";
import { getAdminDictionary } from "@/i18n/admin";
import { formatSum, type Locale } from "@/i18n/config";
import type { PriceHistoryItem } from "@/lib/admin/ingredients";
import { formatDateTime } from "@/lib/admin/orders";
import { percentChange } from "@/lib/admin/stats";
import { ChangeBadge } from "../../kit/ChangeBadge";
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";

/**
 * The usual price's history on the ingredient form (owners and managers; docs/plans/cost-history.md, slice 1): every
 * change newest first, with its date and time (Tashkent), old → new and who made it. The row the history began with
 * (the price the ingredient already had) is labelled as such, not as a change. `history` null: the read failed.
 */
export function PriceHistory({
  history,
  unit,
  retryHref,
  locale,
}: {
  history: { items: PriceHistoryItem[]; total: number } | null;
  /** The unit's short label ("кг"). */
  unit: string;
  retryHref: string;
  locale: Locale;
}) {
  const t = getAdminDictionary(locale);
  const th = t.ingredients.history;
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
              const change =
                item.oldPrice !== null && item.newPrice !== null ? percentChange(item.newPrice, item.oldPrice) : null;
              return (
                <li key={item.id} className="adm-row flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold tabular-nums text-adm-text">
                      {item.opening ? (
                        <>
                          {price(item.newPrice)} {t.ingredients.prices.perUnit(unit)}
                        </>
                      ) : (
                        <>
                          {price(item.oldPrice)} → {price(item.newPrice)} {t.ingredients.prices.perUnit(unit)}
                        </>
                      )}
                    </p>
                    <p className="text-[13px] text-adm-muted">
                      <time dateTime={item.changedAt}>{formatDateTime(item.changedAt, locale)}</time>
                      {" · "}
                      {/* The staff display name only (never an email); "—" when there is none. */}
                      {item.opening ? th.opening : item.changedByName.trim() || "—"}
                    </p>
                  </div>
                  {/* A rise in a cost is bad news: red up, green down. */}
                  <ChangeBadge change={change} locale={locale} goodWhen="down" />
                </li>
              );
            })}
          </ol>
          {history.total > history.items.length && (
            <p className="adm-caption px-4 py-3 sm:px-5">{th.more(history.total - history.items.length)}</p>
          )}
        </>
      )}
    </Panel>
  );
}
