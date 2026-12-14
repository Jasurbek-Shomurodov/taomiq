"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useContext, useRef, useState, useTransition, type ReactNode } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { saveMenuBoardDay } from "@/lib/admin/menu-actions";
import {
  boardRows,
  boardSkips,
  buildBoard,
  chooseCycleDish,
  clearDish,
  liveSkips,
  missingPortion,
  programCells,
  type Board,
  type BoardDishFigures,
  type BoardProgram,
  type BoardRow,
  type BoardSkip,
  type CycleRow,
  type CycleSkip,
} from "@/lib/admin/menu-board";
import type { Slot } from "@/lib/data/types";
import { Badge } from "../../../kit/Badge";
import { DishPicker, sameMainDish, type PickerDish } from "../DishPicker";

const GRAMS_MIN = 1;
const GRAMS_MAX = 2000;

type Status = { day: number; kind: "pending" | "ok" | "error"; text: string };

type Editor = {
  open: (day: number, slot: Slot, button: HTMLElement) => void;
  status: Status | null;
  /** The day being saved, or saved and waiting for its rows to come back: its cells are busy. */
  busyDay: number | null;
};

const EditorContext = createContext<Editor>({ open: () => {}, status: null, busyDay: null });

/**
 * Editing in a program's 30 days (docs/plans/menu-board-ux.md, item 9). A meal cell (CycleCell) opens the board's dish
 * picker for that day and meal. A choice puts the dish in the meal for every level of the program that gets it, fits
 * that day's grams for each level to its target (fitProgram, as the board's "Fit grams") when they are still fitted, or
 * else gives only that meal its grams and keeps the ones tuned by hand (chooseCycleDish), and saves the day at once
 * through the board's own save (saveMenuBoardDay), with its check that nobody changed the same meals meanwhile.
 * "Remove dish" in the picker takes the dish off the meal and saves too; "Open the day" goes to the board for grams by
 * hand and per-level dishes. Every action saves, so nothing here is ever unsaved. One save at a time, and after a save
 * that wrote, nothing until the page's rows come back with it (a second choice made from the old rows would look like
 * someone else's change and be refused).
 */
export function CycleEditor({
  locale,
  cycleDays,
  program,
  rows,
  skips,
  dishes,
  children,
}: {
  locale: Locale;
  /** The menu cycle's length, for the picker's repeat rule. */
  cycleDays: number;
  program: BoardProgram;
  /** The program's saved menu rows, every day. */
  rows: CycleRow[];
  /** The program's saved skips, every day. */
  skips: CycleSkip[];
  dishes: PickerDish[];
  children: ReactNode;
}) {
  const router = useRouter();
  const t = getAdminDictionary(locale);
  const m = t.menu;
  const c = m.cycle;
  const [, startTransition] = useTransition();
  const [status, setStatus] = useState<Status | null>(null);
  // In flight: from the press to the answer (a ref, so two quick presses cannot both start).
  const busy = useRef(false);
  const [inFlight, setInFlight] = useState<number | null>(null);
  // Saved, and the page refreshing: the rows and skips the save started from. Locked while they are still the props.
  const [awaiting, setAwaiting] = useState<{ day: number; rows: CycleRow[]; skips: CycleSkip[] } | null>(null);
  const waiting = awaiting !== null && awaiting.rows === rows && awaiting.skips === skips;
  const busyDay = inFlight ?? (waiting ? awaiting.day : null);

  type Target = { day: number; slot: Slot; opened: number };
  const [picking, setPicking] = useState<Target | null>(null);
  const [lastPick, setLastPick] = useState<Target | null>(null);
  const pickerReturn = useRef<HTMLElement | null>(null);

  const figures: ReadonlyMap<string, BoardDishFigures> = new Map(dishes.map((dish) => [dish.id, dish]));
  const levels = program.levels.map((level) => level.id);

  /** A day as saved: its rows and the skips that mean something (liveSkips), as the board starts from them. */
  function savedDay(day: number): { rows: BoardRow[]; skips: BoardSkip[] } {
    const dayRows = rows
      .filter((row) => row.cycle_day === day)
      .map((row) => ({ variant_id: row.variant_id, slot: row.slot, dish_id: row.dish_id, weight_g: row.weight_g }));
    const daySkips = skips.filter((skip) => skip.cycle_day === day).map((skip) => ({ variant_id: skip.variant_id, slot: skip.slot }));
    return { rows: dayRows, skips: liveSkips([program], dayRows, daySkips) };
  }

  /** Changes one day as the board would and saves it at once. */
  function saveDay(day: number, change: (board: Board) => Board) {
    if (busy.current || waiting) return;
    const start = savedDay(day);
    const board = change(buildBoard([program], start.rows, start.skips));
    const missing = missingPortion([program], board);
    if (missing) {
      setStatus({ day, kind: "error", text: m.missingPortion(missing.program.name, missing.level.kcal, m.slots[missing.slot]) });
      return;
    }
    const next = boardRows([program], board);
    if (next.some((row) => !Number.isInteger(row.weight_g) || row.weight_g < GRAMS_MIN || row.weight_g > GRAMS_MAX)) {
      setStatus({ day, kind: "error", text: m.weightRange(GRAMS_MIN, GRAMS_MAX) });
      return;
    }
    busy.current = true;
    setInFlight(day);
    const from = { day, rows, skips };
    setStatus({ day, kind: "pending", text: c.saving(day) });
    startTransition(async () => {
      try {
        const outcome = await saveMenuBoardDay(day, levels, start.rows, next, start.skips, boardSkips([program], board));
        setStatus(
          outcome.error ? { day, kind: "error", text: outcome.error } : { day, kind: "ok", text: outcome.ok ?? m.daySaved(day) },
        );
        // Whenever the database changed (also after an error that came after a write), so the days are current.
        if (outcome.wrote) {
          setAwaiting(from);
          router.refresh();
        }
      } finally {
        busy.current = false;
        setInFlight(null);
      }
    });
  }

  const shown = picking ?? lastPick;
  const cell = shown ? programCells(buildBoard([program], savedDay(shown.day).rows, savedDay(shown.day).skips), program)[shown.slot] : null;

  const editor: Editor = {
    open: (day, slot, button) => {
      if (busy.current || waiting) return;
      pickerReturn.current = button;
      const target = { day, slot, opened: Date.now() };
      setPicking(target);
      setLastPick(target);
    },
    status,
    busyDay,
  };

  return (
    <EditorContext.Provider value={editor}>
      {children}

      {shown && cell && (
        <DishPicker
          key={shown.opened}
          open={picking !== null}
          onClose={() => setPicking(null)}
          returnFocus={pickerReturn}
          locale={locale}
          day={shown.day}
          cycleDays={cycleDays}
          meal={m.slots[shown.slot]}
          program={`${program.name} · ${m.day(shown.day)}`}
          lead={c.pickerLead(shown.day)}
          dishes={dishes}
          current={cell.mixed ? sameMainDish(Object.values(cell.mixed), dishes) : cell.dish}
          // This program only: the other programs' days are theirs.
          others={[]}
          shareByDefault={false}
          canRemove={cell.dish !== null || cell.mixed !== null}
          dayLink={{
            href: `/menu?day=${shown.day}&program=${encodeURIComponent(program.slug || program.id)}`,
            label: c.openDayButton,
          }}
          onChoose={(dishId) => {
            const dish = figures.get(dishId);
            const { day, slot } = shown;
            setPicking(null);
            if (dish) saveDay(day, (board) => chooseCycleDish(board, program, slot, dishId, dish, figures));
          }}
          onRemove={() => {
            const { day, slot } = shown;
            setPicking(null);
            saveDay(day, (board) => clearDish(board, program, slot));
          }}
        />
      )}
    </EditorContext.Provider>
  );
}

/**
 * A cell's layout while stacked and as a table, at the table's stacking width (66 rem; 76 rem past five meals). Stacked,
 * the button is never narrower than its widest word or badge: when that does not fit beside the meal's name (a long
 * name such as "Вечерний перекус", or the "different dishes" badge), it goes under the name instead of over it.
 */
const CELL_NARROW =
  "@max-[66rem]:flex @max-[66rem]:min-w-min @max-[66rem]:flex-1 @max-[66rem]:flex-col @max-[66rem]:items-end @max-[66rem]:justify-start @[66rem]:-mx-2 @[66rem]:block @[66rem]:w-[calc(100%+1rem)] @[66rem]:max-w-none @[66rem]:text-left";
const CELL_WIDE =
  "@max-[76rem]:flex @max-[76rem]:min-w-min @max-[76rem]:flex-1 @max-[76rem]:flex-col @max-[76rem]:items-end @max-[76rem]:justify-start @[76rem]:-mx-2 @[76rem]:block @[76rem]:w-[calc(100%+1rem)] @[76rem]:max-w-none @[76rem]:text-left";

/**
 * One meal of one day in the 30 days: the whole cell is a button that opens the picker. Its content (the dish, its
 * repeat mark) comes from the server page.
 */
export function CycleCell({
  day,
  slot,
  label,
  wide = false,
  children,
}: {
  day: number;
  slot: Slot;
  label: string;
  /** The table has more than five meals: it stacks under 76 rem (.adm-stack-xl), not 66 (cycle/page.tsx). */
  wide?: boolean;
  children: ReactNode;
}) {
  const { open, busyDay } = useContext(EditorContext);
  const saving = busyDay === day;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-busy={saving || undefined}
      onClick={(event) => open(day, slot, event.currentTarget)}
      // Stacked (a narrow panel): the rest of the line beside its meal's name (the cell is a flex row there, see
      // cycle/page.tsx), the words at the right, as tall as its line, so two meals side by side are buttons of one
      // height. As a table: the whole cell, its words where the column's header starts.
      className={`-mr-2 inline-block max-w-[calc(100%+0.5rem)] min-h-[34px] cursor-pointer rounded-adm-btn px-2 py-1.5 align-top text-right transition-colors hover:bg-adm-hover focus-visible:bg-adm-hover aria-busy:cursor-progress aria-busy:opacity-60 pointer-coarse:min-h-11 ${wide ? CELL_WIDE : CELL_NARROW}`}
    >
      {children}
    </button>
  );
}

/** A day's last save in the 30 days, beside the day: saving, saved, or why not. A live region. */
export function CycleDayStatus({ day, locale }: { day: number; locale: Locale }) {
  const { status } = useContext(EditorContext);
  const c = getAdminDictionary(locale).menu.cycle;
  const mine = status?.day === day ? status : null;
  return (
    <span role="status" className="contents">
      {mine?.kind === "pending" && (
        <span className="inline-flex items-center gap-1.5 text-sm text-adm-muted">
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
          {mine.text}
        </span>
      )}
      {mine?.kind === "ok" && <Badge tone="positive">{c.daySavedShort}</Badge>}
      {mine?.kind === "error" && <span className="basis-full text-sm text-pretty text-adm-negative">{mine.text}</span>}
    </span>
  );
}
