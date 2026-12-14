import { Inbox, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import { requireOrdersAccess, requireStaff } from "@/lib/admin/auth";
import { ORDER_SEARCH_MAX, cutCodePoints, orderSearchFilter } from "@/lib/admin/order-search";
import { REQUEST_STATUS, type RequestRow } from "@/lib/admin/orders";
import { ORDERS_PAGE_SIZE, listRequests, orderCounts } from "@/lib/admin/queries";
import { EmptyState } from "../../kit/EmptyState";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";
import { SearchField } from "../../kit/SearchField";
import { Skeleton } from "../../kit/Skeleton";
import { RequestsTable } from "./RequestsTable";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).requests.title };
}

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/** The list's address: page and search together. */
function href({ page = 1, q = "" }: { page?: number; q?: string }): string {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/requests?${query}` : "/requests";
}

const STATUSES = [REQUEST_STATUS] as const;

/**
 * Requests left on the site, apart from the orders (docs/plans/requests-and-save-state.md, slice 2): an order row in
 * status "new" is not an order yet. The call centre calls the customer and, once the payment comes, accepts it on the
 * request's page (/orders/[id]), where it leaves this list for the orders. Newest first, with the orders' search and
 * paging; no tabs and no "New order" (that is the orders' page).
 */
export default async function RequestsPage({ searchParams }: PageProps<"/admin/requests">) {
  // Requests hold personal data: owners and managers only (RLS returns nothing to anyone else either).
  const { supabase, staff } = await requireOrdersAccess();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const params = await searchParams;
  const pageParam = Number(one(params.page));
  const requestedPage = Number.isSafeInteger(pageParam) && pageParam > 1 ? pageParam : 1;
  // As on the orders list: the box keeps the term as typed, the query only ever sees orderSearchFilter() output.
  const typed = cutCodePoints(one(params.q), 100).trim();
  const search = orderSearchFilter(typed);
  const searching = search !== null;

  // The count and the requested page are read together; a page past the end shows the last one.
  let result: { total: number; requests: RequestRow[]; page: number; pages: number } | null = null;
  try {
    const [counts, requested] = await Promise.all([
      orderCounts(supabase, search, STATUSES),
      listRequests(supabase, requestedPage, search),
    ]);
    const total = counts[REQUEST_STATUS];
    const pages = Math.max(1, Math.ceil(total / ORDERS_PAGE_SIZE));
    const page = Math.min(requestedPage, pages);
    const requests = page === requestedPage ? requested : await listRequests(supabase, page, search);
    result = { total, requests, page, pages };
  } catch (error) {
    console.error("requests list failed", error instanceof Error ? error.message : error);
  }
  // "2 h ago" is worked out once per render, on the server: the list is read per request.
  const now = new Date().getTime();

  // The toolbar (docs/plans/warm-wide-motion.md, slice 6): the search takes the whole row. One tree for every state,
  // so the box keeps its place (and focus) whatever the search returns.
  return (
    <div className="adm-page">
      <div className="grid gap-2">
        <div className="adm-list-toolbar">
          <Suspense fallback={<Skeleton className="h-11 min-w-0 flex-1 rounded-adm-control sm:min-w-[22rem]" />}>
            <SearchField
              label={t.requests.searchLabel}
              placeholder={t.requests.searchPlaceholder}
              maxLength={ORDER_SEARCH_MAX}
              className="min-w-0 flex-1 sm:min-w-[22rem]"
            />
          </Suspense>
        </div>
        <p className="adm-caption tabular-nums" aria-live="polite">
          {result && searching ? t.requests.found(result.total) : t.requests.lead}
        </p>
      </div>

      {!result ? (
        <Notice tone="negative" retry={{ href: href({ page: requestedPage, q: typed }), label: t.common.retry }}>
          {t.requests.loadFailed}
        </Notice>
      ) : result.requests.length === 0 ? (
        <Panel>
          {searching ? (
            <EmptyState
              icon={SearchX}
              action={
                <Link href="/requests" className="adm-btn adm-btn-outline">
                  {t.orders.clearSearch}
                </Link>
              }
            >
              {t.requests.searchEmpty(typed)}
            </EmptyState>
          ) : (
            <EmptyState icon={Inbox}>{result.page > 1 ? t.requests.pageEmpty : t.requests.none}</EmptyState>
          )}
        </Panel>
      ) : (
        <RequestsTable requests={result.requests} locale={locale} now={now} />
      )}

      {result && result.pages > 1 && (
        <nav aria-label={t.orders.pagesAria} className="flex items-center justify-between gap-4 text-sm">
          {result.page > 1 ? (
            <Link href={href({ page: result.page - 1, q: typed })} className="adm-btn adm-btn-outline">
              {t.orders.newer}
            </Link>
          ) : (
            <span />
          )}
          <span className="tabular-nums text-adm-muted">{t.orders.pageOf(result.page, result.pages)}</span>
          {result.page < result.pages ? (
            <Link href={href({ page: result.page + 1, q: typed })} className="adm-btn adm-btn-outline">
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
