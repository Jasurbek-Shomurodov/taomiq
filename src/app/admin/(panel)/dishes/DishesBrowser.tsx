"use client";

import {
  Archive,
  ClipboardList,
  ClipboardX,
  Eye,
  EyeOff,
  Filter,
  ImageOff,
  Plus,
  UtensilsCrossed,
  X,
  type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import {
  DISH_STATUS_FILTERS,
  DISH_VIEW_COOKIE,
  foldSearchText,
  isDishStatusFilter,
  matchesDishStatus,
  type DishStatusFilter,
  type DishView,
} from "@/lib/admin/dish-status";
import { Badge } from "../../kit/Badge";
import { ChipFilter } from "../../kit/ChipFilter";
import { EmptyState } from "../../kit/EmptyState";
import { MacroLine } from "../../kit/MacroLine";
import { Panel } from "../../kit/Panel";
import { SearchInput } from "../../kit/SearchField";
import { ViewSwitch, rememberView } from "../../kit/ViewSwitch";

/** One dish as the list needs it; the server page builds these from the dishes table. */
export type DishListItem = {
  id: string;
  /** The name in the panel's language. */
  title: string;
  /** The Russian name (or the Latin one when the panel is Russian). */
  subtitle: string;
  /** The names in all three languages, folded (foldSearchText). */
  search: string;
  photo_url: string | null;
  weight: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  active: boolean;
  verified: boolean;
  /** Set for an archived dish: shown only under the "archived" filter. */
  archived_at: string | null;
};

/** Each status chip's icon; "all" is the plate. */
const STATUS_ICONS: Record<DishStatusFilter, LucideIcon> = {
  visible: Eye,
  hidden: EyeOff,
  "no-card": ClipboardX,
  "no-photo": ImageOff,
  archived: Archive,
};

/** Puts the filters in the browser address (history.replaceState: Next.js updates useSearchParams, no fetch). */
function writeAddress({ q, status }: { q: string; status: DishStatusFilter | null }) {
  const url = new URL(window.location.href);
  if (q) url.searchParams.set("q", q);
  else url.searchParams.delete("q");
  if (status) url.searchParams.set("status", status);
  else url.searchParams.delete("status");
  // null, as the Next.js docs do: its own state (with the __NA mark) would skip the router update.
  window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

/**
 * The dishes list: toolbar (search over the names in any language, cards/table, "Add dish"), the status chips with
 * their counts, a count line and the dishes. The catalogue is small, so it is loaded whole and filtered here; ?q= and
 * ?status= follow the filters (the overview's dish tiles link to ?status=), so a reload or a shared link shows the
 * same list. Uses useSearchParams: the page renders it inside <Suspense>.
 *
 * Laid out as Zar Kebab's menu (docs/plans/warm-wide-motion.md, slice 5): the search takes the toolbar's row with the
 * switch and the add button at its right end; each status is a chip with its icon and how many dishes it would show
 * for the search as typed; the cards are photo cards (a warm placeholder with the plate where there is no photo) in
 * 18 rem columns, which lift under the pointer and rise in one after another. The cards/table choice is remembered in
 * its cookie, so the server renders it next time.
 */
export function DishesBrowser({
  dishes,
  locale,
  initialView,
}: {
  dishes: DishListItem[];
  locale: Locale;
  initialView: DishView;
}) {
  const t = getAdminDictionary(locale);
  const searchParams = useSearchParams();
  const statusParam = searchParams.get("status") ?? "";
  const urlStatus = isDishStatusFilter(statusParam) ? statusParam : null;
  const urlQuery = searchParams.get("q") ?? "";

  // The filters are state; the address follows them (history.replaceState: no server round trip). The box keeps
  // what is typed, spaces and all; the address gets the trimmed term, a moment after typing stops.
  const [query, setQuery] = useState(urlQuery);
  const [status, setStatus] = useState<DishStatusFilter | null>(urlStatus);
  // `seen` is the address as last rendered, `written` what this component last put there. The router applies a
  // replaceState a little later (in a transition), so an address that is new but is what we wrote is our own echo;
  // one that is neither came from outside (a link, Back) and replaces the filters.
  const [seen, setSeen] = useState({ q: urlQuery, status: urlStatus });
  const [written, setWritten] = useState({ q: urlQuery, status: urlStatus });
  if (urlQuery !== seen.q || urlStatus !== seen.status) {
    setSeen({ q: urlQuery, status: urlStatus });
    if (urlQuery !== written.q || urlStatus !== written.status) {
      setWritten({ q: urlQuery, status: urlStatus });
      setQuery(urlQuery);
      setStatus(urlStatus);
    }
  }

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function write(next: { q: string; status: DishStatusFilter | null }) {
    setWritten(next);
    writeAddress(next);
  }

  function changeQuery(next: string) {
    setQuery(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => write({ q: next.trim(), status }), 250);
  }

  function changeStatus(next: DishStatusFilter | null) {
    setStatus(next);
    clearTimeout(timer.current);
    write({ q: query.trim(), status: next });
  }

  const [view, setView] = useState<DishView>(initialView);

  const words = foldSearchText(query).split(" ").filter(Boolean);
  const found = dishes.filter((dish) => words.every((word) => dish.search.includes(word)));
  const shown = found.filter((dish) => matchesDishStatus(dish, status));
  const filtering = status !== null || words.length > 0;
  // "All" means the dishes in use: archived ones only show under their own filter.
  const inUse = dishes.filter((dish) => !dish.archived_at).length;

  function changeView(next: DishView) {
    setView(next);
    rememberView(DISH_VIEW_COOKIE, next);
  }

  function clearFilters() {
    setQuery("");
    setStatus(null);
    clearTimeout(timer.current);
    write({ q: "", status: null });
  }

  return (
    <>
      {/* An empty catalogue has nothing to search, switch or filter: its empty state below carries "Add dish". */}
      {dishes.length > 0 && (
        <>
          <div className="adm-list-toolbar">
            <SearchInput
              label={t.dishes.searchLabel}
              placeholder={t.dishes.searchPlaceholder}
              value={query}
              onChange={(event) => changeQuery(event.target.value)}
              maxLength={80}
              enterKeyHint="search"
              className="w-full sm:w-auto sm:min-w-[22rem] sm:flex-1"
            />
            <ViewSwitch
              value={view}
              onChange={changeView}
              label={t.dishes.viewLabel}
              cards={t.dishes.viewCards}
              list={t.dishes.viewList}
            />
            <Link href="/dishes/new" title={t.dishes.add} className="adm-btn adm-btn-primary ml-auto">
              <Plus aria-hidden="true" />
              <span className="max-sm:sr-only">{t.dishes.add}</span>
            </Link>
          </div>

          <ChipFilter
            label={t.dishes.statusLabel}
            value={status}
            onChange={changeStatus}
            chips={[
              {
                key: null,
                label: t.dishes.allStatuses,
                icon: UtensilsCrossed,
                count: found.filter((dish) => matchesDishStatus(dish, null)).length,
              },
              ...DISH_STATUS_FILTERS.map((key) => ({
                key,
                label: t.dishes.filters[key],
                icon: STATUS_ICONS[key],
                count: found.filter((dish) => matchesDishStatus(dish, key)).length,
              })),
            ]}
          />

          <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-2">
            <p className="adm-caption tabular-nums" aria-live="polite">
              {filtering ? t.dishes.countOf(shown.length, inUse) : t.dishes.count(inUse)}
            </p>
            {filtering && shown.length > 0 && (
              // (With nothing shown, the empty state below carries this button.) A link before the scripts run (a
              // load of the unfiltered list); after, it clears in place (Link skips its navigation when the click
              // handler prevents the default).
              <Link
                href="/dishes"
                onClick={(event) => {
                  event.preventDefault();
                  clearFilters();
                }}
                className="adm-btn adm-btn-ghost adm-btn-sm"
              >
                <X aria-hidden="true" />
                {t.dishes.clearFilters}
              </Link>
            )}
          </div>
        </>
      )}

      {dishes.length === 0 ? (
        <Panel>
          <EmptyState
            icon={UtensilsCrossed}
            action={
              <Link href="/dishes/new" className="adm-btn adm-btn-primary">
                <Plus aria-hidden="true" />
                {t.dishes.add}
              </Link>
            }
          >
            {t.dishes.empty}
          </EmptyState>
        </Panel>
      ) : shown.length === 0 ? (
        <Panel>
          <EmptyState
            icon={Filter}
            action={
              <button type="button" onClick={clearFilters} className="adm-btn adm-btn-outline">
                {t.dishes.clearFilters}
              </button>
            }
          >
            {t.dishes.filteredEmpty}
          </EmptyState>
        </Panel>
      ) : view === "cards" ? (
        <ul className="adm-card-grid motion-stagger">
          {shown.map((dish) => (
            <li key={dish.id} className="min-w-0">
              <article className="adm-panel adm-panel-flush adm-card-link adm-photo-card">
                {/* The photo and the words are one link, named by the title alone. */}
                <Link href={`/dishes/${dish.id}`} className="adm-photo-card-main" aria-labelledby={`dish-${dish.id}`}>
                  <span className="adm-photo">
                    {dish.photo_url ? (
                      <Image
                        src={dish.photo_url}
                        alt=""
                        fill
                        sizes="(min-width: 120rem) 20vw, (min-width: 64rem) 25vw, (min-width: 40rem) 50vw, 100vw"
                        className="object-cover"
                      />
                    ) : (
                      <span className="adm-photo-empty" aria-hidden="true">
                        <span>
                          <UtensilsCrossed />
                        </span>
                      </span>
                    )}
                  </span>
                  <div className="adm-photo-card-body">
                    {/* Both names whole, wrapping (docs/plans/admin-ux-pass.md, A2); the energy at the right, as a
                        price on a menu card. */}
                    <div className="flex items-start justify-between gap-3">
                      <h2
                        id={`dish-${dish.id}`}
                        className="min-w-0 font-semibold leading-snug text-adm-text [overflow-wrap:anywhere]"
                      >
                        {dish.title}
                      </h2>
                      <p className="shrink-0 text-right leading-snug tabular-nums">
                        <b className="font-semibold text-adm-text">
                          {dish.kcal} {t.common.kcal}
                        </b>
                        <span className="block text-[14px] text-adm-muted">{t.dishes.per100}</span>
                      </p>
                    </div>
                    <p className="text-[16px] leading-snug text-adm-muted [overflow-wrap:anywhere]">{dish.subtitle}</p>
                    <p className="text-[15px] tabular-nums text-adm-muted">
                      {dish.weight} {t.common.g} ·{" "}
                      <MacroLine protein={dish.protein} fat={dish.fat} carbs={dish.carbs} labels={t.common} />
                    </p>
                    <DishBadges dish={dish} locale={locale} className="mt-1" />
                  </div>
                </Link>
                <div className="adm-photo-card-foot">
                  <Link href={`/tech-cards/${dish.id}`} className="adm-btn adm-btn-ghost adm-btn-sm">
                    <ClipboardList aria-hidden="true" />
                    {t.nav.techCards}
                  </Link>
                </div>
              </article>
            </li>
          ))}
        </ul>
      ) : (
        // On a phone each dish is a stacked row, never a table that scrolls sideways (admin.css, .adm-stack-sm).
        <Panel flush className="@container overflow-x-auto">
          <table className="adm-stack-sm w-full text-left text-sm">
            <thead className="adm-table-head">
              <tr>
                <th className="px-4 py-2.5 font-medium">{t.dishes.dish}</th>
                <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">{t.dishes.portion}</th>
                <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">{t.dishes.kcal100}</th>
                <th className="whitespace-nowrap px-4 py-2.5 text-right font-medium">{t.dishes.pfc}</th>
                <th className="px-4 py-2.5 font-medium">{t.dishes.status}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((dish) => (
                <tr key={dish.id} className="adm-row">
                  <td data-cell="lead" className="px-4 py-3">
                    <Link href={`/dishes/${dish.id}`} className="flex items-center gap-3">
                      <span className="relative size-11 shrink-0 overflow-hidden rounded-lg bg-adm-surface-muted">
                        {dish.photo_url && (
                          <Image src={dish.photo_url} alt="" fill sizes="44px" className="object-cover" />
                        )}
                      </span>
                      <span>
                        <span className="block font-semibold text-adm-text">{dish.title}</span>
                        <span className="block text-[16px] text-adm-muted">{dish.subtitle}</span>
                      </span>
                    </Link>
                  </td>
                  <td data-label={t.dishes.portion} className="px-4 py-3 text-right tabular-nums">{dish.weight}</td>
                  <td data-label={t.dishes.kcal100} className="px-4 py-3 text-right tabular-nums">{dish.kcal}</td>
                  <td data-label={t.dishes.pfc} className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-adm-muted">
                    <MacroLine protein={dish.protein} fat={dish.fat} carbs={dish.carbs} />
                  </td>
                  <td data-cell="wide" className="px-4 py-3">
                    <DishBadges dish={dish} locale={locale} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </>
  );
}

/** Hidden, card checked or not, photo missing: the same badges in both views. */
function DishBadges({ dish, locale, className = "" }: { dish: DishListItem; locale: Locale; className?: string }) {
  const t = getAdminDictionary(locale);
  return (
    <span className={`flex flex-wrap gap-1.5 ${className}`}>
      {dish.archived_at ? (
        <Badge tone="neutral">{t.dishes.archived}</Badge>
      ) : (
        !dish.active && <Badge tone="neutral">{t.dishes.hidden}</Badge>
      )}
      {dish.verified ? (
        <Badge tone="positive">{t.dishes.verified}</Badge>
      ) : (
        <Badge tone="caution">{t.dishes.noCard}</Badge>
      )}
      {!dish.photo_url && <Badge tone="caution">{t.dishes.noPhoto}</Badge>}
    </span>
  );
}
