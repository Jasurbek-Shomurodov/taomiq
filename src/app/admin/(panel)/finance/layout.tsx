import { Suspense } from "react";
import { requireOwner } from "@/lib/admin/auth";
import { catchUpCostDays } from "@/lib/admin/finance/cost-days";
import { TopBarTabs } from "../../shell/TopBarSlot";
import { FinanceTabs } from "./FinanceTabs";

/**
 * The daily cost record's catch-up (docs/plans/cost-history.md): a night the schedule missed is stored when the owner
 * opens any Finance page. Its own boundary renders nothing: the request stays open until the catch-up ends (so it is
 * never cut off), but the Finance frame and a page that does not read the record never wait for it. A page that reads
 * the record awaits catchUpCostDays() itself (one call per request, React cache). Never fails Finance.
 */
async function CostDaysCatchUp() {
  await catchUpCostDays();
  return null;
}

/**
 * Finance (docs/plans/finance-investor-payroll.md): owner only. Managers and admins are sent back to the overview
 * here and by each page; the table and the functions refuse them too (migration 0013). The top bar keeps the nav
 * label "Finance" as its title and shows the sections beside it.
 */
export default async function FinanceLayout({ children }: LayoutProps<"/admin/finance">) {
  const { staff } = await requireOwner();
  return (
    <>
      <TopBarTabs>
        <FinanceTabs locale={staff.locale} />
      </TopBarTabs>
      {children}
      <Suspense fallback={null}>
        <CostDaysCatchUp />
      </Suspense>
    </>
  );
}
