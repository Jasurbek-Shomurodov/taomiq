"use client";

import { Popover } from "@base-ui/react/popover";
import { Check, Copy, ListFilter, Search, Trash2 } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { foldSearchText } from "@/lib/admin/dish-status";
import { repeatWindow, servedNear } from "@/lib/admin/menu-board";
import type { Slot } from "@/lib/data/types";
import { Badge } from "../../kit/Badge";
import type { PickerDish } from "./DishPicker";
import { readRecentDishes } from "./recent-dishes";

/** At most this many recent dishes head the list. */
const RECENT = 5;

type Group = { key: string; label: string; dishes: PickerDish[] };

/**
 * The quick dish search of one meal (docs/plans/menu-editing-ease.md, item 2): the dish button opens it in place, a
 * combobox over the dishes' names in every language. With nothing typed the list starts with the dishes this browser
 * chose last (recent-dishes.ts), then the dishes already served at this meal on the menu, then the rest; typing
 * filters all three. ↑ ↓ move, Enter chooses, Escape closes and gives focus back to the dish button. The full picker,
 * with each dish's macros and menu days, is one press away ("All dishes"), and so are Remove and, where given, Copy.
 *
 * As the full picker, it offers main dishes only (a calorie level's recipe copy is its main dish), and choosing the
 * main dish of the copies a meal holds again changes nothing. `others`: the "also in" ticks of the board's picker,
 * ticked by default where the meal is shared.
 */
export function QuickDish({
  open,
  anchor,
  onClose,
  locale,
  day,
  cycleDays,
  slot,
  meal,
  program,
  dishes,
  current,
  others,
  shareByDefault,
  canRemove,
  onChoose,
  onRemove,
  onAll,
  extra,
}: {
  open: boolean;
  /** The dish button it opens from, which gets focus back. */
  anchor: HTMLElement | null;
  /** `pressedAnchor`: closed by a press on the dish button itself (its click should not open it again). */
  onClose: (pressedAnchor: boolean) => void;
  locale: Locale;
  day: number;
  cycleDays: number;
  slot: Slot;
  meal: string;
  program: string;
  dishes: PickerDish[];
  /** The meal's dish now (a recipe copy shows as its main dish); null when empty or different per level. */
  current: string | null;
  others: { id: string; name: string; color: string; active: boolean }[];
  shareByDefault: boolean;
  canRemove: boolean;
  onChoose: (dishId: string, alsoFor: string[]) => void;
  onRemove: () => void;
  /** Opens the full picker in its place. */
  onAll: () => void;
  /** More actions for the footer (the 30 days: copy the meal to other days). */
  extra?: { label: string; onClick: () => void };
}) {
  const t = getAdminDictionary(locale);
  const m = t.menu;
  const e = m.edit;
  const id = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [also, setAlso] = useState<Set<string>>(() => new Set(shareByDefault ? others.filter((o) => o.active).map((o) => o.id) : []));
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Leaving for the full picker: the dialog takes the focus, not the dish button.
  const toAll = useRef(false);
  const [recent] = useState<string[]>(() => (typeof window === "undefined" ? [] : readRecentDishes()));

  const chosenId = dishes.find((dish) => dish.id === current)?.base ?? current;
  const keepsCopy = chosenId !== current;

  const groups: Group[] = (() => {
    const words = foldSearchText(query).split(" ").filter(Boolean);
    const offered = dishes.filter(
      (dish) => !dish.base && (dish.active || dish.id === chosenId) && words.every((word) => dish.search.includes(word)),
    );
    const byId = new Map(offered.map((dish) => [dish.id, dish]));
    const first = recent.map((rid) => byId.get(rid)).filter((dish): dish is PickerDish => dish !== undefined).slice(0, RECENT);
    const taken = new Set(first.map((dish) => dish.id));
    const same = offered.filter((dish) => !taken.has(dish.id) && dish.slots.includes(slot));
    for (const dish of same) taken.add(dish.id);
    const rest = offered.filter((dish) => !taken.has(dish.id));
    return [
      { key: "recent", label: e.quickRecent, dishes: first },
      { key: "same", label: e.quickSameMeal(meal), dishes: same },
      { key: "rest", label: e.quickOthers, dishes: rest },
    ].filter((group) => group.dishes.length > 0);
  })();
  const flat = groups.flatMap((group) => group.dishes);
  const at = flat.length === 0 ? -1 : Math.min(active, flat.length - 1);
  const optionId = (index: number) => `${id}-o${index}`;

  function choose(dish: PickerDish) {
    if (dish.id === chosenId && keepsCopy) onClose(false);
    else onChoose(dish.id, [...also]);
  }

  function move(to: number) {
    if (flat.length === 0) return;
    const next = (to + flat.length) % flat.length;
    setActive(next);
    document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      move(at + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(at - 1);
    } else if (event.key === "Home" && event.ctrlKey) {
      event.preventDefault();
      move(0);
    } else if (event.key === "End" && event.ctrlKey) {
      event.preventDefault();
      move(flat.length - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (at >= 0) choose(flat[at]);
    }
  }

  let index = -1;
  const label = e.quickAria(meal, program);

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next, details) => {
        if (next) return;
        const target = details.event?.target;
        onClose(details.reason === "outside-press" && !!anchor && target instanceof Node && anchor.contains(target));
      }}
    >
      <Popover.Portal>
        {/* A phone: a sheet at the top of the screen over a scrim, room for the list above the keyboard. */}
        <Popover.Backdrop className="fixed inset-0 z-50 bg-adm-scrim transition-opacity duration-(--motion-fast) data-ending-style:opacity-0 data-starting-style:opacity-0 sm:hidden" />
        <Popover.Positioner
          anchor={anchor}
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 outline-none max-sm:!fixed max-sm:!top-3 max-sm:!right-3 max-sm:!left-3 max-sm:![transform:none]"
        >
          <Popover.Popup
            aria-label={label}
            // A finger opens it: the list first, not the keyboard over it. A pointer or the keyboard: the search.
            initialFocus={(type) => (type === "touch" ? (listRef.current ?? true) : (inputRef.current ?? true))}
            finalFocus={() => {
              if (toAll.current) return false;
              return anchor && anchor.isConnected ? anchor : true;
            }}
            className="flex max-h-[min(30rem,var(--available-height))] w-[min(26rem,calc(100vw-1.5rem))] origin-(--transform-origin) max-sm:max-h-[min(36rem,calc(100dvh-1.5rem))] max-sm:w-full max-sm:origin-top flex-col overflow-hidden rounded-adm-card border border-adm-border bg-adm-surface text-adm-text shadow-(--adm-shadow-pop) outline-none transition-[opacity,scale] duration-(--motion-fast) ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0"
          >
            <div className="border-b border-adm-border p-2">
              <label className="relative block">
                <span className="sr-only">{m.search}</span>
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-adm-muted" />
                <input
                  ref={inputRef}
                  role="combobox"
                  aria-expanded="true"
                  aria-controls={`${id}-list`}
                  aria-autocomplete="list"
                  aria-activedescendant={at >= 0 ? optionId(at) : undefined}
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  enterKeyHint="go"
                  placeholder={e.quickPlaceholder}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActive(0);
                  }}
                  onKeyDown={onKeyDown}
                  className="adm-input adm-input-compact w-full pl-9"
                />
              </label>
            </div>

            <div ref={listRef} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 outline-none">
              {flat.length === 0 ? (
                <p role="status" className="px-3 py-4 text-sm text-adm-muted">
                  {m.noMatches}
                </p>
              ) : (
                <div role="listbox" id={`${id}-list`} aria-label={label}>
                  {groups.map((group) => (
                    <div key={group.key} role="group" aria-labelledby={`${id}-${group.key}`}>
                      <div id={`${id}-${group.key}`} role="presentation" className="adm-micro px-3 pt-2.5 pb-1">
                        {group.label}
                      </div>
                      {group.dishes.map((dish) => {
                        index += 1;
                        const mine = index;
                        const chosen = dish.id === chosenId;
                        const near = servedNear(dish.days, day, cycleDays);
                        return (
                          <div
                            key={dish.id}
                            id={optionId(mine)}
                            role="option"
                            aria-selected={mine === at}
                            aria-current={chosen ? "true" : undefined}
                            // Keeps the focus in the search while the pointer chooses.
                            onMouseDown={(event) => event.preventDefault()}
                            onMouseMove={() => mine !== at && setActive(mine)}
                            onClick={() => choose(dish)}
                            className={`grid min-h-10 cursor-pointer gap-0.5 rounded-adm-btn px-3 py-2 text-sm pointer-coarse:min-h-11 ${
                              mine === at ? "bg-adm-hover" : ""
                            } ${chosen ? "font-semibold" : ""}`}
                          >
                            <span className="flex items-baseline justify-between gap-3">
                              <span className="min-w-0 font-medium [overflow-wrap:anywhere]">
                                {chosen && <Check aria-hidden="true" className="mr-1 inline size-4 align-[-3px] text-adm-accent-ink" />}
                                {dish.name}
                              </span>
                              <span className="shrink-0 text-xs text-adm-muted tabular-nums">
                                {dish.kcal} {t.common.kcal} · {m.per100}
                              </span>
                            </span>
                            {(near || chosen) && (
                              <span className="flex flex-wrap gap-1.5">
                                {near && <Badge tone="caution">{m.recent(repeatWindow(cycleDays))}</Badge>}
                                {chosen && <Badge tone="accent">{m.current}</Badge>}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {others.length > 0 && (
              <fieldset className="flex flex-wrap items-center gap-x-4 border-t border-adm-border px-3 py-1">
                <legend className="sr-only">{m.alsoFor}</legend>
                <span aria-hidden="true" className="text-sm text-adm-muted">
                  {e.quickAlso}
                </span>
                {others.map((other) => (
                  <label key={other.id} className="adm-check-row min-h-9 text-sm pointer-coarse:min-h-11">
                    <input
                      type="checkbox"
                      className="adm-check"
                      checked={also.has(other.id)}
                      onChange={(event) => {
                        const next = new Set(also);
                        if (event.target.checked) next.add(other.id);
                        else next.delete(other.id);
                        setAlso(next);
                      }}
                    />
                    <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: other.color }} />
                      {other.name}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}

            <div className="flex flex-wrap items-center gap-1 border-t border-adm-border p-1.5">
              <FooterButton
                label={e.quickAll}
                title={e.quickAllAria}
                icon={<ListFilter aria-hidden="true" />}
                onClick={() => {
                  toAll.current = true;
                  onAll();
                }}
              />
              {extra && <FooterButton label={extra.label} icon={<Copy aria-hidden="true" />} onClick={extra.onClick} />}
              {canRemove && (
                <button type="button" onClick={onRemove} className="adm-btn adm-btn-ghost adm-btn-sm adm-btn-danger ml-auto">
                  <Trash2 aria-hidden="true" />
                  {m.removeDish}
                </button>
              )}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function FooterButton({ label, title, icon, onClick }: { label: string; title?: string; icon: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title={title} className="adm-btn adm-btn-ghost adm-btn-sm">
      {icon}
      {label}
    </button>
  );
}
