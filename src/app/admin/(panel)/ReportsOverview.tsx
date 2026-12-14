import type { SupabaseClient } from "@supabase/supabase-js";
import { ChartColumn, ChartNoAxesCombined, CreditCard } from "lucide-react";
import Link from "next/link";
import { getAdminDictionary } from "@/i18n/admin";
import { formatSum, htmlLang, type Locale } from "@/i18n/config";
import { loadPaymentMethodsReport, loadTimeReport } from "@/lib/admin/report-queries";
import { hourTotals, timeGrid, type PaymentMethodsReport, type TimeReport } from "@/lib/admin/reports";
import { addDays, tashkentDay } from "@/lib/admin/stats";
import { RollingNumber } from "@/components/motion/RollingNumber";
import { BarChart, type ChartBar } from "../kit/BarChart";
import { Donut } from "../kit/Donut";
import { EmptyState } from "../kit/EmptyState";
import { Notice } from "../kit/Notice";
import { Panel } from "../kit/Panel";
import { METHOD_TONES, PaymentSplit, orderedMethodRows } from "./reports/PaymentsTab";

/** The overview's window: the last 30 Tashkent days, today included (as the order chart above). */
const WINDOW_DAYS = 30;

const timeFormat = (locale: Locale) =>
  new Intl.DateTimeFormat(htmlLang[locale], {
    timeZone: "Asia/Tashkent",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

/** The overview's report figures: the moment they were read, and each report or null when its read failed. */
export type OverviewReports = { now: Date; payments: PaymentMethodsReport | null; time: TimeReport | null };

/**
 * The overview's owner block, second part (docs/plans/zarkebab-feature-port.md, slice 5): the payment-method split
 * and the ordering-hours strip of the last 30 days, read from the report functions of migration 0021 (owner only),
 * and the moment the figures were read. The page starts this read for owners only, before it renders, so the side
 * panel beside the order chart (docs/plans/warm-wide-motion.md, slice 4) does not wait for the orders to start its
 * own read; anyone else gets nothing and no query runs. Each read fails on its own and the promise never rejects: a
 * failed one is null, which its panel shows as a notice, never a made-up 0.
 */
export async function loadOverviewReports(supabase: SupabaseClient): Promise<OverviewReports> {
  // Read the clock only after the session (the page has read it: a request-time read).
  const now = new Date();
  const today = tashkentDay(now)!;
  const from = addDays(today, -(WINDOW_DAYS - 1));
  const [payments, time] = await Promise.all([
    loadPaymentMethodsReport(supabase, from, today).catch((error: unknown): PaymentMethodsReport | null => {
      console.error("overview payments failed", error instanceof Error ? error.message : error);
      return null;
    }),
    loadTimeReport(supabase, from, today).catch((error: unknown): TimeReport | null => {
      console.error("overview hours failed", error instanceof Error ? error.message : error);
      return null;
    }),
  ]);
  return { now, payments, time };
}

function Failed({ locale }: { locale: Locale }) {
  const t = getAdminDictionary(locale);
  return (
    <Notice tone="negative" retry={{ href: "/", label: t.common.retry }}>
      {t.home.extrasFailed}
    </Notice>
  );
}

/**
 * The side panel beside the order chart (docs/plans/warm-wide-motion.md, slice 4, after Zar Kebab's payment methods):
 * the 30 days' paid revenue in a ring split by payment method, the total in its hole (rolling in), and a row per
 * method under it, or beside it where the panel is wide enough.
 */
export async function PaymentsOverview({ reports, locale }: { reports: Promise<OverviewReports>; locale: Locale }) {
  const { payments } = await reports;
  const t = getAdminDictionary(locale);
  const h = t.home;
  return (
    <Panel title={h.paymentsTitle} description={h.paymentsLead} className="adm-overview-side">
      {!payments ? (
        <Failed locale={locale} />
      ) : payments.orders === 0 ? (
        <EmptyState icon={CreditCard}>{h.paymentsEmpty}</EmptyState>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-5">
          <Donut
            slices={orderedMethodRows(payments).map((row) => ({
              key: row.method ?? "none",
              value: row.revenue,
              tone: METHOD_TONES[row.method ?? "none"],
            }))}
          >
            <span className="adm-donut-figure">
              <RollingNumber value={payments.revenue} format={formatSum} />
            </span>
            <span className="adm-caption">{t.common.currency}</span>
          </Donut>
          <div className="min-w-[min(100%,15rem)] flex-1">
            <PaymentSplit report={payments} locale={locale} t={t} bar={false} />
          </div>
        </div>
      )}
    </Panel>
  );
}

/** The ordering hours of the last 30 days, then when the figures were read and the way to all reports. */
export async function HoursOverview({ reports, locale }: { reports: Promise<OverviewReports>; locale: Locale }) {
  const { now, time } = await reports;
  const t = getAdminDictionary(locale);
  const h = t.home;
  const tm = t.reports.time;

  const hours = time ? hourTotals(timeGrid(time)) : [];
  const bars: ChartBar[] = hours.map((value, hour) => ({
    key: String(hour),
    value,
    display: String(value),
    label: tm.hourRange(hour),
    axis: hour % 3 === 0 ? String(hour).padStart(2, "0") : undefined,
  }));

  return (
    <>
      <Panel title={h.hoursTitle} description={h.hoursLead}>
        {!time ? (
          <Failed locale={locale} />
        ) : time.orders === 0 ? (
          <EmptyState icon={ChartColumn}>{h.paymentsEmpty}</EmptyState>
        ) : (
          <BarChart
            bars={bars}
            caption={h.hoursCaption}
            headers={[h.hour, tm.orders]}
            maxLabel={tm.max(String(Math.max(...hours)))}
          />
        )}
      </Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="adm-caption tabular-nums">
          <time dateTime={now.toISOString()}>{h.updatedAt(timeFormat(locale).format(now))}</time>
        </p>
        <Link href="/reports" className="adm-btn adm-btn-outline adm-btn-sm">
          <ChartNoAxesCombined aria-hidden="true" />
          {h.toReports}
        </Link>
      </div>
    </>
  );
}
