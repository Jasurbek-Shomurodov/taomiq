"use client";

import { Archive, CookingPot, Filter, Plus, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { foldSearchText } from "@/lib/admin/dish-status";
import { EQUIPMENT_STATUSES, type EquipmentStatus } from "@/lib/admin/equipment";
import { Badge } from "../../kit/Badge";
import { EmptyState } from "../../kit/EmptyState";
import { Panel } from "../../kit/Panel";
import { SearchInput } from "../../kit/SearchField";
import { CountControl } from "./CountControl";

/** One item as the cards need it; the server page builds these. */
export type EquipmentListItem = {
  id: string;
  name: string;
  count: number;
  note: string;
  photo: string | null;
  /** "Counted 25 Nov 2026, 14:05 · Aziz", already worded. */
  counted: string;
  /** Name and note, folded (foldSearchText). */
  search: string;
  archived: boolean;
};

type Filters = { q: string; status: EquipmentStatus };

/** Puts the filters in the address (history.replaceState: no server round trip), so a reload shows the same list. */
function writeAddress({ q, status }: Filters) {
  const url = new URL(window.location.href);
  const set = (key: string, value: string) => (value ? url.searchParams.set(key, value) : url.searchParams.delete(key));
  set("q", q);
  set("status", status === "active" ? "" : status);
  window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

/**
 * The register: the toolbar (docs/plans/warm-wide-motion.md, slice 7) with search over names and notes taking the
 * row, In use / Archive and "Add" at its right end, then photo cards (as the dishes': 16:10, a warm placeholder
 * without a photo) with the name, the note and who counted last, the quick count control at the card's foot. A card
 * opens its item and lifts under the pointer; the cards rise in one after another. Filtered here; the whole register
 * comes from the server.
 */
export function EquipmentBrowser({
  items,
  initial,
  locale,
}: {
  items: EquipmentListItem[];
  initial: Filters;
  locale: Locale;
}) {
  const t = getAdminDictionary(locale);
  const te = t.equipment;
  const [query, setQuery] = useState(initial.q);
  const [status, setStatus] = useState<EquipmentStatus>(initial.status);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function update(next: Partial<Filters>, debounce = false) {
    const filters = { q: query.trim(), status, ...next };
    if (next.q !== undefined) filters.q = next.q.trim();
    clearTimeout(timer.current);
    if (debounce) timer.current = setTimeout(() => writeAddress(filters), 250);
    else writeAddress(filters);
  }

  const words = foldSearchText(query).split(" ").filter(Boolean);
  const ofStatus = items.filter((item) => item.archived === (status === "archived"));
  const shown = ofStatus.filter((item) => words.every((word) => item.search.includes(word)));
  const filtering = words.length > 0;
  const counts = {
    active: items.filter((item) => !item.archived).length,
    archived: items.filter((item) => item.archived).length,
  };

  function clear() {
    setQuery("");
    update({ q: "" });
  }

  return (
    <>
      <div className="adm-list-toolbar">
        <SearchInput
          label={te.searchLabel}
          placeholder={te.searchPlaceholder}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            update({ q: event.target.value }, true);
          }}
          maxLength={80}
          enterKeyHint="search"
          className="w-full sm:w-auto sm:min-w-[22rem] sm:flex-1"
        />
        <div role="group" aria-label={te.statusAria} className="adm-segmented">
          {EQUIPMENT_STATUSES.map((key) => (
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
              {te.statuses[key]}
              <span className="adm-count">{counts[key]}</span>
            </button>
          ))}
        </div>
        <Link href="/equipment/new" title={te.add} className="adm-btn adm-btn-primary ml-auto">
          <Plus aria-hidden="true" />
          <span className="max-sm:sr-only">{te.add}</span>
        </Link>
      </div>

      {ofStatus.length > 0 && (
        <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-2">
          <p className="adm-caption tabular-nums" aria-live="polite">
            {filtering ? te.countOf(shown.length, ofStatus.length) : te.count(ofStatus.length)}
          </p>
          {filtering && shown.length > 0 && (
            <button type="button" onClick={clear} className="adm-btn adm-btn-ghost adm-btn-sm">
              <X aria-hidden="true" />
              {te.clearSearch}
            </button>
          )}
        </div>
      )}

      {ofStatus.length === 0 ? (
        <Panel>
          {status === "archived" ? (
            <EmptyState icon={Archive}>{te.emptyArchived}</EmptyState>
          ) : (
            <EmptyState
              icon={CookingPot}
              action={
                <Link href="/equipment/new" className="adm-btn adm-btn-primary">
                  <Plus aria-hidden="true" />
                  {te.add}
                </Link>
              }
            >
              {te.empty}
            </EmptyState>
          )}
        </Panel>
      ) : shown.length === 0 ? (
        <Panel>
          <EmptyState
            icon={Filter}
            action={
              <button type="button" onClick={clear} className="adm-btn adm-btn-outline">
                {te.clearSearch}
              </button>
            }
          >
            {te.filteredEmpty}
          </EmptyState>
        </Panel>
      ) : (
        <ul className="adm-card-grid motion-stagger">
          {shown.map((item) => (
            <li key={item.id} className="min-w-0">
              <article className="adm-panel adm-panel-flush adm-card-link adm-photo-card">
                {/* The photo and the words are one link, named by the name alone. */}
                <Link href={`/equipment/${item.id}`} className="adm-photo-card-main" aria-labelledby={`equipment-${item.id}`}>
                  <span className="adm-photo">
                    {item.photo ? (
                      <Image
                        src={item.photo}
                        alt=""
                        fill
                        sizes="(min-width: 120rem) 20vw, (min-width: 64rem) 25vw, (min-width: 40rem) 50vw, 100vw"
                        className="object-cover"
                      />
                    ) : (
                      <span className="adm-photo-empty" aria-hidden="true">
                        <span>
                          <CookingPot />
                        </span>
                      </span>
                    )}
                  </span>
                  <div className="adm-photo-card-body">
                    <div className="flex items-start justify-between gap-3">
                      <h3
                        id={`equipment-${item.id}`}
                        className="min-w-0 font-semibold leading-snug text-adm-text [overflow-wrap:anywhere]"
                      >
                        {item.name}
                      </h3>
                      {item.archived && (
                        <Badge tone="neutral" className="shrink-0">
                          {te.archivedBadge}
                        </Badge>
                      )}
                    </div>
                    {item.note && <p className="text-[16px] text-adm-muted [overflow-wrap:anywhere]">{item.note}</p>}
                    <p className="adm-caption tabular-nums">{item.counted}</p>
                  </div>
                </Link>
                <div className="adm-photo-card-foot">
                  {item.archived ? (
                    <p className="px-1 text-sm tabular-nums text-adm-text">
                      <span className="text-adm-muted">{te.countLabel}: </span>
                      <b className="font-semibold">{item.count}</b>
                    </p>
                  ) : (
                    <CountControl id={item.id} name={item.name} count={item.count} locale={locale} />
                  )}
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
