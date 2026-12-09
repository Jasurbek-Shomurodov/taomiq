import { requireOwner } from "@/lib/admin/auth";
import { catchUpCostDays } from "@/lib/admin/finance/cost-days";
import { TopBarTabs } from "../../shell/TopBarSlot";
import { FinanceTabs } from "./FinanceTabs";

/**
 * Finance (docs/plans/finance-investor-payroll.md): owner only. Managers and admins are sent back to the overview
 * here and by each page; the table and the functions refuse them too (migration 0013). The top bar keeps the nav
 * label "Finance" as its title and shows the sections beside it.
 */
export default async function FinanceLayout({ children }: LayoutProps<"/admin/finance">) {
  const { staff } = await requireOwner();
  // The daily cost record's catch-up (docs/plans/cost-history.md): a night the schedule missed is stored when the owner
  // opens any Finance page. Cheap when nothing is missing; never blocks Finance for long and never fails it. It runs
  // beside the page, not before it: a page that reads the record awaits catchUpCostDays() itself (one call per
  // request, React cache).
  await catchUpCostDays();
  return (
    <>
      <TopBarTabs>
        <FinanceTabs locale={staff.locale} />
      </TopBarTabs>
      {children}
    </>
  );
}
