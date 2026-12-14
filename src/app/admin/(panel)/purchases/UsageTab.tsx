import { ChefHat, ClipboardList, Scale } from "lucide-react";
import Link from "next/link";
import { getAdminDictionary } from "@/i18n/admin";
import { formatSum, type Locale } from "@/i18n/config";
import { requireStockAccess } from "@/lib/admin/auth";
import { formatEntryDay } from "@/lib/admin/finance/month";
import { purchasesHref } from "@/lib/admin/purchase-links";
import { formatQuantity } from "@/lib/admin/purchases";
import type { ReportPeriod } from "@/lib/admin/reports";
import { loadIngredientUsage } from "@/lib/admin/tech-card-queries";
import { USAGE_LIVE_REASONS, signedMilli, type IngredientUsage } from "@/lib/admin/tech-cards";
import { localized } from "@/lib/data/localized";
import { Badge } from "../../kit/Badge";
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";
import { StatTile } from "../../kit/StatTile";

/**
 * Usage: what the period's receipts bought against what the tech cards say the delivered rations used
 * (public.ingredient_usage, migration 0023). Labelled an estimate everywhere: it is not a stock count, and it is only
 * as good as the cards and the menu. Dishes the estimate could not count are named.
 *
 * Past days come from the daily cost record (docs/plans/cost-history.md, slice 2; migration 0038): their use is what
 * that day's cards and menu said, and a later change does not move it. The other days (before the record began, in a
 * closed month the record skipped, or not stored yet, usually today) are calculated live; the notice names each run.
 */
export async function UsageTab({ period, locale }: { period: ReportPeriod; locale: Locale }) {
  const { supabase } = await requireStockAccess();
  const t = getAdminDictionary(locale);
  const tu = t.usage;

  let data: IngredientUsage | null = null;
  try {
    data = await loadIngredientUsage(supabase, period);
  } catch (error) {
    console.error("purchases usage failed", error instanceof Error ? error.message : error);
  }
  if (!data) {
    return (
      <Notice tone="negative" retry={{ href: purchasesHref({ tab: "usage", period }), label: t.common.retry }}>
        {tu.loadFailed}
      </Notice>
    );
  }

  const unit = (u: keyof typeof t.ingredients.units) => t.ingredients.units[u];
  const sum = (value: number) => `${formatSum(value)} ${t.common.currency}`;

  return (
    <>
      <Notice tone="info">
        {tu.estimate}
        {data.usedTo && data.usedTo < data.to && <> {tu.usedTo(formatEntryDay(data.usedTo, locale))}</>}
        {data.usedTo && <RecordMark usage={data} locale={locale} />}
      </Notice>

      <div className="adm-stat-grid">
        <StatTile label={tu.rations} numeric={{ value: data.rations }} icon={ChefHat} footer={tu.rationsHint} />
        <StatTile
          label={tu.dishesCounted}
          value={tu.ofTotal(data.countedDishes, data.dishes)}
          icon={ClipboardList}
          tone={data.countedDishes < data.dishes ? "caution" : "accent"}
        />
        <StatTile label={tu.ingredients} numeric={{ value: data.rows.length }} icon={Scale} />
      </div>

      {data.noMenuRations > 0 && <Notice tone="caution">{t.shopping.noMenu(data.noMenuRations)}</Notice>}
      {data.uncounted.length > 0 && (
        <Notice tone="caution">
          <strong className="block font-semibold">{tu.uncounted(data.uncounted.length)}</strong>
          {data.uncounted.map((dish) => (
            <span key={dish.dishId} className="mt-1 block font-normal">
              <Link href={`/tech-cards/${dish.dishId}`} className="font-semibold underline underline-offset-4">
                {localized(dish, "name", locale) || t.kitchen.unknownDish}
              </Link>{" "}
              · {t.shopping.reasons[dish.state]} · {t.kitchen.portions(dish.portions)}
            </span>
          ))}
        </Notice>
      )}

      {data.rows.length === 0 ? (
        <Panel>
          <EmptyState icon={Scale}>{tu.empty}</EmptyState>
        </Panel>
      ) : (
        // In a panel narrower than the four columns need (a phone) each ingredient is a stacked row, never a table that
        // scrolls sideways (docs/plans/admin-ux-pass.md, A6; admin.css, .adm-stack-sm).
        <Panel title={tu.title} description={tu.lead} flush className="@container overflow-x-auto">
          <table className="adm-stack-sm w-full text-left text-sm">
            <thead className="adm-table-head">
              <tr>
                <th className="px-4 py-2.5 font-medium">{tu.columns.ingredient}</th>
                <th className="px-4 py-2.5 text-right font-medium">{tu.columns.bought}</th>
                <th className="px-4 py-2.5 text-right font-medium">{tu.columns.used}</th>
                <th className="px-4 py-2.5 text-right font-medium">{tu.columns.diff}</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => {
                const diff = signedMilli(row.diffMilli);
                const tone =
                  row.usedMilli === 0 || row.boughtMilli === 0
                    ? "text-adm-muted"
                    : row.diffMilli < 0
                      ? "text-adm-caution"
                      : "text-adm-text";
                return (
                  <tr key={row.ingredientId} className="adm-row">
                    <td data-cell="lead" className="px-4 py-3">
                      <Link href={`/ingredients/${row.ingredientId}`} className="font-semibold text-adm-text hover:underline">
                        {localized(row, "name", locale)}
                      </Link>
                      {row.otherUnits && <span className="adm-caption block">{tu.otherUnits}</span>}
                    </td>
                    <td data-label={tu.columns.bought} className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {formatQuantity(row.boughtMilli, locale)} {unit(row.unit)}
                      {row.boughtAmount > 0 && <span className="adm-caption block">{sum(row.boughtAmount)}</span>}
                    </td>
                    <td data-label={tu.columns.used} className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {formatQuantity(row.usedMilli, locale)} {unit(row.unit)}
                    </td>
                    <td data-label={tu.columns.diff} className={`whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums ${tone}`}>
                      {diff.sign}
                      {formatQuantity(diff.abs, locale)} {unit(row.unit)}
                      <span className="adm-caption block font-normal">
                        {row.diffMilli > 0 ? tu.moreBought : row.diffMilli < 0 ? tu.moreUsed : tu.even}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}

/**
 * Which days of the period are read from the daily record and which are calculated live, run by run (the function's
 * recorded_ranges and live_ranges), each live run with its reason: the record had not begun, the month is closed, or the
 * day is not stored yet (usually today).
 */
function RecordMark({ usage, locale }: { usage: IngredientUsage; locale: Locale }) {
  const tu = getAdminDictionary(locale).usage;
  const day = (d: string) => formatEntryDay(d, locale);
  const ranges = (list: { from: string; to: string }[]) =>
    list.map((range) => tu.dayRange(day(range.from), day(range.to))).join(", ");
  return (
    <>
      {usage.recordedRanges.length > 0 && (
        <span className="mt-1 block" data-testid="usage-recorded">
          <Badge tone="positive" className="align-middle">
            {tu.recordedBadge}
          </Badge>{" "}
          {tu.recorded(ranges(usage.recordedRanges))}
        </span>
      )}
      {USAGE_LIVE_REASONS.map((reason) => {
        const runs = usage.liveRanges.filter((range) => range.reason === reason);
        if (runs.length === 0) return null;
        return (
          <span key={reason} className="mt-1 block" data-testid="usage-live" data-reason={reason}>
            <Badge tone="caution" className="align-middle">
              {tu.liveBadge}
            </Badge>{" "}
            {tu.live[reason](ranges(runs))}
          </span>
        );
      })}
    </>
  );
}
