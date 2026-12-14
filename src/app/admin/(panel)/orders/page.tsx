import { Inbox, Plus, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import { requireOrdersAccess, requireStaff } from "@/lib/admin/auth";
import { ORDER_SEARCH_MAX, cutCodePoints, orderSearchFilter } from "@/lib/admin/order-search";
import {
  ORDER_LIST_STATUSES,
  REQUEST_STATUS,
  isOrderListStatus,
  type OrderListStatus,
  type OrderRow,
} from "@/lib/admin/orders";
import { ORDERS_PAGE_SIZE, listOrders, orderCounts } from "@/lib/admin/queries";
import { BeforeHydration } from "../../kit/BeforeHydration";
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";
import { SearchField } from "../../kit/SearchField";
import { Skeleton } from "../../kit/Skeleton";
import { TopBarTabs } from "../../shell/TopBarSlot";
import { OrdersTable } from "./OrdersTable";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).orders.title };
}

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/** The list's address: status, page and search together, so tabs and pages keep each other. */
function href({ status, page = 1, q = "" }: { status: OrderListStatus | null; page?: number; q?: string }): string {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (q) params.set("q", q);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/orders?${query}` : "/orders";
}

export default async function OrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  // Orders hold personal data: owners and managers only (RLS returns nothing to anyone else either).
  const { supabase, staff } = await requireOrdersAccess();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const params = await searchParams;
  const statusParam = one(params.status);
  // Requests have their own page (docs/plans/requests-and-save-state.md, slice 2): an old link to the requests tab
  // (?status=new, or ?status=request) opens it, with the search it carried.
  if (statusParam === REQUEST_STATUS || statusParam === "request") {
    const q = cutCodePoints(one(params.q), 100).trim();
    redirect(q ? `/requests?${new URLSearchParams({ q })}` : "/requests");
  }
  const status = isOrderListStatus(statusParam) ? statusParam : null;
  const pageParam = Number(one(params.page));
  const requestedPage = Number.isSafeInteger(pageParam) && pageParam > 1 ? pageParam : 1;
  // Links carry the term as typed (URLSearchParams encodes it), so the box keeps showing it; the query only ever
  // sees orderSearchFilter() output: letters, digits, spaces and "+" (lib/admin/order-search.ts).
  const typed = cutCodePoints(one(params.q), 100).trim();
  const search = orderSearchFilter(typed);
  const searching = search !== null;

  // The counts and the requested page are read together. The counts give the number of pages: a page past the end
  // shows the last one, read again only in that case. With a search on, they count the matching orders, so the tabs
  // agree with the list. Requests are never part of them: not a tab, not in "All" (listOrders leaves them out too).
  let result: { counts: Record<OrderListStatus, number>; orders: OrderRow[]; page: number; pages: number } | null = null;
  try {
    const [counts, requested] = await Promise.all([
      orderCounts(supabase, search, ORDER_LIST_STATUSES),
      listOrders(supabase, status, requestedPage, search),
    ]);
    const total = status ? counts[status] : ORDER_LIST_STATUSES.reduce((sum, s) => sum + counts[s], 0);
    const pages = Math.max(1, Math.ceil(total / ORDERS_PAGE_SIZE));
    const page = Math.min(requestedPage, pages);
    const orders = page === requestedPage ? requested : await listOrders(supabase, status, page, search);
    result = { counts, orders, page, pages };
  } catch (error) {
    console.error("orders list failed", error instanceof Error ? error.message : error);
  }

  const all = result ? ORDER_LIST_STATUSES.reduce((sum, s) => sum + result.counts[s], 0) : 0;
  const found = result ? (status ? result.counts[status] : all) : null;

  // The status tabs: counts when they loaded (with a search on, of the matching orders), none when they did not,
  // so the tabs still work after a failed load.
  const tabs = (
    <nav aria-label={t.orders.statusesAria} className="adm-tabs">
      <Tab href={href({ status: null, q: typed })} active={!status} label={t.orders.all} count={result ? all : null} />
      {ORDER_LIST_STATUSES.map((s) => (
        <Tab
          key={s}
          href={href({ status: s, q: typed })}
          active={status === s}
          label={t.orders.tabs[s]}
          count={result ? result.counts[s] : null}
        />
      ))}
    </nav>
  );

  // One tree for every state, so the search box keeps its place (and focus) whatever the search returns. The toolbar
  // (docs/plans/warm-wide-motion.md, slice 6, as the dishes' of slice 5): the search takes the row and "New order" (an
  // order taken by phone or Telegram) sits at its right end, its words hidden on a phone, where the two share the row.
  // The statuses stay the top bar's tabs with their counts: the list's one filter.
  return (
    <div className="adm-page">
      <TopBarTabs>{tabs}</TopBarTabs>
      {/* The top bar fills only once the scripts run; until then the same tabs sit on the page. */}
      <BeforeHydration>{tabs}</BeforeHydration>

      <div className="grid gap-2">
        <div className="adm-list-toolbar max-sm:flex-nowrap">
          <Suspense fallback={<Skeleton className="h-11 min-w-0 flex-1 rounded-adm-control sm:min-w-[22rem]" />}>
            <SearchField
              label={t.orders.searchLabel}
              placeholder={t.orders.searchPlaceholder}
              maxLength={ORDER_SEARCH_MAX}
              className="min-w-0 flex-1 sm:min-w-[22rem]"
            />
          </Suspense>
          <Link href="/orders/new" title={t.orders.add} className="adm-btn adm-btn-primary ml-auto shrink-0">
            <Plus aria-hidden="true" />
            <span className="max-sm:sr-only">{t.orders.add}</span>
          </Link>
        </div>
        <p className="adm-caption tabular-nums" aria-live="polite">
          {found !== null && searching ? t.orders.found(found) : t.requests.ordersLead}
        </p>
      </div>

      {!result ? (
        <Notice tone="negative" retry={{ href: href({ status, page: requestedPage, q: typed }), label: t.common.retry }}>
          {t.orders.loadFailed}
        </Notice>
      ) : result.orders.length === 0 ? (
        <Panel>
          {searching ? (
            <EmptyState
              icon={SearchX}
              action={
                <Link href={href({ status })} className="adm-btn adm-btn-outline">
                  {t.orders.clearSearch}
                </Link>
              }
            >
              {status ? t.orders.searchStatusEmpty(typed, t.orders.tabs[status]) : t.orders.searchEmpty(typed)}
            </EmptyState>
          ) : (
            <EmptyState
              icon={Inbox}
              action={
                result.page === 1 && !status ? (
                  <Link href="/orders/new" className="adm-btn adm-btn-outline">
                    {t.orders.add}
                  </Link>
                ) : undefined
              }
            >
              {result.page > 1
                ? t.orders.pageEmpty
                : status
                  ? t.orders.statusEmpty(t.orders.tabs[status])
                  : t.requests.ordersNone}
            </EmptyState>
          )}
        </Panel>
      ) : (
        <OrdersTable orders={result.orders} locale={locale} />
      )}

      {result && result.pages > 1 && (
        <nav aria-label={t.orders.pagesAria} className="flex items-center justify-between gap-4 text-sm">
          {result.page > 1 ? (
            <Link href={href({ status, page: result.page - 1, q: typed })} className="adm-btn adm-btn-outline">
              {t.orders.newer}
            </Link>
          ) : (
            <span />
          )}
          <span className="tabular-nums text-adm-muted">{t.orders.pageOf(result.page, result.pages)}</span>
          {result.page < result.pages ? (
            <Link href={href({ status, page: result.page + 1, q: typed })} className="adm-btn adm-btn-outline">
              {t.orders.older}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}

function Tab({
  href,
  active,
  label,
  count,
}: {
  href: string;
  active: boolean;
  label: string;
  /** null when the counts could not be read: no pill rather than a made-up 0. */
  count: number | null;
}) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} scroll={false}>
      {label}
      {count !== null && <span className="adm-count">{count}</span>}
    </Link>
  );
}
