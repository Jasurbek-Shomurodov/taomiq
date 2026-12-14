import { CalendarCheck, HandCoins, Lock, NotebookPen, Receipt, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getAdminDictionary, type AdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { requireOwner } from "@/lib/admin/auth";
import {
  growth,
  payback,
  yearSummary,
  type FinanceTotals,
  type CloseMonth,
  type Growth,
  type InvestorTotal,
  type MonthCashflow,
  type Payback,
  type YearMonth,
  type YearSummary,
} from "@/lib/admin/finance/math";
import { catchUpCostDays } from "@/lib/admin/finance/cost-days";
import {
  foodCostTotal,
  loadFoodCost,
  loadFoodCostMonths,
  monthCoverage,
  shareOfRevenue,
  type FoodCostMonth,
  type FoodCostPeriod,
} from "@/lib/admin/finance/food-cost";
import { formatEntryDay, formatMonth, formatMonthShort, shiftMonth } from "@/lib/admin/finance/month";
import { loadCloseOverview, loadInvestorTotals, loadMonthlyCashflow, loadTotals } from "@/lib/admin/finance/queries";
import { Badge } from "../../../kit/Badge";
import { addDays, tashkentDay } from "@/lib/admin/stats";
import type { ChartBar } from "../../../kit/BarChart";
import { BeforeHydration } from "../../../kit/BeforeHydration";
import { ChangeBadge } from "../../../kit/ChangeBadge";
import { EmptyState } from "../../../kit/EmptyState";
import { Notice } from "../../../kit/Notice";
import { PageIntro } from "../../../kit/PageIntro";
import { Panel } from "../../../kit/Panel";
import { ProgressRow } from "../../../kit/ProgressRow";
import { SignedBarChart } from "../../../kit/SignedBarChart";
import { StatTile } from "../../../kit/StatTile";
import { FinanceTabs } from "../FinanceTabs";
import { MoneyFlowPanel, RecordsPanel, YearPanelSkeleton } from "./YearPanels";
import { DASH, Help, Indicator, Labeled, Money, pct, resultClass, resultTone, signedPct, sumText } from "../figures";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireOwner();
  const t = getAdminDictionary(staff.locale).finance;
  return { title: `${t.tabs.year} · ${t.title}` };
}

const MONTHS = 12;

async function settle<T>(what: string, load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    console.error(`finance year: ${what} failed`, error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Finance → Year (docs/plans/finance-investor-payroll.md, slice 2): the investor view first (all-time payback and the
 * money per investor), then the last 12 months: totals, growth, the result of each month as a chart and as a
 * statement with a total row. Months before the first one with anything in it are left out. The 12 months and the
 * all-time totals load together and the page needs both; the per-investor sums load after (they need the first
 * investment day) and fail on their own, with a notice inside the investor panel.
 */
export default async function FinanceYearPage() {
  const { supabase, staff } = await requireOwner();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const f = t.finance;
  // Read the clock only after the session (a request-time read).
  const today = tashkentDay(new Date())!;
  const currentMonthStart = `${today.slice(0, 7)}-01`;

  // The 12 months can span two calendar years; the record's food cost is read per calendar year.
  const firstWindowMonth = shiftMonth(today.slice(0, 7), -(MONTHS - 1));
  const foodYears = [Number(firstWindowMonth.slice(0, 4)), Number(today.slice(0, 4))];

  const [rows, totals, overview, food] = await Promise.all([
    settle("cashflow", () => loadMonthlyCashflow(supabase, MONTHS)),
    settle("totals", () => loadTotals(supabase)),
    // The official (closed) results: their own card, which says so when this read fails.
    settle("closes", () => loadCloseOverview(supabase)),
    // The food cost of each month from the daily record (docs/plans/cost-history.md, slice 3), after the catch-up has
    // stored any finished day the nightly run missed. A failure leaves its columns as "—" with a notice. The running
    // month is also read up to yesterday: its share of revenue then sets the food cost of the finished days against the
    // revenue of the same days (the year function's revenue runs to the month's end, today included).
    settle("food cost", async () => {
      await catchUpCostDays();
      const yesterday = addDays(today, -1);
      const [byMonth, running] = await Promise.all([
        loadFoodCostMonths(supabase, foodYears),
        yesterday >= currentMonthStart ? loadFoodCost(supabase, currentMonthStart, yesterday) : Promise.resolve(null),
      ]);
      return { ...byMonth, running, today };
    }),
  ]);
  const investors =
    totals && totals.investor_support > 0 && totals.first_investment_day
      ? await settle("investors", () => loadInvestorTotals(supabase, totals.first_investment_day!, today))
      : [];

  const firstKey = rows?.[0]?.month_start.slice(0, 7) ?? today.slice(0, 7);
  const lastKey = rows?.at(-1)?.month_start.slice(0, 7) ?? today.slice(0, 7);

  return (
    <div className="adm-page">
      <BeforeHydration>
        <FinanceTabs locale={locale} />
      </BeforeHydration>

      <PageIntro className="adm-caption">
        {f.year.lead(`${formatMonth(firstKey, locale)} — ${formatMonth(lastKey, locale)}`)}
      </PageIntro>

      {!rows || !totals ? (
        <Notice tone="negative" retry={{ href: "/finance/year", label: t.common.retry }}>
          {f.year.loadFailed}
        </Notice>
      ) : (
        <>
          <YearBody
            rows={rows}
            totals={totals}
            investors={investors}
            food={food}
            currentMonthStart={currentMonthStart}
            locale={locale}
            t={t}
          />
          {/* Slice 8: the 12 months' money flow and the records of the whole history, each loading on its own. */}
          <Suspense fallback={<YearPanelSkeleton tall />}>
            <MoneyFlowPanel from={`${shiftMonth(today.slice(0, 7), -(MONTHS - 1))}-01`} to={today} locale={locale} />
          </Suspense>
          <Suspense fallback={<YearPanelSkeleton />}>
            <RecordsPanel locale={locale} />
          </Suspense>
          <OfficialResults
            closed={overview ? overview.months.filter((month) => month.closed && month.month_start >= (rows[0]?.month_start ?? "")) : null}
            locale={locale}
            t={t}
          />
        </>
      )}
    </div>
  );
}

/**
 * The closed months of the 12-month window with their frozen official result (salary counted as earned) and the
 * total, next to the cash view above (salary counted when paid). `closed` is null when the read failed.
 */
function OfficialResults({ closed, locale, t }: { closed: CloseMonth[] | null; locale: Locale; t: AdminDictionary }) {
  const y = t.finance.year;
  const total = (closed ?? []).reduce((sum, month) => sum + (month.closed?.result ?? 0), 0);
  return (
    <Panel
      flush
      title={<Labeled topic="officialResults" locale={locale}>{y.officialTitle}</Labeled>}
      description={y.officialLead}
      actions={
        <Link href="/finance/close" className="adm-btn adm-btn-outline adm-btn-sm">
          {y.toClose}
        </Link>
      }
    >
      {closed === null ? (
        <div className="p-4 sm:p-5">
          <Notice tone="negative" retry={{ href: "/finance/year", label: t.common.retry }}>
            {y.officialFailed}
          </Notice>
        </div>
      ) : closed.length === 0 ? (
        <EmptyState icon={Lock}>{y.officialEmpty}</EmptyState>
      ) : (
        <ul>
          {closed.map((month) => (
            <li key={month.month_start} className="adm-row flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
              <span className="flex min-w-0 flex-wrap items-center gap-2 font-medium text-adm-text">
                {formatMonth(month.month_start.slice(0, 7), locale)}
                {month.drift !== null && month.drift !== 0 && <Badge tone="caution">{y.officialDrift}</Badge>}
              </span>
              <span
                className={`shrink-0 whitespace-nowrap font-semibold tabular-nums ${resultClass(month.closed?.result ?? 0)}`}
              >
                {sumText(month.closed?.result ?? 0, t)}
              </span>
            </li>
          ))}
          <li className="adm-row flex items-center justify-between gap-3 bg-adm-surface-muted px-4 py-3 font-semibold sm:px-5">
            <span className="text-adm-text">{y.officialTotal(closed.length)}</span>
            <span className={`shrink-0 whitespace-nowrap tabular-nums ${resultClass(total)}`}>{sumText(total, t)}</span>
          </li>
        </ul>
      )}
    </Panel>
  );
}

type FoodCost = {
  firstRecordDay: string | null;
  months: Map<string, FoodCostMonth>;
  /** The running month up to yesterday; null on its first day. */
  running: FoodCostPeriod | null;
  today: string;
};

function YearBody({
  rows,
  totals,
  investors,
  food,
  currentMonthStart,
  locale,
  t,
}: {
  rows: MonthCashflow[];
  totals: FinanceTotals;
  /** Null when the per-investor read failed. */
  investors: InvestorTotal[] | null;
  /** The record's food cost by "YYYY-MM"; null when the read failed. */
  food: FoodCost | null;
  currentMonthStart: string;
  locale: Locale;
  t: AdminDictionary;
}) {
  const f = t.finance;
  const year = yearSummary(rows, currentMonthStart);
  const back = payback(totals, rows, currentMonthStart);
  const trend = growth(rows, currentMonthStart, totals.first_order_day);

  return (
    <>
      <InvestorPanel back={back} investors={investors} locale={locale} t={t} />

      {year.months.length === 0 ? (
        <Panel>
          <EmptyState
            icon={NotebookPen}
            action={
              <Link href="/finance/records" className="adm-btn adm-btn-primary">
                {f.toRecords}
              </Link>
            }
          >
            {f.year.empty}
          </EmptyState>
        </Panel>
      ) : (
        <>
          <YearTiles year={year} locale={locale} t={t} />
          <GrowthPanel trend={trend} locale={locale} t={t} />
          <ResultChart months={year.months} locale={locale} t={t} />
          <Statement year={year} food={food} locale={locale} t={t} />
        </>
      )}
    </>
  );
}

function InvestorPanel({
  back,
  investors,
  locale,
  t,
}: {
  back: Payback;
  investors: InvestorTotal[] | null;
  locale: Locale;
  t: AdminDictionary;
}) {
  const f = t.finance;
  const y = f.year;

  if (back.invested === 0) {
    return (
      <Panel title={y.investorTitle}>
        <EmptyState
          icon={HandCoins}
          action={
            <Link href="/finance/records" className="adm-btn adm-btn-outline">
              {y.addInvestor}
            </Link>
          }
        >
          {y.noInvestor}
        </EmptyState>
      </Panel>
    );
  }

  const earned = Math.max(0, back.generated);
  const monthsLeft =
    back.monthsLeft === 0 ? y.paidOff : back.monthsLeft === null ? DASH : y.monthsLeftValue(back.monthsLeft);

  return (
    <Panel title={y.investorTitle} description={y.investorLead}>
      <dl className="grid gap-x-6 gap-y-5 [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]">
        <Indicator
          topic="invested"
          label={y.invested}
          value={sumText(back.invested, t)}
          valueClass="text-adm-info"
          locale={locale}
        />
        <Indicator
          topic="generated"
          label={y.generated}
          value={sumText(back.generated, t)}
          valueClass={resultClass(back.generated)}
          locale={locale}
        />
        <Indicator
          topic="paidBack"
          label={y.paidBack}
          value={pct(back.paidBackPct, locale)}
          hint={y.paidBackOf(sumText(earned, t), sumText(back.invested, t))}
          locale={locale}
        />
        <Indicator
          topic="pace"
          label={y.pace}
          value={back.monthlyPace === null ? DASH : sumText(back.monthlyPace, t)}
          valueClass={resultClass(back.monthlyPace)}
          hint={back.monthlyPace === null ? y.noPace : y.paceHint(back.paceMonths)}
          locale={locale}
        />
        <Indicator
          topic="monthsLeft"
          label={y.monthsLeft}
          value={monthsLeft}
          valueClass={back.monthsLeft === 0 ? "text-adm-positive" : ""}
          hint={
            back.remaining > 0
              ? back.monthsLeft === null
                ? y.notPaying
                : y.remaining(sumText(back.remaining, t))
              : undefined
          }
          locale={locale}
        />
      </dl>

      {/* Payback as a bar: the share of the money invested that the business has earned back. */}
      <div className="mt-5">
        <span
          role="img"
          aria-label={`${y.paidBack}: ${pct(back.paidBackPct, locale)}`}
          className="block h-3 overflow-hidden rounded-full bg-adm-surface-muted"
        >
          <span
            className="block h-full rounded-full bg-adm-positive"
            style={{ width: `${Math.min(Math.max(back.paidBackPct ?? 0, 0), 100)}%` }}
          />
        </span>
      </div>

      <div className="mt-6 grid gap-4 border-t border-adm-border pt-5">
        <h3 className="adm-heading text-base">{y.investors}</h3>
        {investors === null ? (
          <Notice tone="negative" retry={{ href: "/finance/year", label: t.common.retry }}>
            {y.investorsFailed}
          </Notice>
        ) : (
          investors.map((investor) => {
            const share = back.invested > 0 ? investor.amount / back.invested : 0;
            return (
              <ProgressRow
                key={investor.name}
                tone="info"
                label={<span data-ph-mask>{investor.name || f.records.noName}</span>}
                value={sumText(investor.amount, t)}
                share={share}
                detail={<span>{y.investorShare(pct(share * 100, locale))}</span>}
              />
            );
          })
        )}
      </div>
    </Panel>
  );
}

function YearTiles({ year, locale, t }: { year: YearSummary; locale: Locale; t: AdminDictionary }) {
  const f = t.finance;
  const y = f.year;
  const { totals } = year;
  const monthName = (month: YearMonth) => formatMonth(month.month_start.slice(0, 7), locale);

  return (
    <div className="adm-stat-grid">
      <StatTile
        label={<Labeled topic="revenue" locale={locale}>{y.revenue}</Labeled>}
        value={<Money value={totals.revenue} t={t} />}
        icon={Wallet}
        footer={<span>{y.ordersLine(totals.order_count)}</span>}
      />
      <StatTile
        label={<Labeled topic="spent" locale={locale}>{y.spent}</Labeled>}
        value={<Money value={totals.spent} t={t} />}
        icon={Receipt}
        footer={totals.other_income > 0 ? <span>{`${f.month.otherIncome}: ${sumText(totals.other_income, t)}`}</span> : undefined}
      />
      <StatTile
        label={<Labeled topic="result" locale={locale}>{y.result}</Labeled>}
        value={<Money value={totals.result} t={t} className={resultClass(totals.result)} />}
        icon={totals.result < 0 ? TrendingDown : TrendingUp}
        tone={resultTone(totals.result)}
        footer={
          <>
            <span>{y.marginLine(pct(totals.marginPct, locale))}</span>
            {totals.investor_support > 0 && (
              <span className="text-adm-info">{y.investorLine(sumText(totals.investor_support, t))}</span>
            )}
          </>
        }
      />
      <StatTile
        label={y.profitable}
        value={year.completedMonths > 0 ? y.profitableValue(year.profitableMonths, year.completedMonths) : DASH}
        icon={CalendarCheck}
        footer={
          year.best && year.worst ? (
            <span className="grid gap-0.5">
              <span>{y.best(monthName(year.best), sumText(year.best.result, t))}</span>
              {year.worst !== year.best && <span>{y.worst(monthName(year.worst), sumText(year.worst.result, t))}</span>}
            </span>
          ) : undefined
        }
      />
    </div>
  );
}

function GrowthPanel({ trend, locale, t }: { trend: Growth; locale: Locale; t: AdminDictionary }) {
  const y = t.finance.year;
  const month = (start: string | null) => (start ? formatMonth(start.slice(0, 7), locale) : DASH);
  return (
    <Panel title={<Labeled topic="growth" locale={locale}>{y.growth}</Labeled>}>
      <dl className="grid gap-x-6 gap-y-5 [grid-template-columns:repeat(auto-fit,minmax(12rem,1fr))]">
        <Indicator
          topic="avgPerDay"
          label={y.perDay(month(trend.latest))}
          value={trend.latestPerDay === null ? DASH : sumText(trend.latestPerDay, t)}
          hint={
            trend.vsPreviousPct !== null ? (
              <>
                <ChangeBadge change={trend.vsPreviousPct} locale={locale} />
                <span>{y.vsPrevious}</span>
              </>
            ) : undefined
          }
          locale={locale}
        />
        <Indicator
          topic="growth"
          label={y.threeMonths}
          value={signedPct(trend.vsThreeBackPct, locale)}
          valueClass={resultClass(trend.vsThreeBackPct)}
          hint={trend.threeBack ? y.threeMonthsHint(month(trend.latest), month(trend.threeBack)) : undefined}
          locale={locale}
        />
        <Indicator
          topic="growth"
          label={y.avgGrowth}
          value={signedPct(trend.avgMonthlyPct, locale)}
          valueClass={resultClass(trend.avgMonthlyPct)}
          hint={trend.avgMonthlyPct === null ? y.noGrowth : y.avgGrowthHint(trend.avgMonths)}
          locale={locale}
        />
      </dl>
    </Panel>
  );
}

function ResultChart({ months, locale, t }: { months: YearMonth[]; locale: Locale; t: AdminDictionary }) {
  const y = t.finance.year;
  const last = months.length - 1;
  const bars: ChartBar[] = months.map((month, i) => {
    const key = month.month_start.slice(0, 7);
    return {
      key,
      value: month.result,
      display: sumText(month.result, t),
      label: month.isCurrent ? `${formatMonth(key, locale)}, ${y.soFar}` : formatMonth(key, locale),
      // The current month and every second month back from it: twelve short names do not fit a phone.
      axis: (last - i) % 2 === 0 ? formatMonthShort(key, locale) : undefined,
      current: month.isCurrent,
    };
  });
  return (
    <Panel title={<Labeled topic="result" locale={locale}>{y.chartTitle}</Labeled>} description={y.chartLead}>
      <SignedBarChart bars={bars} caption={y.chartCaption} headers={[y.chartMonth, t.finance.result]} />
    </Panel>
  );
}

/** The record's food cost of a month (or of the total) as two cells: the amount and the share of revenue, each with
 * the reason when it is "—" or partial. Never 0 for unknown. */
type FoodCells = { value: string; note: string | null; share: string; shareNote: string | null };

const NO_FOOD: FoodCells = { value: DASH, note: null, share: DASH, shareNote: null };

/**
 * A month's food cost and the money it is compared with. The share is given only when every finished day of the month
 * is recorded (revenue covers every day) and every ration was costed; the running month's share uses its revenue up
 * to yesterday. `shareBasis` is what the share was computed from, for the window total.
 */
function monthFood(
  month: FoodCostMonth | undefined,
  food: FoodCost,
  locale: Locale,
  t: AdminDictionary,
): { cells: FoodCells; shareBasis: { foodCost: number; revenue: number } | null } {
  const y = t.finance.year.food;
  if (!month) return { cells: NO_FOOD, shareBasis: null };
  const cover = monthCoverage(month, food.today, food.firstRecordDay);
  if (month.recordedDays === 0) {
    const note =
      cover.finishedDays === 0
        ? y.notFinished
        : cover.beforeHistory > 0 && cover.unrecorded === 0
          ? y.beforeHistory
          : cover.unrecorded > 0 && cover.monthClosed === cover.unrecorded && cover.beforeHistory === 0
            ? y.monthClosed
            : y.notRecorded;
    return { cells: { ...NO_FOOD, note }, shareBasis: null };
  }
  if (month.foodCost === null) return { cells: { ...NO_FOOD, note: y.notCosted }, shareBasis: null };
  const notes = [
    month.partial ? y.partial(month.rationsCosted, month.rations) : null,
    cover.finishedDays > month.recordedDays ? y.someDays(month.recordedDays, cover.finishedDays) : null,
  ].filter((note): note is string => note !== null);
  const value = sumText(month.foodCost, t);
  const note = notes.length > 0 ? notes.join("; ") : null;
  if (month.partial) return { cells: { value, note, share: DASH, shareNote: y.sharePartial }, shareBasis: null };
  if (!cover.complete) return { cells: { value, note, share: DASH, shareNote: y.shareDays }, shareBasis: null };
  // The running month: the same finished days on both sides.
  const isRunning = food.today.slice(0, 7) === month.monthStart.slice(0, 7);
  const revenue = isRunning ? (food.running?.revenue ?? 0) : month.revenue;
  const foodCost = isRunning ? (food.running?.foodCost ?? null) : month.foodCost;
  const share = foodCost === null ? null : shareOfRevenue(foodCost, revenue);
  if (share === null || foodCost === null) {
    return { cells: { value, note, share: DASH, shareNote: revenue === 0 ? y.noRevenue : y.notCosted }, shareBasis: null };
  }
  return {
    cells: { value, note, share: pct(share, locale), shareNote: isRunning ? y.shareToYesterday : null },
    shareBasis: { foodCost, revenue },
  };
}

/**
 * The window's total: the food cost of every recorded day (with how many finished days that is), and a share of
 * revenue over the fully recorded months only (the others would set part of a month's food cost against all of its
 * revenue), saying how many months that is.
 */
function totalFoodCells(
  months: FoodCostMonth[],
  bases: ({ foodCost: number; revenue: number } | null)[],
  food: FoodCost,
  locale: Locale,
  t: AdminDictionary,
): FoodCells {
  const y = t.finance.year.food;
  const total = foodCostTotal(months);
  if (total.foodCost === null) {
    return { ...NO_FOOD, note: total.recordedDays === 0 ? y.notRecorded : y.notCosted };
  }
  const finished = months.reduce((sum, m) => sum + monthCoverage(m, food.today, food.firstRecordDay).finishedDays, 0);
  const notes = [
    total.partial ? y.partial(total.rationsCosted, total.rations) : null,
    finished > total.recordedDays ? y.someDays(total.recordedDays, finished) : null,
  ].filter((note): note is string => note !== null);
  const full = bases.filter((basis): basis is { foodCost: number; revenue: number } => basis !== null);
  const share =
    full.length === 0
      ? null
      : shareOfRevenue(
          full.reduce((sum, b) => sum + b.foodCost, 0),
          full.reduce((sum, b) => sum + b.revenue, 0),
        );
  return {
    value: sumText(total.foodCost, t),
    note: notes.length > 0 ? notes.join("; ") : null,
    share: pct(share, locale),
    shareNote:
      full.length === 0 ? y.shareNoMonth : full.length === months.length ? null : y.shareMonths(full.length, months.length),
  };
}

function Statement({
  year,
  food,
  locale,
  t,
}: {
  year: YearSummary;
  food: FoodCost | null;
  locale: Locale;
  t: AdminDictionary;
}) {
  const y = t.finance.year;
  const c = y.columns;
  const name = (month: YearMonth) => formatMonth(month.month_start.slice(0, 7), locale);
  const { totals } = year;
  // Nine columns of money: the cells sit 12 px apart inside the table (16 px at its two edges, on the panel's own
  // lines). The table is drawn in a panel of 76 rem and more, where it fits without scrolling
  // (docs/plans/admin-ux-pass.md, A7; from 66 rem, the panel of a 1440 px window, until the text grew a pixel and
  // became Inter in slices 6 and 8: that window now gets the stacked months).
  const cell = "px-3 first:pl-4 last:pr-4 sm:first:pl-5 sm:last:pr-5";
  const num = `whitespace-nowrap ${cell} py-3 text-right tabular-nums`;
  // The food cost cell carries its reasons under the amount: those wrap, so the wide table still fits.
  const foodNum = `min-w-40 ${cell} py-3 text-right tabular-nums`;
  const monthOf = (month: YearMonth) => food?.months.get(month.month_start.slice(0, 7));
  const byMonth = new Map(
    year.months.map((month) => [month.month_start, food ? monthFood(monthOf(month), food, locale, t) : null] as const),
  );
  const cells = (month: YearMonth) => byMonth.get(month.month_start)?.cells ?? NO_FOOD;
  const shown = year.months.filter((month) => monthOf(month) !== undefined);
  const totalCells: FoodCells = food
    ? totalFoodCells(
        shown.map((month) => monthOf(month)!),
        shown.map((month) => byMonth.get(month.month_start)?.shareBasis ?? null),
        food,
        locale,
        t,
      )
    : NO_FOOD;

  return (
    <Panel flush className="@container" title={y.statement} actions={<Help topic="statement" locale={locale} />}>
      {!food && (
        <div className="px-4 pt-4 sm:px-5">
          <Notice tone="negative" retry={{ href: "/finance/year", label: t.common.retry }}>
            {y.food.loadFailed}
          </Notice>
        </div>
      )}
      {/* Narrow (phones, tablets, a laptop up to 1440 px): one stacked block per month, the total last. */}
      <ul className="@min-[76rem]:hidden">
        {year.months.map((month) => (
          <li key={month.month_start} className="adm-row grid gap-2 px-4 py-3 sm:px-5" data-testid="statement-month" data-month={month.month_start.slice(0, 7)}>
            <StatementCard
              title={name(month)}
              note={month.isCurrent ? y.soFar : null}
              figures={month}
              food={cells(month)}
              locale={locale}
              t={t}
            />
          </li>
        ))}
        <li className="adm-row grid gap-2 bg-adm-surface-muted px-4 py-3 sm:px-5">
          <StatementCard title={y.total} note={null} figures={totals} food={totalCells} locale={locale} t={t} strong />
        </li>
      </ul>

      {/* Wide (a panel of 76rem and more, where its nine columns fit): the table. The scroller is only a safety net
          for a year of much larger figures. */}
      <div className="hidden overflow-x-auto @min-[76rem]:block">
        <table className="w-full text-left text-sm">
          <thead className="adm-table-head">
            <tr>
              <th scope="col" className={`${cell} py-2.5 font-medium`}>
                {c.month}
              </th>
              <th scope="col" className={`${cell} py-2.5 text-right font-medium`}>
                {c.revenue}
              </th>
              <th scope="col" className={`${cell} py-2.5 text-right font-medium`}>
                {c.otherIncome}
              </th>
              <th scope="col" className={`${cell} py-2.5 text-right font-medium`}>
                {c.spent}
              </th>
              <th scope="col" className={`${cell} py-2.5 text-right font-medium`}>
                {c.salaries}
              </th>
              <th scope="col" className={`${cell} py-2.5 text-right font-medium`}>
                {c.result}
              </th>
              <th scope="col" className={`${cell} py-2.5 text-right font-medium`}>
                {c.margin}
              </th>
              <th scope="col" className={`${cell} py-2.5 text-right font-medium`}>
                {c.investor}
              </th>
              <th scope="col" className={`${cell} py-2.5 text-right font-medium`}>
                {c.foodCost}
              </th>
            </tr>
          </thead>
          <tbody>
            {year.months.map((month) => {
              const food = cells(month);
              return (
                <tr
                  key={month.month_start}
                  className="adm-row"
                  data-testid="statement-month"
                  data-month={month.month_start.slice(0, 7)}
                >
                  <th scope="row" className={`${cell} py-3 font-medium text-adm-text`}>
                    {name(month)}
                    {month.isCurrent && <span className="block text-[16px] font-normal text-adm-muted">{y.soFar}</span>}
                  </th>
                  <td className={num}>{sumText(month.revenue, t)}</td>
                  <td className={num}>{sumText(month.other_income, t)}</td>
                  <td className={num}>{sumText(month.spent, t)}</td>
                  <td className={`${num} ${month.salaries > 0 ? "" : "text-adm-muted"}`}>{sumText(month.salaries, t)}</td>
                  <td className={`${num} font-semibold ${resultClass(month.result)}`}>{sumText(month.result, t)}</td>
                  <td className={num}>{pct(month.marginPct, locale)}</td>
                  <td className={`${num} ${month.investor_support > 0 ? "text-adm-info" : "text-adm-muted"}`}>
                    {sumText(month.investor_support, t)}
                  </td>
                  <td className={foodNum}>
                    <FoodCell cells={food} t={t} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="adm-row bg-adm-surface-muted font-semibold">
              <th scope="row" className={`${cell} py-3 text-adm-text`}>
                {y.total}
              </th>
              <td className={num}>{sumText(totals.revenue, t)}</td>
              <td className={num}>{sumText(totals.other_income, t)}</td>
              <td className={num}>{sumText(totals.spent, t)}</td>
              <td className={`${num} ${totals.salaries > 0 ? "" : "text-adm-muted"}`}>{sumText(totals.salaries, t)}</td>
              <td className={`${num} ${resultClass(totals.result)}`}>{sumText(totals.result, t)}</td>
              <td className={num}>{pct(totals.marginPct, locale)}</td>
              <td className={`${num} ${totals.investor_support > 0 ? "text-adm-info" : "text-adm-muted"}`}>
                {sumText(totals.investor_support, t)}
              </td>
              <td className={foodNum}>
                <FoodCell cells={totalCells} t={t} />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="adm-caption border-t border-adm-border px-4 py-3 sm:px-5">
        {y.food.basis}
        {food?.firstRecordDay ? ` ${y.food.startsOn(formatEntryDay(food.firstRecordDay, locale))}` : ""}
      </p>
    </Panel>
  );
}

/**
 * The table's food cost cell: the amount, its share of revenue under it (one column, so the wide table still fits), and
 * the reason for a "—" or a partial figure.
 */
function FoodCell({ cells, t }: { cells: FoodCells; t: AdminDictionary }) {
  const c = t.finance.year.columns;
  const line = "block text-[15px] font-normal text-adm-muted";
  return (
    <>
      <span className="whitespace-nowrap">{cells.value}</span>
      {cells.note && <span className={line}>{cells.note}</span>}
      <span className={line} data-testid="statement-food-share">
        {`${c.foodShare}: ${cells.share}`}
        {cells.shareNote && ` (${cells.shareNote})`}
      </span>
    </>
  );
}

function StatementCard({
  title,
  note,
  figures,
  food,
  locale,
  t,
  strong = false,
}: {
  title: string;
  note: string | null;
  figures: {
    revenue: number;
    other_income: number;
    spent: number;
    salaries: number;
    result: number;
    marginPct: number | null;
    investor_support: number;
  };
  food: FoodCells;
  locale: Locale;
  t: AdminDictionary;
  strong?: boolean;
}) {
  const c = t.finance.year.columns;
  const line = (label: string, value: string, className = "", hint: string | null = null, testId?: string) => (
    <div className="flex items-baseline justify-between gap-3" data-testid={testId}>
      <dt className="text-adm-muted">{label}</dt>
      <dd className={`text-right tabular-nums ${className}`}>
        <span className="whitespace-nowrap">{value}</span>
        {hint && <span className="block text-[15px] font-normal text-adm-muted">{hint}</span>}
      </dd>
    </div>
  );
  return (
    <>
      <p className={`${strong ? "font-semibold" : "font-medium"} text-adm-text`}>
        {title}
        {note && <span className="ml-1.5 text-[16px] font-normal text-adm-muted">{note}</span>}
      </p>
      <dl className="grid gap-1 text-[16px]">
        {line(c.revenue, sumText(figures.revenue, t))}
        {figures.other_income > 0 && line(c.otherIncome, sumText(figures.other_income, t))}
        {line(c.spent, sumText(figures.spent, t))}
        {figures.salaries > 0 && line(c.salaries, sumText(figures.salaries, t), "text-adm-muted")}
        {line(c.result, sumText(figures.result, t), `font-semibold ${resultClass(figures.result)}`)}
        {line(c.margin, pct(figures.marginPct, locale))}
        {figures.investor_support > 0 && line(c.investor, sumText(figures.investor_support, t), "text-adm-info")}
        {line(c.foodCost, food.value, "", food.note)}
        {line(c.foodShare, food.share, "", food.shareNote, "statement-food-share")}
      </dl>
    </>
  );
}
