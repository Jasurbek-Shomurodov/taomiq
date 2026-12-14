import { Suspense } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import { requireStaff } from "@/lib/admin/auth";
import { canHandleOrders } from "@/lib/admin/roles";
import {
  DashboardCatalogueSkeleton,
  DashboardDaysSkeleton,
  DashboardOrdersSkeleton,
  DashboardPaymentsSkeleton,
  DashboardReportsSkeleton,
} from "../kit/Skeleton";
import { CatalogueOverview } from "./CatalogueOverview";
import { DaysAheadOverview } from "./DaysAheadOverview";
import { OrdersOverview, type ChartMode } from "./OrdersOverview";
import { HoursOverview, PaymentsOverview, loadOverviewReports } from "./ReportsOverview";

/**
 * The overview. Owners get the order figures first (orders hold personal data, so nobody else's page reads them),
 * then the payment-method split and the ordering hours of the last 30 days (the report functions, owner only);
 * everyone gets tomorrow's rations (owners and managers also the orders ending soon), then the dish tiles and the
 * menu readiness. Each part streams in its own boundary, so slow or failed figures never hold up the others.
 *
 * The owner's layout is Zar Kebab's dashboard (docs/plans/warm-wide-motion.md, slice 4): the KPI row, then the order
 * chart with the payment methods beside it as a side panel, the breakdowns, the ordering hours. The report figures
 * (payments, hours) are read from here, before anything renders, so the side panel's read runs alongside the orders'.
 */
export default async function AdminHome({ searchParams }: PageProps<"/admin">) {
  const { supabase, staff } = await requireStaff();
  const t = getAdminDictionary(staff.locale);
  const { chart: chartParam } = await searchParams;
  const chart: ChartMode = chartParam === "value" ? "value" : "orders";
  // Owner only (the report functions refuse anyone else): never started for another role.
  const reports = staff.role === "owner" ? loadOverviewReports(supabase) : null;

  return (
    <div className="adm-page">
      <p className="text-(length:--type-display) font-bold leading-tight tracking-display text-adm-text">
        {t.home.hello(staff.name)}
      </p>

      {reports && (
        <Suspense fallback={<DashboardOrdersSkeleton />}>
          <OrdersOverview
            locale={staff.locale}
            chart={chart}
            side={
              // Owner only too: payment methods of the last 30 days, beside the chart.
              <Suspense fallback={<DashboardPaymentsSkeleton />}>
                <PaymentsOverview reports={reports} locale={staff.locale} />
              </Suspense>
            }
          />
        </Suspense>
      )}

      {/* Owner only too: the ordering hours of the last 30 days, and when the figures were read. */}
      {reports && (
        <Suspense fallback={<DashboardReportsSkeleton />}>
          <HoursOverview reports={reports} locale={staff.locale} />
        </Suspense>
      )}

      <Suspense fallback={<DashboardDaysSkeleton tiles={canHandleOrders(staff.role) ? 2 : 1} />}>
        <DaysAheadOverview locale={staff.locale} />
      </Suspense>

      <Suspense fallback={<DashboardCatalogueSkeleton />}>
        <CatalogueOverview locale={staff.locale} />
      </Suspense>
    </div>
  );
}
