"use client";

import { Archive, Banknote, Carrot, CircleCheck, Filter, Globe, LayoutGrid, Plus, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { foldSearchText } from "@/lib/admin/dish-status";
import { INGREDIENT_STATUSES, type IngredientStatus } from "@/lib/admin/ingredients";
import type { IngredientIconKey, IngredientIconTone } from "@/lib/ingredient-icons";
import { Badge } from "../../kit/Badge";
import { ChipFilter } from "../../kit/ChipFilter";
import { EmptyState } from "../../kit/EmptyState";
import { IngredientIconChip } from "../../kit/IconPicker";
import { Panel } from "../../kit/Panel";
import { SearchInput } from "../../kit/SearchField";
import { StatTile } from "../../kit/StatTile";

/** One ingredient as the list needs it; the server page builds these. */
export type IngredientListItem = {
  id: string;
  /** The name in the panel's language. */
  title: string;
  /** The Latin name for a Russian panel, the Russian one otherwise. */
  subtitle: string;
  /** The names in all three languages, folded (foldSearchText). */
  search: string;
  categoryId: string;
  /** Its own icon, else its category's (migration 0034). */
  icon: IngredientIconKey;
  iconTone: IngredientIconTone;
  /** Whether the public site may name it among a program's ingredients. */
  onSite: boolean;
  /** The unit's short label ("кг"). */
  unit: string;
  /** "5 000 сум / кг", or null without a usual price. */
  price: string | null;
  pieces: number | null;
  /**
   * Nutrition per 100 g ("165 ккал", "Б 31 · Ж 3,6 · У 0"), per 100 ml when perMl; null when it has not been entered
   * yet (migration 0033).
   */
  nutrition: { kcal: string; macros: string; perMl: boolean } | null;
  /** "1 шт ≈ 55 г" for an ingredient counted in pieces whose piece weight is known. */
  pieceWeight: string | null;
  /** Counted in pieces, with nutrition but without a piece weight: a recipe line in pieces cannot be calculated. */
  needsPieceWeight: boolean;
  archived: boolean;
};

export type IngredientGroup = { id: string; name: string; icon: IngredientIconKey; iconTone: IngredientIconTone };

/** What is missing: nothing (all), the nutrition (?nutrition=missing) or the usual price (?price=missing). */
export type MissingFilter = "" | "nutrition" | "price";

type Filters = { q: string; category: string; status: IngredientStatus; missing: MissingFilter };

/** Puts the filters in the address (history.replaceState: no server round trip), so a reload shows the same list. */
function writeAddress({ q, category, status, missing }: Filters) {
  const url = new URL(window.location.href);
  const set = (key: string, value: string) => (value ? url.searchParams.set(key, value) : url.searchParams.delete(key));
  set("q", q);
  set("category", category);
  set("status", status === "active" ? "" : status);
  set("nutrition", missing === "nutrition" ? "missing" : "");
  set("price", missing === "price" ? "missing" : "");
  window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

const lacks = (item: IngredientListItem, missing: MissingFilter) =>
  missing === "nutrition" ? item.nutrition === null : missing === "price" ? item.price === null : true;

/**
 * The catalogue: tiles for how many ingredients in use have their nutrition and how many have no price yet (each with
 * a one-tap filter; the figures roll into place), then the toolbar (docs/plans/warm-wide-motion.md, slice 7): search
 * over the names in any language taking the row, "Enter prices" and "Add ingredient" at its right end; under it In use
 * / Archive and All / Without nutrition / Without price, then the categories as chips with their icons and counts.
 * Then the ingredients grouped by category (in the categories' order), each group a card with the category's icon,
 * name and count, rising in one after another. A category with nothing in it stays as its heading alone while no
 * filter is on. Each row: the ingredient's icon, names, an "on the site" mark, unit, nutrition and price. Filtered
 * here; the whole catalogue comes from the server.
 */
export function IngredientsBrowser({
  items,
  groups,
  initial,
  locale,
}: {
  items: IngredientListItem[];
  /** The categories in their order. */
  groups: IngredientGroup[];
  initial: Filters;
  locale: Locale;
}) {
  const t = getAdminDictionary(locale);
  const ti = t.ingredients;
  const [query, setQuery] = useState(initial.q);
  const [category, setCategory] = useState(initial.category);
  const [status, setStatus] = useState<IngredientStatus>(initial.status);
  const [missing, setMissing] = useState<MissingFilter>(initial.missing);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function update(next: Partial<Filters>, debounce = false) {
    const filters = { q: query.trim(), category, status, missing, ...next };
    if (next.q !== undefined) filters.q = next.q.trim();
    clearTimeout(timer.current);
    if (debounce) timer.current = setTimeout(() => writeAddress(filters), 250);
    else writeAddress(filters);
  }

  const words = foldSearchText(query).split(" ").filter(Boolean);
  const ofStatus = items.filter((item) => item.archived === (status === "archived"));
  // Every filter but the category: what the category chips count.
  const found = ofStatus.filter((item) => lacks(item, missing) && words.every((word) => item.search.includes(word)));
  const shown = found.filter((item) => !category || item.categoryId === category);
  const filtering = category !== "" || words.length > 0 || missing !== "";
  const counts = {
    active: items.filter((item) => !item.archived).length,
    archived: items.filter((item) => item.archived).length,
  };
  // The tiles count the ingredients in use: those are the ones recipes are written with and prices are typed for.
  const activeMissing = items.filter((item) => !item.archived && item.nutrition === null).length;
  const activeNoPrice = items.filter((item) => !item.archived && item.price === null).length;
  const statusMissing = { nutrition: 0, price: 0 };
  for (const item of ofStatus) {
    if (item.nutrition === null) statusMissing.nutrition++;
    if (item.price === null) statusMissing.price++;
  }

  // Groups in the categories' order; an ingredient whose category is not in the list (never expected) goes last.
  const known = new Set(groups.map((group) => group.id));
  const byGroup = new Map<string, IngredientListItem[]>();
  for (const item of shown) {
    const key = known.has(item.categoryId) ? item.categoryId : "";
    byGroup.set(key, [...(byGroup.get(key) ?? []), item]);
  }
  const visibleGroups = [
    ...groups
      .filter((group) => (!category || group.id === category) && (!filtering || byGroup.has(group.id)))
      .map((group) => ({ ...group, items: byGroup.get(group.id) ?? [] })),
    ...(byGroup.has("")
      ? [{ id: "", name: "—", icon: "basket" as const, iconTone: "neutral" as const, items: byGroup.get("") ?? [] }]
      : []),
  ];

  function clear() {
    setQuery("");
    setCategory("");
    setMissing("");
    update({ q: "", category: "", missing: "" });
  }

  /** A tile's button: the ingredients in use that lack this, with no other filter in the way. */
  function showMissing(kind: Exclude<MissingFilter, "">) {
    setQuery("");
    setCategory("");
    setStatus("active");
    setMissing(kind);
    update({ q: "", category: "", status: "active", missing: kind });
  }

  const missingOptions: { key: MissingFilter; label: string; count?: number }[] = [
    { key: "", label: ti.nutrition.filterAll },
    { key: "nutrition", label: ti.nutrition.filterMissing, count: statusMissing.nutrition },
    { key: "price", label: ti.filterNoPrice, count: statusMissing.price },
  ];

  return (
    <>
      {counts.active > 0 && (
        // On phones the kit's tile row (two per row, the odd third across); from sm the columns this page always had.
        <div className="adm-stat-grid sm:grid-cols-2 lg:grid-cols-3">
          <StatTile
            label={ti.nutrition.tiles.ready}
            numeric={{ value: counts.active - activeMissing }}
            icon={CircleCheck}
            tone="positive"
            footer={ti.nutrition.tiles.readyOf(counts.active)}
          />
          <StatTile
            label={ti.nutrition.tiles.missing}
            numeric={{ value: activeMissing }}
            icon={TriangleAlert}
            tone={activeMissing > 0 ? "caution" : "accent"}
            footer={
              activeMissing === 0 ? (
                ti.nutrition.tiles.allReady
              ) : (
                <>
                  <span className="max-sm:hidden">{ti.nutrition.tiles.missingHint}</span>
                  <button type="button" onClick={() => showMissing("nutrition")} className="adm-btn adm-btn-outline adm-btn-sm">
                    {ti.nutrition.tiles.show}
                  </button>
                </>
              )
            }
          />
          {/* A grid, so the tile inside is as tall as the two beside it. */}
          <div className="grid sm:col-span-2 lg:col-span-1">
            <StatTile
              label={ti.priceTiles.missing}
              numeric={{ value: activeNoPrice }}
              icon={Banknote}
              tone={activeNoPrice > 0 ? "caution" : "accent"}
              footer={
                activeNoPrice === 0 ? (
                  ti.priceTiles.allPriced
                ) : (
                  <>
                    <span className="max-sm:hidden">{ti.priceTiles.missingHint}</span>
                    <button type="button" onClick={() => showMissing("price")} className="adm-btn adm-btn-outline adm-btn-sm">
                      {ti.priceTiles.show}
                    </button>
                    <Link href="/ingredients/prices?price=missing" className="adm-btn adm-btn-ghost adm-btn-sm">
                      {ti.priceTiles.enter}
                    </Link>
                  </>
                )
              }
            />
          </div>
        </div>
      )}

      {/* On a phone the search has the first row to itself and the two buttons the second, at its right end. */}
      <div className="adm-list-toolbar">
        <SearchInput
          label={ti.searchLabel}
          placeholder={ti.searchPlaceholder}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            update({ q: event.target.value }, true);
          }}
          maxLength={80}
          enterKeyHint="search"
          className="w-full sm:w-auto sm:min-w-[22rem] sm:flex-1"
        />
        {/* The page's two buttons at the row's right end, their words hidden on a phone (the names stay). */}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Link href="/ingredients/prices" title={ti.enterPrices} className="adm-btn adm-btn-outline">
            <Banknote aria-hidden="true" />
            <span className="max-sm:sr-only">{ti.enterPrices}</span>
          </Link>
          <Link href="/ingredients/new" title={ti.add} className="adm-btn adm-btn-primary">
            <Plus aria-hidden="true" />
            <span className="max-sm:sr-only">{ti.add}</span>
          </Link>
        </div>
      </div>

      {/* In use / Archive, and what is missing. */}
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label={ti.statusAria} className="adm-segmented">
          {INGREDIENT_STATUSES.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={status === key}
              onClick={() => {
                setStatus(key);
                update({ status: key });
              }}
            >
              {key === "archived" && <Archive aria-hidden="true" className="size-4" />}
              {ti.statuses[key]}
              <span className="adm-count">{counts[key]}</span>
            </button>
          ))}
        </div>
        <div role="group" aria-label={ti.nutrition.filterAria} className="adm-segmented">
          {missingOptions.map((option) => (
            <button
              key={option.key || "all"}
              type="button"
              aria-pressed={missing === option.key}
              onClick={() => {
                setMissing(option.key);
                update({ missing: option.key });
              }}
            >
              {option.label}
              {option.count !== undefined && <span className="adm-count">{option.count}</span>}
            </button>
          ))}
        </div>
      </div>

      {/* The categories as chips with their own icons and how many of what the other filters leave each holds. */}
      {groups.length > 0 && (
        <ChipFilter
          label={ti.categoryLabel}
          value={category || null}
          onChange={(next) => {
            setCategory(next ?? "");
            update({ category: next ?? "" });
          }}
          chips={[
            { key: null, label: ti.allCategories, icon: LayoutGrid, count: found.length },
            ...groups.map((group) => ({
              key: group.id,
              label: group.name,
              icon: LayoutGrid,
              glyph: <IngredientIconChip icon={group.icon} tone={group.iconTone} size="sm" />,
              count: found.filter((item) => item.categoryId === group.id).length,
            })),
          ]}
        />
      )}

      {ofStatus.length > 0 && (
        <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-2">
          <p className="adm-caption tabular-nums" aria-live="polite">
            {filtering ? ti.countOf(shown.length, ofStatus.length) : ti.count(ofStatus.length)}
          </p>
          {filtering && shown.length > 0 && (
            <button type="button" onClick={clear} className="adm-btn adm-btn-ghost adm-btn-sm">
              <X aria-hidden="true" />
              {ti.clearFilters}
            </button>
          )}
        </div>
      )}

      {ofStatus.length === 0 ? (
        <Panel>
          {status === "archived" ? (
            <EmptyState icon={Archive}>{ti.emptyArchived}</EmptyState>
          ) : (
            <EmptyState
              icon={Carrot}
              action={
                <Link href="/ingredients/new" className="adm-btn adm-btn-primary">
                  <Plus aria-hidden="true" />
                  {ti.add}
                </Link>
              }
            >
              {ti.empty}
            </EmptyState>
          )}
        </Panel>
      ) : missing !== "" && statusMissing[missing] === 0 ? (
        // Nothing left to fill in: good news, not a failed search.
        <Panel>
          <EmptyState
            icon={CircleCheck}
            action={
              <button type="button" onClick={clear} className="adm-btn adm-btn-outline">
                {ti.clearFilters}
              </button>
            }
          >
            {missing === "price" ? ti.emptyNoPrice : ti.nutrition.emptyMissing}
          </EmptyState>
        </Panel>
      ) : shown.length === 0 ? (
        <Panel>
          <EmptyState
            icon={Filter}
            action={
              <button type="button" onClick={clear} className="adm-btn adm-btn-outline">
                {ti.clearFilters}
              </button>
            }
          >
            {ti.filteredEmpty}
          </EmptyState>
        </Panel>
      ) : (
        <div className="motion-stagger grid gap-5 max-sm:gap-4">
          {visibleGroups.map((group) => (
            <Panel
              key={group.id || "none"}
              flush
              title={
                <span className="flex items-center gap-2.5">
                  <IngredientIconChip icon={group.icon} tone={group.iconTone} />
                  <span className="min-w-0">{group.name}</span>
                  <span className="adm-count tabular-nums">{group.items.length}</span>
                </span>
              }
              description={group.items.length === 0 ? ti.emptyGroup : undefined}
            >
              {group.items.length > 0 && <GroupTable items={group.items} locale={locale} />}
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}

function GroupTable({ items, locale }: { items: IngredientListItem[]; locale: Locale }) {
  const t = getAdminDictionary(locale);
  const ti = t.ingredients;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm sm:min-w-[44rem]">
        {/* On a phone the rows are stacked blocks with no columns to head: the header is out of the layout (as a
            1 px box its row was still laid out 479 px wide; docs/plans/admin-ux-pass.md, A12). */}
        <thead className="adm-table-head max-sm:hidden">
          <tr>
            <th className="px-4 py-2.5 font-medium">{ti.columns.name}</th>
            <th className="px-4 py-2.5 font-medium">{ti.columns.unit}</th>
            <th className="px-4 py-2.5 font-medium">{ti.nutrition.column}</th>
            <th className="px-4 py-2.5 text-right font-medium">{ti.columns.price}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="adm-row max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-x-3 max-sm:px-4 max-sm:py-3">
              <td className="sm:px-4 sm:py-3">
                <Link href={`/ingredients/${item.id}`} className="flex items-start gap-3">
                  <IngredientIconChip icon={item.icon} tone={item.iconTone} size="sm" />
                  <span className="grid min-w-0 gap-0.5">
                    <span className="flex flex-wrap items-center gap-x-2 font-semibold text-adm-text">
                      {item.title}
                      {item.onSite && (
                        <span title={ti.onSiteTitle} className="inline-flex items-center gap-1 text-[15px] font-medium text-adm-muted">
                          <Globe aria-hidden="true" className="size-3.5" />
                          <span className="max-sm:sr-only">{ti.onSite}</span>
                        </span>
                      )}
                    </span>
                    <span className="text-[16px] text-adm-muted">{item.subtitle}</span>
                    {item.archived && (
                      <Badge tone="neutral" className="mt-1 w-fit">
                        {ti.archivedBadge}
                      </Badge>
                    )}
                  </span>
                </Link>
              </td>
              <td className="text-adm-muted max-sm:hidden sm:px-4 sm:py-3">
                {item.unit}
                {item.pieces !== null && (
                  <span className="block text-[16px]">{ti.piecesText(item.pieces, item.unit)}</span>
                )}
                {item.pieceWeight !== null && <span className="block text-[16px]">{item.pieceWeight}</span>}
              </td>
              <td className="max-sm:hidden sm:px-4 sm:py-3">
                {item.nutrition === null ? (
                  <Badge tone="caution">{ti.nutrition.missing}</Badge>
                ) : (
                  <>
                    <span className="whitespace-nowrap tabular-nums text-adm-text">{item.nutrition.kcal}</span>
                    <span className="block whitespace-nowrap text-[16px] tabular-nums text-adm-muted">
                      {item.nutrition.macros}
                      {item.nutrition.perMl && ` · ${ti.nutrition.perMl}`}
                    </span>
                    {item.needsPieceWeight && (
                      <Badge tone="caution" className="mt-1">
                        {ti.nutrition.missingPieceWeight}
                      </Badge>
                    )}
                  </>
                )}
              </td>
              {/* On a phone the nutrition column is not shown: what is missing is said under the name, on a line of
                  its own across the row (beside a long price the Uzbek "ozuqaviy qiymati yoʻq" pushed the row 6 px
                  past the panel). It starts where the name does: the 28 px chip and its 12 px gap. Drawn after the
                  price (order), and before it in the markup, so the price stays the row's last cell. */}
              {(item.nutrition === null || item.needsPieceWeight) && (
                <td className="order-1 col-span-2 flex flex-wrap gap-1 pl-10 pt-1 sm:hidden">
                  {item.nutrition === null && <Badge tone="caution">{ti.nutrition.missing}</Badge>}
                  {item.needsPieceWeight && <Badge tone="caution">{ti.nutrition.missingPieceWeight}</Badge>}
                </td>
              )}
              <td className="whitespace-nowrap text-right tabular-nums sm:px-4 sm:py-3">
                {item.price ?? <Badge tone="caution">{ti.noPrice}</Badge>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
