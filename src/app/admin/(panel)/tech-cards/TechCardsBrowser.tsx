"use client";

import { ClipboardList, Filter, Printer, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import { formatSum, type Locale } from "@/i18n/config";
import { foldSearchText } from "@/lib/admin/dish-status";
import { formatMacro, type CardNutritionState } from "@/lib/admin/nutrition";
import {
  TECH_CARD_FILTERS,
  isCardReady,
  isCostState,
  isRecipeState,
  isTechCardFilter,
  type CostState,
  type RecipeState,
  type TechCardFilter,
} from "@/lib/admin/tech-cards";
import { Badge, type Tone } from "../../kit/Badge";
import { CheckBox, CheckRow } from "../../kit/CheckRow";
import { EmptyState } from "../../kit/EmptyState";
import { Panel } from "../../kit/Panel";
import { SearchInput } from "../../kit/SearchField";

/** One dish as the list needs it; the server page builds these. Costs only for owners and managers. */
export type TechCardItem = {
  id: string;
  title: string;
  subtitle: string;
  /** The names in all three languages, folded (foldSearchText). */
  search: string;
  /** The cost state (owners and managers) or the recipe state (the kitchen). */
  state: CostState | RecipeState;
  recipeReady: boolean;
  lines: number;
  batchOutputG: number | null;
  weight: number;
  verified: boolean;
  cost100: number | null;
  costPortion: number | null;
  /**
   * The card's nutrition (every staff member): its state, kcal per 100 g when known, whether the dish follows the card.
   * Null when it could not be read.
   */
  nutrition: { state: CardNutritionState; kcal100: number | null; fromCard: boolean } | null;
};

const NUTRITION_TONE: Record<CardNutritionState, Tone> = {
  none: "neutral",
  empty: "caution",
  nutrition: "caution",
  piece: "caution",
  range: "negative",
  ok: "positive",
};

const STATE_TONE: Record<CostState | RecipeState, Tone> = {
  none: "neutral",
  empty: "caution",
  unit: "negative",
  price: "caution",
  ok: "positive",
  ready: "positive",
};

/*
 * Room for the dish name (docs/plans/admin-ux-pass.md, W4). Up to a 1599 px window the table is about as wide as its
 * columns' unbreakable content, so a hard minimum on the name would make the table scroll sideways. Instead the name
 * column asks for 16 rem (a preferred width: it takes any slack first and never forces a scroll) and the number
 * columns sit closer together from lg up; the last one keeps its 16 px to the panel's edge. From 100 rem the table
 * has room to spare and lays itself out.
 *
 * In a panel narrower than its eight columns need (76 rem since the text grew a pixel and became Inter, slices 6 and
 * 8; it was 66: a phone, a tablet, a 1440 px laptop) the table never scrolls sideways (slice 5, A5): each dish is a
 * stacked row from the same markup (admin.css, .adm-stack-xl): the tick, the names, the badges, then the figures as
 * label–value pairs.
 */
const NUMBER_CELL = "lg:px-2.5";
const LAST_NUMBER_CELL = "lg:pl-2.5";

function writeAddress({ q, status }: { q: string; status: TechCardFilter | null }) {
  const url = new URL(window.location.href);
  if (q) url.searchParams.set("q", q);
  else url.searchParams.delete("q");
  if (status) url.searchParams.set("status", status);
  else url.searchParams.delete("status");
  window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

/**
 * The tech cards list: search over the names in any language, the All / Ready / Not complete filter (?q=, ?status=,
 * kept in the address as on the dishes list), and a table of dishes with their card state. Ticking dishes and pressing
 * Print opens the print view of those cards (a plain GET form, so it works before the scripts run too). Uses
 * useSearchParams: the page renders it inside <Suspense>.
 */
export function TechCardsBrowser({ items, stock, locale }: { items: TechCardItem[]; stock: boolean; locale: Locale }) {
  const t = getAdminDictionary(locale);
  const tc = t.techCards;
  const searchParams = useSearchParams();
  const statusParam = searchParams.get("status") ?? "";
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [status, setStatus] = useState<TechCardFilter | null>(isTechCardFilter(statusParam) ? statusParam : null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const selectAllId = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const words = foldSearchText(query).split(" ").filter(Boolean);
  const shown = items.filter((item) => {
    const ready = isCardReady(item.state);
    if (status === "ready" && !ready) return false;
    if (status === "incomplete" && ready) return false;
    return words.every((word) => item.search.includes(word));
  });
  const shownIds = new Set(shown.map((item) => item.id));
  const filtering = status !== null || words.length > 0;

  function changeQuery(next: string) {
    setQuery(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => writeAddress({ q: next.trim(), status }), 250);
  }

  function changeStatus(next: TechCardFilter | null) {
    setStatus(next);
    clearTimeout(timer.current);
    writeAddress({ q: query.trim(), status: next });
  }

  function clearFilters() {
    setQuery("");
    setStatus(null);
    clearTimeout(timer.current);
    writeAddress({ q: "", status: null });
  }

  function toggle(id: string, on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  const allShownSelected = shown.length > 0 && shown.every((item) => selected.has(item.id));
  function toggleAll(on: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      for (const item of shown) {
        if (on) next.add(item.id);
        else next.delete(item.id);
      }
      return next;
    });
  }

  const sum = (value: number | null) => (value === null ? "—" : `${formatSum(value)} ${t.common.currency}`);
  const stateLabel = (state: CostState | RecipeState) =>
    stock ? (isCostState(state) ? tc.costStates[state] : "—") : isRecipeState(state) ? tc.recipeStates[state] : "—";

  if (items.length === 0) {
    return (
      <Panel>
        <EmptyState
          icon={ClipboardList}
          action={
            <Link href="/dishes/new" className="adm-btn adm-btn-primary">
              {t.dishes.add}
            </Link>
          }
        >
          {tc.empty}
        </EmptyState>
      </Panel>
    );
  }

  return (
    <form action="/tech-cards/print" method="get" className="grid gap-4">
      <Panel as="div" className="flex flex-wrap items-center gap-3">
        <SearchInput
          label={tc.searchLabel}
          placeholder={tc.searchPlaceholder}
          value={query}
          onChange={(event) => changeQuery(event.target.value)}
          maxLength={80}
          enterKeyHint="search"
          className="w-full sm:w-auto sm:min-w-56 sm:flex-1"
          // Enter in the search box must not send the print form.
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
        <div role="group" aria-label={tc.filterLabel} className="adm-segmented">
          <button type="button" aria-pressed={status === null} onClick={() => changeStatus(null)}>
            {tc.filters.all}
          </button>
          {TECH_CARD_FILTERS.map((key) => (
            <button key={key} type="button" aria-pressed={status === key} onClick={() => changeStatus(key)}>
              {tc.filters[key]}
            </button>
          ))}
        </div>
      </Panel>

      <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-2">
        <p className="adm-caption tabular-nums" aria-live="polite">
          {filtering ? tc.countOf(shown.length, items.length) : tc.count(items.length)}
        </p>
        {filtering && (
          <button type="button" onClick={clearFilters} className="adm-btn adm-btn-ghost adm-btn-sm">
            <X aria-hidden="true" />
            {tc.clearFilters}
          </button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {stock && (
            <CheckRow name="cost" value="1">
              {tc.printWithCost}
            </CheckRow>
          )}
          <button type="submit" disabled={selected.size === 0} className="adm-btn adm-btn-outline adm-btn-sm">
            <Printer aria-hidden="true" />
            {selected.size > 0 ? tc.printSelected(selected.size) : tc.printPick}
          </button>
        </div>
      </div>

      {/* Ticked dishes the filter hides now still go to the print view. */}
      {[...selected]
        .filter((id) => !shownIds.has(id))
        .map((id) => (
          <input key={id} type="hidden" name="id" value={id} />
        ))}

      {shown.length === 0 ? (
        <Panel>
          <EmptyState
            icon={Filter}
            action={
              <button type="button" onClick={clearFilters} className="adm-btn adm-btn-outline">
                {tc.clearFilters}
              </button>
            }
          >
            {tc.filteredEmpty}
          </EmptyState>
        </Panel>
      ) : (
        <Panel flush className="@container overflow-x-auto">
          <table className="adm-stack-xl w-full text-left text-sm">
            <thead className="adm-table-head">
              <tr>
                {/* The tick's 44 px square (kit/CheckRow.tsx, CheckBox) fills the cell; the box inside it starts on
                    the panel's 16 px edge like the text of the other columns. */}
                <th data-cell="tick" className="w-11 py-0 pl-[3px] pr-0">
                  <CheckBox
                    id={selectAllId}
                    aria-label={tc.selectAll}
                    checked={allShownSelected}
                    onChange={(event) => toggleAll(event.target.checked)}
                  />
                  {/* Stacked, there is no header row to say what the lone tick does: its words show beside it. */}
                  <label htmlFor={selectAllId} className="adm-stack-only cursor-pointer py-2.5 font-medium">
                    {tc.selectAll}
                  </label>
                </th>
                <th className="px-4 py-2.5 font-medium lg:max-[100rem]:w-64">{tc.columns.dish}</th>
                <th className="px-4 py-2.5 font-medium">{tc.columns.state}</th>
                <th className="px-4 py-2.5 font-medium">{tc.nutrition.column}</th>
                <th className={`whitespace-nowrap px-4 py-2.5 text-right font-medium ${NUMBER_CELL}`}>{tc.columns.lines}</th>
                <th className={`whitespace-nowrap px-4 py-2.5 text-right font-medium ${stock ? NUMBER_CELL : LAST_NUMBER_CELL}`}>{tc.columns.batch}</th>
                {stock && <th className={`whitespace-nowrap px-4 py-2.5 text-right font-medium ${NUMBER_CELL}`}>{tc.columns.cost100}</th>}
                {stock && <th className={`whitespace-nowrap px-4 py-2.5 text-right font-medium ${LAST_NUMBER_CELL}`}>{tc.columns.costPortion}</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((item) => (
                <tr key={item.id} className="adm-row">
                  <td data-cell="tick" className="py-0 pl-[3px] pr-0">
                    <CheckBox
                      name="id"
                      value={item.id}
                      aria-label={tc.selectOne(item.title)}
                      checked={selected.has(item.id)}
                      onChange={(event) => toggle(item.id, event.target.checked)}
                    />
                  </td>
                  <td data-cell="lead" className="px-4 py-3">
                    <Link href={`/tech-cards/${item.id}`} className="block">
                      <span className="block font-semibold text-adm-text hover:underline">{item.title}</span>
                      <span className="block text-[16px] text-adm-muted">{item.subtitle}</span>
                    </Link>
                  </td>
                  <td data-cell="wide" className="px-4 py-3">
                    <span className="flex flex-wrap gap-1.5">
                      <Badge tone={STATE_TONE[item.state]} status>
                        {stateLabel(item.state)}
                      </Badge>
                      {item.verified && !isCardReady(item.state) && (
                        <Badge tone="caution">{tc.verifiedNotReady}</Badge>
                      )}
                    </span>
                  </td>
                  <td data-label={tc.nutrition.column} className="px-4 py-3">
                    {item.nutrition === null ? (
                      <span className="text-adm-muted">—</span>
                    ) : (
                      <>
                        <Badge tone={NUTRITION_TONE[item.nutrition.state]} status>
                          {tc.nutrition.states[item.nutrition.state]}
                        </Badge>
                        {item.nutrition.kcal100 !== null && (
                          <span className="adm-caption block whitespace-nowrap tabular-nums">
                            {tc.nutrition.kcal100(formatMacro(item.nutrition.kcal100))}
                          </span>
                        )}
                        {item.nutrition.fromCard && <span className="adm-caption block">{tc.nutrition.fromCardMark}</span>}
                      </>
                    )}
                  </td>
                  <td data-label={tc.columns.lines} className={`px-4 py-3 text-right tabular-nums ${NUMBER_CELL}`}>{item.lines || "—"}</td>
                  <td
                    data-label={tc.columns.batch}
                    className={`whitespace-nowrap px-4 py-3 text-right tabular-nums ${stock ? NUMBER_CELL : LAST_NUMBER_CELL}`}
                  >
                    {item.batchOutputG === null ? "—" : `${formatSum(item.batchOutputG)} ${t.common.g}`}
                  </td>
                  {stock && (
                    <td data-label={tc.columns.cost100} className={`whitespace-nowrap px-4 py-3 text-right tabular-nums ${NUMBER_CELL}`}>
                      {sum(item.cost100)}
                    </td>
                  )}
                  {stock && (
                    <td
                      data-label={tc.columns.costPortion}
                      className={`whitespace-nowrap px-4 py-3 text-right tabular-nums ${LAST_NUMBER_CELL}`}
                    >
                      {sum(item.costPortion)}
                      <span className="adm-caption block">{tc.portionOf(item.weight)}</span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </form>
  );
}
