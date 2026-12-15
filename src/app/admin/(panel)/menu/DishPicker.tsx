"use client";

import { Dialog } from "@base-ui/react/dialog";
import { CalendarDays, Check, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type RefObject } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { foldSearchText } from "@/lib/admin/dish-status";
import { repeatWindow, servedNear } from "@/lib/admin/menu-board";
import type { Slot } from "@/lib/data/types";
import { Badge } from "../../kit/Badge";
import { CheckRow } from "../../kit/CheckRow";
import { MacroLine } from "../../kit/MacroLine";

/** A dish as the board and its picker show it; the page builds these in the reader's language. */
export type PickerDish = {
  id: string;
  name: string;
  /** The name in a second language (Uzbek for a Russian reader, Russian otherwise); empty when it is the same. */
  alt: string;
  /** Every name of the dish, folded (foldSearchText). */
  search: string;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  /** Default portion, grams. */
  weight: number;
  /** Offered in the picker: switched on and not archived. */
  active: boolean;
  /** A calorie level's recipe copy (migration 0050): its main dish, which the picker shows in its place. Null otherwise. */
  base: string | null;
  /** A recipe copy's calorie level (it goes only on that level's menu); null on a main dish. */
  level: string | null;
  /** The kitchen's dish code (З-31, Г-02; migration 0050): a recipe copy's is shown beside its grams on the board. */
  code?: string | null;
  /** The cycle days the dish is on the saved menu, any program, sorted. */
  days: number[];
  /** The meals the dish is served at on the saved menu (a copy's for its main dish too): the quick search's "this meal". */
  slots: Slot[];
};

/**
 * The dish a meal with different dishes per level shows as its current one, when they are all one main dish (its
 * calorie levels' recipe copies, or the main dish itself): the first of them; else null.
 */
export function sameMainDish(ids: (string | null)[], dishes: readonly PickerDish[]): string | null {
  const byId = new Map(dishes.map((dish) => [dish.id, dish]));
  const present = ids.filter((id): id is string => id !== null);
  const mains = new Set(present.map((id) => byId.get(id)?.base ?? id));
  return mains.size === 1 ? present[0] : null;
}

const enterExit =
  "transition-[opacity,scale] duration-(--duration-base) ease-out-calm data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-(--motion-exit) data-ending-style:ease-exit";

/**
 * The dish picker of one meal of one program (docs/plans/menu-day-board.md): a dialog with a search over the dish's
 * names in every language, each dish with its kcal and macros per 100 g and the cycle days it is already on (marked
 * when that is within 10 days of this day), and ticks for the other programs that get the same dish. Escape, the
 * close button and a click outside close it; focus stays inside and returns to the meal's button (`returnFocus`).
 * Mount it with a key per opening so the search and the ticks start fresh.
 */
export function DishPicker({
  open,
  onClose,
  returnFocus,
  locale,
  day,
  cycleDays,
  meal,
  program,
  lead,
  dishes,
  current,
  others,
  shareByDefault,
  canRemove,
  dayLink,
  onChoose,
  onRemove,
}: {
  open: boolean;
  onClose: () => void;
  returnFocus: RefObject<HTMLElement | null>;
  locale: Locale;
  day: number;
  /** The menu cycle's length: "on the menu less than N days apart" follows its repeat rule (repeatWindow). */
  cycleDays: number;
  meal: string;
  program: string;
  /** Under the title, instead of the day's line (one calorie level's own dish says so). */
  lead?: string;
  dishes: PickerDish[];
  /** The meal's dish now (null when empty or different per level); a recipe copy shows as its main dish. */
  current: string | null;
  /** The other programs, for the "also put in" ticks. */
  /** The other programs; an active one is ticked by default where the meal is shared. */
  others: { id: string; name: string; color: string; active: boolean }[];
  /** Whether the ticks start on (breakfast, lunch and dinner) or off (the snacks). */
  shareByDefault: boolean;
  canRemove: boolean;
  /** A link into the day board beside Close (the 30 days: grams and per-level dishes are edited there). */
  dayLink?: { href: string; label: string };
  onChoose: (dishId: string, alsoFor: string[]) => void;
  onRemove: () => void;
}) {
  const t = getAdminDictionary(locale);
  const m = t.menu;
  const [query, setQuery] = useState("");
  const [also, setAlso] = useState<Set<string>>(() => new Set(shareByDefault ? others.filter((o) => o.active).map((o) => o.id) : []));
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // A calorie level's recipe copy is never offered: its main dish stands for it, and is the current one when the meal
  // holds the copy. Choosing that main dish again keeps the copy (its level's own grams) and changes nothing.
  const chosenId = dishes.find((dish) => dish.id === current)?.base ?? current;
  const keepsCopy = chosenId !== current;
  const words = foldSearchText(query).split(" ").filter(Boolean);
  const shown = dishes.filter(
    (dish) => !dish.base && (dish.active || dish.id === chosenId) && words.every((word) => dish.search.includes(word)),
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className={`fixed inset-0 isolate z-50 bg-adm-scrim ${enterExit}`} />
        <Dialog.Popup
          // A finger opens it: the list first, not the keyboard over it. A pointer or the keyboard: the search.
          initialFocus={() => (window.matchMedia("(pointer: coarse)").matches ? (listRef.current ?? true) : (searchRef.current ?? true))}
          finalFocus={() => {
            const el = returnFocus.current;
            return el && el.isConnected ? el : true;
          }}
          className={`fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[40rem] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-adm-dialog border border-adm-border bg-adm-surface text-adm-text shadow-(--adm-shadow-pop) outline-none data-starting-style:scale-[0.97] data-ending-style:scale-[0.97] ${enterExit}`}
        >
          <div className="grid gap-3 border-b border-adm-border p-4 sm:p-5">
            <div className="grid gap-1">
              <Dialog.Title className="text-lg font-bold tracking-display text-adm-text [overflow-wrap:anywhere]">
                {m.pickerTitle(meal, program)}
              </Dialog.Title>
              <Dialog.Description className="text-sm text-pretty text-adm-muted">{lead ?? m.pickerLead(day)}</Dialog.Description>
            </div>
            {/* The kit's search box (kit/SearchField.tsx, SearchInput), with a ref for the first focus. */}
            <label className="relative block">
              <span className="sr-only">{m.search}</span>
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-adm-muted" />
              <input
                ref={searchRef}
                type="search"
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="search"
                placeholder={m.searchPlaceholder}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="adm-input pl-9"
              />
            </label>
            {others.length > 0 && (
              <fieldset className="grid gap-0.5">
                <legend className="adm-caption mb-1 font-medium">{m.alsoFor}</legend>
                <div className="flex flex-wrap gap-x-5">
                  {others.map((other) => (
                    <CheckRow
                      key={other.id}
                      checked={also.has(other.id)}
                      onChange={(event) => {
                        const next = new Set(also);
                        if (event.target.checked) next.add(other.id);
                        else next.delete(other.id);
                        setAlso(next);
                      }}
                    >
                      <span className="inline-flex items-center gap-2">
                        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: other.color }} />
                        {other.name}
                      </span>
                    </CheckRow>
                  ))}
                </div>
              </fieldset>
            )}
          </div>

          <div ref={listRef} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto outline-none">
            {shown.length === 0 ? (
              <p role="status" className="px-4 py-6 text-sm text-adm-muted sm:px-5">
                {m.noMatches}
              </p>
            ) : (
              <ul aria-label={m.pickerTitle(meal, program)}>
                {shown.map((dish) => {
                  const chosen = dish.id === chosenId;
                  const recent = servedNear(dish.days, day, cycleDays);
                  return (
                    <li key={dish.id} className="border-b border-(--adm-hairline) last:border-b-0">
                      <button
                        type="button"
                        aria-current={chosen ? "true" : undefined}
                        onClick={() => (chosen && keepsCopy ? onClose() : onChoose(dish.id, [...also]))}
                        className={`grid w-full gap-1 px-4 py-3 text-left transition-colors hover:bg-adm-hover focus-visible:bg-adm-hover focus-visible:outline-none sm:px-5 ${
                          chosen ? "bg-adm-accent-tint" : ""
                        }`}
                      >
                        <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                          <span className="min-w-0 font-semibold text-adm-text [overflow-wrap:anywhere]">
                            {chosen && <Check aria-hidden="true" className="mr-1.5 inline size-4 align-[-2px] text-adm-accent-ink" />}
                            {dish.name}
                          </span>
                          <span className="shrink-0 text-sm tabular-nums text-adm-muted">
                            <b className="font-semibold text-adm-text">
                              {dish.kcal} {t.common.kcal}
                            </b>{" "}
                            {m.per100}
                          </span>
                        </span>
                        {dish.alt && <span className="text-sm text-adm-muted [overflow-wrap:anywhere]">{dish.alt}</span>}
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-adm-muted tabular-nums">
                          <span>
                            <MacroLine protein={dish.protein} fat={dish.fat} carbs={dish.carbs} labels={t.common} />
                          </span>
                          <span>{dish.days.length > 0 ? m.servedOn(dish.days.join(", ")) : m.notOnMenu}</span>
                          {recent && <Badge tone="caution">{m.recent(repeatWindow(cycleDays))}</Badge>}
                          {chosen && <Badge tone="accent">{m.current}</Badge>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-adm-border p-4 sm:px-5">
            {canRemove ? (
              <button type="button" onClick={onRemove} className="adm-btn adm-btn-ghost adm-btn-danger">
                <Trash2 aria-hidden="true" />
                {m.removeDish}
              </button>
            ) : (
              <span />
            )}
            <span className="flex flex-wrap items-center gap-2">
              {dayLink && (
                <Link href={dayLink.href} className="adm-btn adm-btn-ghost">
                  <CalendarDays aria-hidden="true" />
                  {dayLink.label}
                </Link>
              )}
              <Dialog.Close className="adm-btn adm-btn-outline">{m.close}</Dialog.Close>
            </span>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
