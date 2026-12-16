import { Suspense } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import { htmlLang } from "@/i18n/config";
import { levelsManagersOn, requireStaff } from "@/lib/admin/auth";
import { canHandleOrders } from "@/lib/admin/roles";
import { PageSkeleton } from "../kit/Skeleton";
import { AdminShell } from "../shell/AdminShell";
import { navFor } from "../shell/nav";
import { NewOrdersBadge } from "../shell/NewOrdersBadge";
import { RailScript } from "../shell/rail";
import { TeamRequestsBadge } from "../shell/TeamRequestsBadge";
import { ShellFallback } from "../shell/ShellFallback";

/**
 * The frame depends on the session (rows for the role, labels in the person's language, the account), so it
 * streams in with it behind a frame-shaped fallback. Every panel page checks the session too (requireStaff is
 * memoised per request), so it renders per request.
 */
async function Shell({ children }: { children: React.ReactNode }) {
  const { staff } = await requireStaff();
  const t = getAdminDictionary(staff.locale);
  const isOwner = staff.role === "owner";
  // A manager always sees Programs: the length discounts there (docs/plans/any-length-orders.md, slice 3), and the
  // calorie levels too while the owner lets managers work on them (migration 0046). The row is named for what is there.
  const manager = staff.role === "manager";
  const levelsManager = manager && (await levelsManagersOn());
  const managerPrograms = levelsManager ? t.levels.navManager : t.programs.durations;

  return (
    <AdminShell
      lang={htmlLang[staff.locale]}
      locale={staff.locale}
      items={navFor(staff.role, manager ? ["programs"] : []).map((item) => ({
        key: item.key,
        label: item.key === "programs" && manager ? managerPrograms : t.nav[item.key],
      }))}
      badges={{
        // The requests waiting for a call, on the Requests row (docs/plans/requests-and-save-state.md, slice 2). They
        // hold personal data: only the roles that handle orders (owner, manager) see the row and its count. Its own
        // boundary, so a slow or failed count never holds up the frame.
        requests: canHandleOrders(staff.role) ? (
          <Suspense fallback={null}>
            <NewOrdersBadge />
          </Suspense>
        ) : null,
        // People waiting for access (emails are personal data): owner only, its own boundary like the orders count.
        // Team sits in the Settings section: the sidebar shows this on the Settings row while the section is closed.
        team: isOwner ? (
          <Suspense fallback={null}>
            <TeamRequestsBadge />
          </Suspense>
        ) : null,
      }}
      // The live updates read only the counts this role is shown above, and nothing at all for the rest.
      live={{ orders: canHandleOrders(staff.role), requests: isOwner }}
      account={{ name: staff.name, email: staff.email, role: t.roles[staff.role] }}
      labels={{
        mainNav: t.shell.mainNav,
        openMenu: t.shell.openMenu,
        closeMenu: t.shell.closeMenu,
        collapse: t.shell.collapse,
        home: t.shell.home,
        signOut: t.nav.signOut,
        switcher: t.switcher.label,
        groups: t.shell.groups,
        sections: { dishes: t.nav.dishes, stock: t.nav.stock, settings: t.nav.settings, programs: t.nav.programs },
        theme: t.shell.theme,
      }}
    >
      {children}
    </AdminShell>
  );
}

export default function PanelLayout({ children }: LayoutProps<"/admin">) {
  return (
    <>
      {/* Before the frame: folds a rail the person folded last time, ahead of the first paint. */}
      <RailScript />
      <Suspense
        fallback={
          <ShellFallback>
            <PageSkeleton layout="table" />
          </ShellFallback>
        }
      >
        <Shell>{children}</Shell>
      </Suspense>
    </>
  );
}
