import { Phone } from "lucide-react";
import Link from "next/link";
import { getAdminDictionary } from "@/i18n/admin";
import { formatSum, type Locale } from "@/i18n/config";
import { formatDateTime, formatDay, formatPhone, type RequestRow } from "@/lib/admin/orders";
import { sourceOf } from "@/lib/admin/stats";
import { Panel } from "../../kit/Panel";

/** Whole minutes from the request to `now` (never below 0: a clock a little ahead reads "just now"). */
function minutesSince(createdAt: string, now: number): number {
  const at = Date.parse(createdAt);
  return Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / 60_000)) : 0;
}

/**
 * One page of requests (docs/plans/requests-and-save-state.md, slice 2): stacked blocks while the panel is narrow
 * (phones, tablets; no sideways scroll), the table once the panel is wide enough for it (a container query, as the
 * orders' table). Every row opens the request's page (/requests/[id]), where it is called, accepted or cancelled; the
 * phone is a call link of its own beside it. From a 90 rem panel the received time and the phone get columns of their
 * own. Personal data: rendered only by the requests page (owners and managers).
 */
export function RequestsTable({ requests, locale, now }: { requests: RequestRow[]; locale: Locale; now: number }) {
  const t = getAdminDictionary(locale);
  const source = (row: RequestRow) => sourceOf(row.source);
  return (
    <Panel flush className="@container">
      {/* Narrow: one stacked block per request, its call button at the side. */}
      <ul className="motion-stagger @3xl:hidden">
        {requests.map((row) => {
          const from = source(row);
          return (
            <li key={row.id} className="adm-row flex items-start gap-3 px-4 py-3">
              <Link href={`/requests/${row.id}`} className="grid min-w-0 flex-1 gap-1">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-semibold tabular-nums text-adm-accent-ink">
                    {t.orders.number} {row.number}
                  </span>
                  <span className="whitespace-nowrap text-[16px] text-adm-muted" title={formatDateTime(row.created_at, locale)}>
                    {t.requests.age(minutesSince(row.created_at, now))}
                  </span>
                </span>
                <span className="font-semibold text-adm-text">{row.customer_name}</span>
                <span className="whitespace-nowrap text-[16px] tabular-nums text-adm-muted">{formatPhone(row.phone)}</span>
                <span className="text-sm text-adm-text">
                  {row.program_name} / <span className="tabular-nums">{row.kcal}</span> · {t.orders.daysShort(row.days)}
                  {row.weekdays_only ? t.orders.noWeekends : ""}
                </span>
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-[16px] text-adm-muted">
                  <span className="tabular-nums">
                    {t.orders.start}: {formatDay(row.start_date, locale)}
                  </span>
                  <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-adm-text">
                    {formatSum(row.total)} {t.common.currency}
                  </span>
                </span>
                <span className="text-[16px] text-adm-muted">
                  {t.requests.source}: {from ?? t.home.direct}
                </span>
              </Link>
              <a
                href={`tel:${row.phone}`}
                aria-label={t.requests.call(formatPhone(row.phone))}
                title={t.requests.call(formatPhone(row.phone))}
                className="adm-btn adm-btn-outline adm-btn-icon"
              >
                <Phone aria-hidden="true" />
              </a>
            </li>
          );
        })}
      </ul>

      {/* Wide (a panel of 48rem and more): the table. */}
      <div className="hidden overflow-x-auto @3xl:block">
        <table className="w-full text-left text-sm">
          <thead className="adm-table-head">
            <tr>
              <th className="px-4 py-2.5 font-medium">
                {t.orders.number}
                <span className="@[90rem]:hidden"> · {t.requests.received}</span>
              </th>
              <th className="hidden px-4 py-2.5 font-medium @[90rem]:table-cell">{t.requests.received}</th>
              <th className="px-4 py-2.5 font-medium">{t.orders.customer}</th>
              <th className="hidden px-4 py-2.5 font-medium @[90rem]:table-cell">{t.customers.phone}</th>
              <th className="px-4 py-2.5 font-medium">{t.orders.program}</th>
              <th className="px-4 py-2.5 font-medium">{t.orders.start}</th>
              <th className="px-4 py-2.5 text-right font-medium">{t.orders.sum}</th>
              <th className="px-4 py-2.5 font-medium">{t.requests.source}</th>
            </tr>
          </thead>
          <tbody className="motion-stagger">
            {requests.map((row) => {
              const from = source(row);
              const age = t.requests.age(minutesSince(row.created_at, now));
              const moment = formatDateTime(row.created_at, locale);
              const call = (
                <a
                  href={`tel:${row.phone}`}
                  title={t.requests.call(formatPhone(row.phone))}
                  className="whitespace-nowrap tabular-nums text-adm-accent-ink underline-offset-4 hover:underline"
                >
                  {formatPhone(row.phone)}
                </a>
              );
              return (
                <tr key={row.id} className="adm-row">
                  <td className="px-4 py-3">
                    <Link
                      href={`/requests/${row.id}`}
                      className="font-semibold tabular-nums text-adm-accent-ink underline-offset-4 hover:underline"
                    >
                      {row.number}
                    </Link>
                    <span className="block whitespace-nowrap text-[16px] text-adm-muted @[90rem]:hidden" title={moment}>
                      {age}
                    </span>
                  </td>
                  <td className="hidden whitespace-nowrap px-4 py-3 @[90rem]:table-cell">
                    <span className="block text-adm-text">{age}</span>
                    <span className="block text-[16px] tabular-nums text-adm-muted">{moment}</span>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/requests/${row.id}`} tabIndex={-1} className="block font-semibold text-adm-text">
                      {row.customer_name}
                    </Link>
                    <span className="block text-[16px] @[90rem]:hidden">{call}</span>
                  </td>
                  <td className="hidden px-4 py-3 @[90rem]:table-cell">{call}</td>
                  <td className="px-4 py-3">
                    {row.program_name} / <span className="tabular-nums">{row.kcal}</span>
                    <span className="block text-[16px] text-adm-muted">
                      {t.orders.daysShort(row.days)}
                      {row.weekdays_only ? t.orders.noWeekends : ""}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatDay(row.start_date, locale)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatSum(row.total)}</td>
                  <td className="px-4 py-3">
                    {from ? <span className="break-words">{from}</span> : <span className="text-adm-muted">{t.home.direct}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
