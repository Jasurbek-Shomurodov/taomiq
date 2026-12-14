import { CalendarCheck, ChartColumn, Inbox, ShoppingBag, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { RollingNumber } from "@/components/motion/RollingNumber";
import { getAdminDictionary } from "@/i18n/admin";
import { formatSum, htmlLang, type Locale } from "@/i18n/config";
import { ORDER_STATUSES } from "@/lib/admin/orders";
import {
  STATS_ROW_CAP,
  loadOrderStats,
  percentChange,
  type OrderStats,
  type OrdersSummary,
  type Tally,
} from "@/lib/admin/stats";
import { Badge } from "../kit/Badge";
import { BarChart, type ChartBar } from "../kit/BarChart";
import { ChangeBadge, formatPercent } from "../kit/ChangeBadge";
import { EmptyState } from "../kit/EmptyState";
import { Notice } from "../kit/Notice";
import { Panel } from "../kit/Panel";
import { ProgressRow, TONE_FILL } from "../kit/ProgressRow";
import { Segmented } from "../kit/Segmented";
import { StatTile } from "../kit/StatTile";
import { ORDER_STATUS_TONES } from "./orders/StatusBadge";
import { formatDayMonth } from "@/lib/dates";

export type ChartMode = "orders" | "value";

const DASH = "—";

/** "YYYY-MM-DD" as a Date at UTC midnight, formatted in UTC: the calendar day as written, in any server zone. */
function dayDate(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/**
 * The owner's order figures: KPI tiles, the 30-day chart, status, program and source breakdowns. Rendered for owners
 * only (the loader returns null for anyone else). A failed count prints "—" in its tile; a failed row read replaces
 * the chart and breakdowns with one notice and leaves the rest of the overview alone.
 *
 * Laid out as Zar Kebab's dashboard (docs/plans/warm-wide-motion.md, slice 4): a row of four KPI tiles from an 80 rem
 * window (two on a phone or a tablet), then the chart panel with its figures of the 30 days beside `side` (the payment
 * methods, streamed on their own), then the breakdowns. Rows rise in one after another on first paint.
 */
export async function OrdersOverview({ locale, chart, side }: { locale: Locale; chart: ChartMode; side?: ReactNode }) {
  const stats = await loadOrderStats();
  if (!stats) return null;
  return <OrdersOverviewView stats={stats} locale={locale} chart={chart} side={side} />;
}

/** The figures as markup, from already-loaded stats (no data access). */
export function OrdersOverviewView({
  stats,
  locale,
  chart,
  side,
}: {
  stats: OrderStats;
  locale: Locale;
  chart: ChartMode;
  side?: ReactNode;
}) {
  const t = getAdminDictionary(locale);
  const { summary } = stats;
  const sum = (value: number) => `${formatSum(value)} ${t.common.currency}`;
  // Today so far is compared with yesterday up to the same time of day, never with the whole of yesterday.
  const yesterday = (text: string) => <span>{t.home.yesterdaySoFar(text)}</span>;
  const selfHref = chart === "value" ? "/?chart=value" : "/";

  return (
    <>
      {!summary && (
        <Notice tone="negative" retry={{ href: selfHref, label: t.common.retry }}>
          {t.home.ordersFailed}
        </Notice>
      )}
      {stats.partial && <Notice tone="caution">{t.home.partial(formatSum(STATS_ROW_CAP))}</Notice>}

      <div className="adm-stat-grid adm-kpi-grid">
        <StatTile
          label={t.home.newOrders}
          numeric={{ value: stats.waiting }}
          icon={Inbox}
          href="/orders?status=new"
          tone={(stats.waiting ?? 0) > 0 ? "warm" : "accent"}
          footer={
            (stats.waiting ?? 0) > 0 ? (
              <span className="font-medium text-adm-warm-ink">{t.home.waitingHint}</span>
            ) : undefined
          }
        />
        <StatTile
          label={t.home.ordersToday}
          numeric={{ value: summary ? summary.today.orders : null }}
          icon={ShoppingBag}
          footer={
            <>
              {summary && (
                <ChangeBadge change={percentChange(summary.today.orders, summary.yesterdaySoFar.orders)} locale={locale} />
              )}
              {yesterday(summary ? String(summary.yesterdaySoFar.orders) : DASH)}
            </>
          }
        />
        <StatTile
          label={t.home.valueToday}
          numeric={{ value: summary ? summary.today.value : null, unit: t.common.currency }}
          icon={Wallet}
          footer={
            <>
              {summary && (
                <ChangeBadge change={percentChange(summary.today.value, summary.yesterdaySoFar.value)} locale={locale} />
              )}
              {yesterday(summary ? sum(summary.yesterdaySoFar.value) : DASH)}
            </>
          }
        />
        <StatTile
          label={t.home.activeSubscriptions}
          numeric={{ value: stats.active }}
          icon={CalendarCheck}
          href="/orders?status=active"
          footer={<span>{t.home.paidWaiting(stats.paid === null ? DASH : String(stats.paid))}</span>}
        />
      </div>

      {summary ? (
        <OrderBreakdowns summary={summary} partial={stats.partial} chart={chart} locale={locale} sum={sum} side={side} />
      ) : (
        side
      )}
    </>
  );
}

/**
 * One figure of the 30 days inside the chart panel (Zar Kebab's "today at a glance" tiles): a label, the figure
 * rolling in, and its change against the previous 30 days when there is one to show.
 */
function MiniStat({
  label,
  value,
  unit,
  change,
  locale,
}: {
  label: ReactNode;
  value: number | null;
  unit?: string;
  change?: number | null;
  locale: Locale;
}) {
  const t = getAdminDictionary(locale);
  return (
    <div className="adm-mini-stat">
      <p className="adm-caption">{label}</p>
      <p className="adm-mini-figure">
        <RollingNumber value={value} unit={unit} unitClassName="ml-1 text-[0.6em] font-medium text-adm-muted" />
      </p>
      {change !== undefined && change !== null && (
        <p className="adm-caption flex flex-wrap items-center gap-x-2 gap-y-1">
          <ChangeBadge change={change} locale={locale} />
          <span>{t.home.vsPrevious}</span>
        </p>
      )}
    </div>
  );
}

function OrderBreakdowns({
  summary,
  partial,
  chart,
  locale,
  sum,
  side,
}: {
  summary: OrdersSummary;
  partial: boolean;
  chart: ChartMode;
  locale: Locale;
  sum: (value: number) => string;
  side?: ReactNode;
}) {
  const t = getAdminDictionary(locale);
  const lang = htmlLang[locale];
  const longDay = new Intl.DateTimeFormat(lang, { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
  const pick = (tally: Tally) => (chart === "value" ? tally.value : tally.orders);
  const show = (tally: Tally) => (chart === "value" ? sum(tally.value) : String(tally.orders));
  const last = summary.days.length - 1;

  const bars: ChartBar[] = summary.days.map((day, i) => ({
    key: day.day,
    value: pick(day),
    display: show(day),
    label: day.isToday ? `${t.home.today}, ${longDay.format(dayDate(day.day))}` : longDay.format(dayDate(day.day)),
    // Today and every seventh day back from it.
    axis: (last - i) % 7 === 0 ? formatDayMonth(day.day) : undefined,
    current: day.isToday,
  }));
  const top = Math.max(0, ...bars.map((bar) => bar.value));
  // Like for like: the period so far against the same stretch 30 days earlier (stats.summarizeOrders). A cut at the
  // row cap drops the oldest days first, which are the comparison period: no change then.
  const change = (key: keyof Tally) => (partial ? null : percentChange(summary.period[key], summary.previous[key]));
  // A count is every order placed, a value leaves cancelled orders out: the average is over the orders it counts.
  const counted = summary.period.orders - summary.byStatus.cancelled;
  const average = counted > 0 ? Math.round(summary.period.value / counted) : null;

  const chartPanel = (
    <Panel
      title={t.home.chartTitle}
      className="adm-overview-main"
      actions={
        <Segmented
          label={t.home.chartModes}
          value={chart}
          items={[
            { key: "orders", label: t.home.chartOrders, href: "/" },
            { key: "value", label: t.home.chartValue, href: "/?chart=value" },
          ]}
        />
      }
    >
      {summary.period.orders === 0 ? (
        <EmptyState icon={ChartColumn}>{t.home.noOrders}</EmptyState>
      ) : (
        <>
          <div className="adm-mini-stats motion-stagger">
            <MiniStat label={t.home.chartOrders} value={summary.period.orders} change={change("orders")} locale={locale} />
            <MiniStat
              label={t.home.chartValue}
              value={summary.period.value}
              unit={t.common.currency}
              change={change("value")}
              locale={locale}
            />
            <MiniStat label={t.reports.overview.avgOrder} value={average} unit={t.common.currency} locale={locale} />
          </div>
          <BarChart
            bars={bars}
            caption={t.home.chartCaption}
            headers={[t.home.chartDay, chart === "value" ? t.home.chartValue : t.home.chartOrders]}
            maxLabel={t.home.chartMax(chart === "value" ? sum(top) : String(top))}
          />
        </>
      )}
    </Panel>
  );

  // The chart and the side panel (payment methods) share a row from an 80 rem window, the chart two thirds of it.
  const chartRow = (
    <div className="adm-overview-split motion-stagger">
      {chartPanel}
      {side}
    </div>
  );

  // No orders in the period: the chart panel says so once, without three more empty panels under it.
  if (summary.period.orders === 0) return chartRow;

  const total = summary.period.orders;
  const statuses = ORDER_STATUSES.map((status) => ({ status, count: summary.byStatus[status] }));

  return (
    <>
      {chartRow}

      {/* From a 100 rem window the three breakdowns share one row (docs/plans/admin-ux-pass.md, W1); under it this
          wrapper is not a box at all, so the status panel and the two-column grid sit on the page as before. */}
      <div className="motion-stagger contents min-[100rem]:grid min-[100rem]:grid-cols-3 min-[100rem]:gap-5">
        <Panel className="shrink-0" title={t.home.byStatus} description={t.home.byStatusLead}>
          <div aria-hidden="true" className="adm-fill flex h-3 gap-[2px] overflow-hidden rounded-full bg-adm-surface-muted">
            {statuses
              .filter(({ count }) => count > 0)
              .map(({ status, count }) => (
                <span
                  key={status}
                  className={TONE_FILL[ORDER_STATUS_TONES[status]]}
                  style={{ width: `${(count / total) * 100}%` }}
                />
              ))}
          </div>
          <ul className="mt-4 grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(8.5rem,1fr))]">
            {statuses.map(({ status, count }) => (
              <li key={status} className="grid content-start justify-items-start gap-1">
                <Badge status tone={ORDER_STATUS_TONES[status]}>
                  {t.orders.tabs[status]}
                </Badge>
                <span className="text-xl font-bold leading-tight tracking-display tabular-nums text-adm-text">{count}</span>
                <span className="adm-caption tabular-nums">{formatPercent(count / total, locale)}</span>
              </li>
            ))}
          </ul>
        </Panel>

        <div className="grid shrink-0 gap-5 lg:grid-cols-2 min-[100rem]:contents">
          <Panel title={t.home.byProgram} description={t.home.byProgramLead}>
            <div className="grid gap-4">
              {summary.byProgram.map((row) => (
                <ProgressRow
                  key={row.key}
                  label={
                    <>
                      {row.name}
                      {row.kcal !== null && (
                        <span className="text-adm-muted">
                          {" "}
                          / {row.kcal} {t.common.kcal}
                        </span>
                      )}
                    </>
                  }
                  value={t.home.ordersCount(row.orders)}
                  share={row.share}
                  detail={
                    <>
                      <span>{t.home.share(formatPercent(row.share, locale))}</span>
                      <span className="whitespace-nowrap">{sum(row.value)}</span>
                    </>
                  }
                />
              ))}
            </div>
          </Panel>

          <Panel title={t.home.sources} description={t.home.sourcesLead}>
            <div className="grid gap-4">
              {summary.bySource.map((row) => (
                <ProgressRow
                  key={row.key}
                  tone={row.kind === "source" ? "info" : "neutral"}
                  label={
                    row.kind === "source" ? row.label : row.kind === "direct" ? t.home.direct : t.home.otherSources
                  }
                  value={t.home.ordersCount(row.orders)}
                  share={row.share}
                  detail={
                    <>
                      <span>{t.home.share(formatPercent(row.share, locale))}</span>
                      <span className="whitespace-nowrap">{sum(row.value)}</span>
                    </>
                  }
                />
              ))}
            </div>
          </Panel>
        </div>
      </div>

      <p className="adm-caption">{t.home.valueNote}</p>
    </>
  );
}
