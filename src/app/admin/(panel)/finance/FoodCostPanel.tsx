import { History, NotebookText } from "lucide-react";
import type { ReactNode } from "react";
import { getAdminDictionary, type AdminDictionary } from "@/i18n/admin";
import { formatSum, type Locale } from "@/i18n/config";
import { requireOwner } from "@/lib/admin/auth";
import { catchUpCostDays } from "@/lib/admin/finance/cost-days";
import {
  dayRuns,
  loadFoodCost,
  loadLatestCostDay,
  periodComplete,
  type FoodCostLevel,
  type FoodCostPeriod,
  type LatestCostDay,
} from "@/lib/admin/finance/food-cost";
import { formatEntryDay, type FinanceMonth } from "@/lib/admin/finance/month";
import { loadLockedThrough } from "@/lib/admin/finance/queries";
import { addDays } from "@/lib/admin/stats";
import { Badge, type Tone } from "../../kit/Badge";
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";
import { Skeleton } from "../../kit/Skeleton";
import { DASH, Labeled, pct, resultClass, sumText } from "./figures";
import { RedoCostDayForm } from "./RedoCostDayForm";

/*
 * Finance → Month: the month's food cost from the daily cost record (docs/plans/cost-history.md, slice 3). Owner only.
 * Past figures: each day was costed once, at its own prices, tech cards and menu, and is never recalculated (the ration
 * cost panel below is the live one, at today's prices). Unknown is "—" with its reason, never 0; a partial figure says
 * how many rations it covers; every day without a record is named with its reason, and late and re-recorded days are
 * marked. Food cost is analysis, not a second expense: it never enters the month's spending or result.
 *
 * The share of revenue and bought minus used compare the food cost with money of every day of the period, so they are
 * shown only when every finished day is recorded. The running month is read up to yesterday (today is recorded after
 * it ends), so its revenue and purchases cover the same days as its food cost.
 */

async function settle<T>(what: string, load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    console.error(`finance food cost: ${what} failed`, error instanceof Error ? error.message : error);
    return null;
  }
}

/** One figure of the panel's <dl> (as figures.tsx Indicator; the "?" only where a help topic exists). */
function Figure({
  label,
  value,
  valueClass = "",
  hint,
  testId,
}: {
  label: ReactNode;
  value: ReactNode;
  valueClass?: string;
  hint?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="grid content-start gap-1" data-testid={testId}>
      <dt className="adm-caption font-medium">{label}</dt>
      <dd className={`whitespace-nowrap text-xl font-semibold tabular-nums text-adm-text ${valueClass}`}>{value}</dd>
      {hint && <dd className="adm-caption tabular-nums">{hint}</dd>}
    </div>
  );
}

export async function FoodCostPanel({
  month,
  to,
  today,
  locale,
}: {
  month: FinanceMonth;
  /** The last day shown: today in the running month, else the month's last day. */
  to: string;
  today: string;
  locale: Locale;
}) {
  const { supabase } = await requireOwner();
  // The catch-up stores any finished day the nightly run missed before the record is read (one call per request).
  await catchUpCostDays();
  const t = getAdminDictionary(locale);
  const c = t.finance.costRecord;
  const selfHref = month.isCurrent ? "/finance" : `/finance?m=${month.key}`;
  const title = (
    <Labeled topic="recordedFoodCost" locale={locale}>
      {c.title}
    </Labeled>
  );
  const badge = (
    <Badge tone="positive" icon={<History aria-hidden="true" />}>
      {c.badge}
    </Badge>
  );

  // The running month up to yesterday, so revenue and purchases cover the same finished days as the record; on its
  // first day there is no finished day yet, and today alone is read (nothing recorded, today named below).
  const yesterday = addDays(today, -1);
  const periodTo = month.isCurrent && yesterday >= month.from ? yesterday : to;
  const [period, latest, lockedThrough] = await Promise.all([
    settle("period", () => loadFoodCost(supabase, month.from, periodTo)),
    settle("latest day", () => loadLatestCostDay(supabase)),
    // Only to say ahead of time that the latest day cannot be re-recorded; the database refuses it anyway.
    settle("locked through", () => loadLockedThrough(supabase)),
  ]);

  if (!period) {
    return (
      <Panel title={title} actions={badge} data-testid="food-cost">
        <Notice tone="negative" retry={{ href: selfHref, label: t.common.retry }}>
          {c.loadFailed}
        </Notice>
      </Panel>
    );
  }

  const day = (d: string) => formatEntryDay(d, locale);
  const first = period.firstRecordDay;

  // The whole month lies before the record began: nothing to show, and nothing will ever be (no reconstruction).
  if (!first || periodTo < first) {
    return (
      <Panel title={title} description={c.lead} actions={badge} data-testid="food-cost">
        <EmptyState icon={NotebookText} title={first ? c.startsOn(day(first)) : c.notStarted}>
          {c.beforeHistory}
        </EmptyState>
      </Panel>
    );
  }

  // The day the redo would re-record, offered where the owner looks for it: in its own month, or the running month.
  const showRedo = latest && (month.isCurrent || (latest.day >= month.from && latest.day <= month.to));

  return (
    <Panel title={title} description={c.lead} actions={badge} data-testid="food-cost">
      {period.recordedDays === 0 ? (
        <EmptyState icon={NotebookText}>{c.nothingRecorded}</EmptyState>
      ) : (
        <>
          <Figures period={period} today={today} locale={locale} t={t} />
          {periodTo === yesterday && month.isCurrent && (
            <p className="adm-caption mt-4">{c.throughYesterday(day(yesterday))}</p>
          )}
          <Levels levels={period.levels} locale={locale} t={t} />
        </>
      )}
      <DaysNote period={period} today={today} isCurrent={month.isCurrent} locale={locale} t={t} />
      {showRedo && <Redo latest={latest} lockedThrough={lockedThrough} locale={locale} t={t} />}
    </Panel>
  );
}

function Figures({
  period,
  today,
  locale,
  t,
}: {
  period: FoodCostPeriod;
  today: string;
  locale: Locale;
  t: AdminDictionary;
}) {
  const c = t.finance.costRecord;
  // Finished days of the period (today, when it is in the period, is not recorded until it ends).
  const counted = period.days - period.futureDays - (period.unrecorded.some((u) => u.day === today) ? 1 : 0);
  const money = (value: number | null) => (value === null ? DASH : sumText(value, t));
  // Every finished day recorded: only then do the share and the difference compare like with like.
  const complete = periodComplete(period, today);
  const share = complete ? period.foodCostSharePct : null;
  const difference = complete ? period.purchasesMinusFoodCost : null;

  const costHint =
    period.foodCost === null
      ? period.rations > 0
        ? c.unknownNotCosted
        : c.unknownNoRecord
      : period.partial
        ? c.partialHint(period.rationsCosted, period.rations)
        : !complete
          ? c.daysHint(period.recordedDays, counted)
          : period.rations === 0
            ? c.noRations
            : c.fullHint;

  const shareHint =
    share !== null
      ? c.shareHint(sumText(period.revenue, t))
      : period.foodCost === null
        ? c.shareNoCost
        : period.partial
          ? c.sharePartial
          : !complete
            ? c.shareDays(period.recordedDays, counted)
            : c.shareNoRevenue;

  const bought = sumText(period.purchases, t);
  const diffHint =
    difference !== null && period.foodCost !== null
      ? c.diffHint(bought, sumText(period.foodCost, t))
      : period.foodCost === null
        ? c.diffNoCost(bought)
        : period.partial
          ? c.diffPartial(bought)
          : c.diffDays(bought, period.recordedDays, counted);

  return (
    <dl className="grid gap-x-6 gap-y-5 [grid-template-columns:repeat(auto-fit,minmax(12rem,1fr))]">
      <Figure
        label={c.rations}
        value={formatSum(period.rations)}
        hint={c.rationsHint(period.recordedDays, counted)}
        testId="food-cost-rations"
      />
      <Figure
        label={c.foodCost}
        value={money(period.foodCost)}
        hint={
          period.partial ? (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <Badge tone="caution">{c.partialBadge}</Badge>
              {costHint}
            </span>
          ) : (
            costHint
          )
        }
        testId="food-cost-total"
      />
      <Figure
        label={c.share}
        value={pct(share, locale)}
        hint={shareHint}
        testId="food-cost-share"
      />
      <Figure
        label={
          <Labeled topic="boughtVsUsed" locale={locale}>
            {c.diff}
          </Labeled>
        }
        value={money(difference)}
        valueClass={difference !== null && difference < 0 ? "text-adm-negative" : ""}
        hint={diffHint}
        testId="food-cost-diff"
      />
    </dl>
  );
}

function Levels({ levels, locale, t }: { levels: FoodCostLevel[]; locale: Locale; t: AdminDictionary }) {
  const c = t.finance.costRecord;
  if (levels.length === 0) return null;
  const money = (value: number | null) => (value === null ? DASH : sumText(value, t));
  return (
    <div className="mt-6 grid gap-3 border-t border-adm-border pt-5">
      <div>
        <h3 className="adm-heading text-base">{c.levelsTitle}</h3>
        <p className="adm-caption mt-1">{c.levelsLead}</p>
      </div>
      <ul className="grid divide-y divide-adm-border">
        {levels.map((level) => (
          <li key={level.variantId} className="grid gap-2 py-3" data-testid="food-cost-level">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="flex flex-wrap items-center gap-2 font-semibold text-adm-text">
                {level.kcal === null ? level.programName : c.levelName(level.programName, level.kcal)}
                {level.partial && <Badge tone="caution">{c.partialBadge}</Badge>}
              </span>
              <span className="whitespace-nowrap font-semibold tabular-nums text-adm-text">{money(level.foodCost)}</span>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[15px] sm:grid-cols-4">
              <LevelFigure label={c.levelRations} value={c.levelRationsValue(level.rationsCosted, level.rations)} />
              <LevelFigure label={c.levelCost} value={money(level.avgRationCost)} />
              <LevelFigure label={c.levelPrice} value={money(level.pricePerDay)} />
              <LevelFigure
                label={c.levelMargin}
                value={
                  level.margin === null ? (
                    DASH
                  ) : (
                    <span className={resultClass(level.margin)}>
                      {sumText(level.margin, t)} · {pct(level.marginPct, locale)}
                    </span>
                  )
                }
              />
            </dl>
            {level.foodCost === null ? (
              <p className="adm-caption">{c.levelUnknown}</p>
            ) : (
              level.partial && <p className="adm-caption">{c.levelPartial(level.rationsCosted, level.rations)}</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function LevelFigure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid content-start gap-0.5">
      <dt className="text-adm-muted">{label}</dt>
      <dd className="whitespace-nowrap font-medium tabular-nums text-adm-text">{value}</dd>
    </div>
  );
}

type NoteKind = "before_history" | "month_closed" | "today" | "not_recorded" | "late" | "redone" | "incomplete";

const NOTE_TONES: Record<NoteKind, Tone> = {
  before_history: "neutral",
  month_closed: "caution",
  today: "info",
  not_recorded: "caution",
  late: "caution",
  redone: "info",
  incomplete: "caution",
};

/**
 * Which days of the period are not in the figures and why, and which are marked: every day without a record, by
 * reason (before the record began, a closed month, today, not stored yet), the days recorded late, re-recorded, and
 * costed only in part. Each line names the days and counts them.
 */
function DaysNote({
  period,
  today,
  isCurrent,
  locale,
  t,
}: {
  period: FoodCostPeriod;
  today: string;
  /** The running month: read up to yesterday, so today is named here, not in the period. */
  isCurrent: boolean;
  locale: Locale;
  t: AdminDictionary;
}) {
  const c = t.finance.costRecord;
  const n = c.notes;
  const day = (d: string) => formatEntryDay(d, locale);
  const ranges = (days: string[]) =>
    dayRuns(days)
      .map((run) => t.usage.dayRange(day(run.from), day(run.to)))
      .join(", ");
  const unrecorded = (reason: string) => period.unrecorded.filter((u) => u.reason === reason).map((u) => u.day);

  const notRecorded = unrecorded("not_recorded");
  const lines: { kind: NoteKind; text: string }[] = [];
  const before = unrecorded("before_history");
  if (before.length > 0 && period.firstRecordDay) {
    lines.push({ kind: "before_history", text: n.before_history(before.length, ranges(before), day(period.firstRecordDay)) });
  }
  const closed = unrecorded("month_closed");
  if (closed.length > 0) lines.push({ kind: "month_closed", text: n.month_closed(closed.length, ranges(closed)) });
  const missed = notRecorded.filter((d) => d !== today);
  if (missed.length > 0) lines.push({ kind: "not_recorded", text: n.not_recorded(missed.length, ranges(missed)) });
  if (isCurrent || notRecorded.includes(today)) lines.push({ kind: "today", text: n.today });
  const late = period.byDay.filter((d) => d.recorded && d.late).map((d) => d.day);
  if (late.length > 0) lines.push({ kind: "late", text: n.late(late.length, ranges(late)) });
  const redone = period.byDay.filter((d) => d.recorded && d.redone).map((d) => d.day);
  if (redone.length > 0) lines.push({ kind: "redone", text: n.redone(redone.length, ranges(redone)) });
  const incomplete = period.byDay.filter((d) => d.recorded && d.partial).map((d) => d.day);
  if (incomplete.length > 0) lines.push({ kind: "incomplete", text: n.incomplete(incomplete.length, ranges(incomplete)) });

  return (
    <div className="mt-6 grid gap-3 border-t border-adm-border pt-5">
      <h3 className="adm-heading text-base">{n.title}</h3>
      {lines.length === 0 ? (
        <p className="adm-caption" data-testid="cost-days-note" data-kind="all">
          {n.allRecorded(period.recordedDays)}
        </p>
      ) : (
        <ul className="grid gap-2 text-sm">
          {lines.map((line) => (
            <li key={line.kind} className="flex flex-wrap items-baseline gap-2" data-testid="cost-days-note" data-kind={line.kind}>
              <Badge tone={NOTE_TONES[line.kind]}>{n.badges[line.kind]}</Badge>
              <span className="min-w-0 flex-1 text-adm-text">{line.text}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="adm-caption">{n.basis}</p>
    </div>
  );
}

function Redo({
  latest,
  lockedThrough,
  locale,
  t,
}: {
  latest: LatestCostDay;
  lockedThrough: string | null;
  locale: Locale;
  t: AdminDictionary;
}) {
  const r = t.finance.costRecord.redo;
  const dayText = formatEntryDay(latest.day, locale);
  const costText = latest.foodCost === null ? r.unknown : sumText(latest.foodCost, t);
  const closed = lockedThrough !== null && latest.day <= lockedThrough;
  return (
    <div className="mt-6 grid gap-3 border-t border-adm-border pt-5" data-testid="cost-day-redo">
      <div>
        <h3 className="adm-heading text-base">{r.title}</h3>
        <p className="adm-caption mt-1 tabular-nums">
          {r.latest(dayText, costText)}
          {latest.redone && ` ${r.alreadyRedone}`}
        </p>
      </div>
      {closed ? (
        <p className="adm-caption">{r.closed(dayText)}</p>
      ) : (
        <RedoCostDayForm day={latest.day} dayText={dayText} costText={costText} locale={locale} />
      )}
    </div>
  );
}

/** While the panel loads. */
export function FoodCostSkeleton() {
  return (
    <div className="adm-panel grid gap-3" aria-hidden="true">
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-3 w-72" />
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(12rem,1fr))]">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-5 w-full" />
      ))}
    </div>
  );
}
