"use client";

import { CopyPlus, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useRef, useState, useTransition, type ReactNode } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { saveMenuBoardDay } from "@/lib/admin/menu-actions";
import {
  BOARD_GRAMS,
  boardRows,
  boardSkips,
  buildBoard,
  chooseCycleDish,
  clearDish,
  levelRecipesOf,
  liveSkips,
  missingPortion,
  programCells,
  rowsKey,
  skipsKey,
  type Board,
  type BoardDishFigures,
  type BoardProgram,
  type BoardRow,
  type BoardSkip,
  type CycleRow,
  type CycleSkip,
} from "@/lib/admin/menu-board";
import { SLOTS, type Slot } from "@/lib/data/types";
import { Badge } from "../../../kit/Badge";
import { Toast, type ToastMessage } from "../../../kit/Toast";
import { CopyDialog } from "../CopyDialog";
import { DishPicker, sameMainDish, type PickerDish } from "../DishPicker";
import { QuickDish } from "../QuickDish";
import { rememberDish } from "../recent-dishes";

const [GRAMS_MIN, GRAMS_MAX] = BOARD_GRAMS;

type Status = { day: number; kind: "pending" | "ok" | "error"; text: string };

/** A new key for each opening of the picker, the quick search or the copy dialog. Called from event handlers only. */
let openings = 0;
const nextOpening = () => ++openings;

type Editor = {
  open: (day: number, slot: Slot, button: HTMLElement) => void;
  /** "Copy day to…" of one day (docs/plans/menu-editing-ease.md, item 5). */
  copyDay: (day: number, button: HTMLElement) => void;
  status: Status | null;
  /** The day being saved, or saved and waiting for its rows to come back: its cells are busy. */
  busyDay: number | null;
};

const EditorContext = createContext<Editor>({ open: () => {}, copyDay: () => {}, status: null, busyDay: null });

/** A saved day's rows and skips. */
type Day = { rows: BoardRow[]; skips: BoardSkip[] };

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
 *
 * Easier editing (docs/plans/menu-editing-ease.md): a cell opens the quick type-ahead dish search in place (the full
 * picker one press away, and "Copy to other days" for the meal), each save shows a toast with Undo for 10 s (the day
 * goes back to what that save started from, through the same save and check), and each day can be copied to others.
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
  // A copy waits for every day: day 0 marks no cell busy but locks them all.
  const [awaiting, setAwaiting] = useState<{ day: number; rows: CycleRow[]; skips: CycleSkip[] } | null>(null);
  const waiting = awaiting !== null && awaiting.rows === rows && awaiting.skips === skips;
  const busyDay = inFlight ?? (waiting ? awaiting.day : null);

  type Target = { day: number; slot: Slot; opened: number };
  const [picking, setPicking] = useState<Target | null>(null);
  const [lastPick, setLastPick] = useState<Target | null>(null);
  const pickerReturn = useRef<HTMLElement | null>(null);

  const figures: ReadonlyMap<string, BoardDishFigures> = new Map(dishes.map((dish) => [dish.id, dish]));
  // A level that has its own recipe copy of a dish (migration 0050) gets it, not the main dish, as on the board.
  const recipes = levelRecipesOf(dishes);
  const levels = program.levels.map((level) => level.id);

  /** A day as saved: its rows and the skips that mean something (liveSkips), as the board starts from them. */
  function savedDay(day: number): { rows: BoardRow[]; skips: BoardSkip[] } {
    const dayRows = rows
      .filter((row) => row.cycle_day === day)
      .map((row) => ({ variant_id: row.variant_id, slot: row.slot, dish_id: row.dish_id, weight_g: row.weight_g }));
    const daySkips = skips.filter((skip) => skip.cycle_day === day).map((skip) => ({ variant_id: skip.variant_id, slot: skip.slot }));
    return { rows: dayRows, skips: liveSkips([program], dayRows, daySkips) };
  }

  /** Changes one day as the board would and saves it at once. `stored`: the day's rows as they are saved (chooseCycleDish). */
  function saveDay(day: number, change: (board: Board, stored: Board) => Board) {
    if (busy.current || waiting) return;
    const start = savedDay(day);
    const board = change(buildBoard([program], start.rows, start.skips, recipes), buildBoard([program], start.rows, start.skips));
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
    const after = { rows: next, skips: boardSkips([program], board) };
    // The same dish again, nothing else: nothing to save.
    if (rowsKey(after.rows) === rowsKey(start.rows) && skipsKey(after.skips) === skipsKey(start.skips)) return;
    writeDay(day, start, after, (outcome) => {
      if (outcome.ok && outcome.wrote) showToast({ text: outcome.ok, undo: { day, before: start, after: { ...after, rows: outcome.rows ?? after.rows } } });
    });
  }

  /** Writes one day from `start` (what the database is believed to hold) to `next`, through the board's save. */
  function writeDay(day: number, start: Day, next: Day, then: (outcome: { ok?: string; error?: string; wrote?: boolean; rows?: BoardRow[] }) => void) {
    busy.current = true;
    setInFlight(day);
    const from = { day, rows, skips };
    setStatus({ day, kind: "pending", text: c.saving(day) });
    startTransition(async () => {
      try {
        const outcome = await saveMenuBoardDay(day, levels, start.rows, next.rows, start.skips, next.skips);
        setStatus(
          outcome.error ? { day, kind: "error", text: outcome.error } : { day, kind: "ok", text: outcome.ok ?? m.daySaved(day) },
        );
        then(outcome);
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

  // The toast after a save, with Undo for 10 s: the day back to what the save started from.
  type Toasted = { id: number; text: string; undo?: { day: number; before: Day; after: Day } };
  const [toast, setToast] = useState<Toasted | null>(null);
  const toastSeq = useRef(0);
  const showToast = (next: Omit<Toasted, "id">) => {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, ...next });
  };
  const dismissToast = useCallback(() => setToast(null), []);
  const toastMessage: ToastMessage | null = toast
    ? {
        id: toast.id,
        text: toast.text,
        tone: "success",
        button: toast.undo
          ? {
              label: m.edit.undoSave,
              title: m.edit.undoSaveTitle,
              // Once the page holds what the save wrote, and nothing else is being saved.
              disabled: inFlight !== null || waiting,
              onClick: () => {
                const undo = toast.undo;
                if (!undo || busy.current || waiting) return;
                writeDay(undo.day, undo.after, undo.before, (outcome) => {
                  if (outcome.ok) showToast({ text: m.edit.saveUndone(undo.day) });
                });
              },
            }
          : undefined,
      }
    : null;

  const shown = picking ?? lastPick;
  const cell = shown ? programCells(buildBoard([program], savedDay(shown.day).rows, savedDay(shown.day).skips, recipes), program)[shown.slot] : null;

  // The quick search a cell opens (the full picker above is one press away from it).
  const [quick, setQuick] = useState<Target | null>(null);
  const [lastQuick, setLastQuick] = useState<Target | null>(null);
  const [quickAnchor, setQuickAnchor] = useState<HTMLElement | null>(null);
  // A press on the cell that closed the search does not open it again.
  const quickClosed = useRef<string | null>(null);
  const quickShown = quick ?? lastQuick;
  const quickCell = quickShown
    ? programCells(buildBoard([program], savedDay(quickShown.day).rows, savedDay(quickShown.day).skips, recipes), program)[quickShown.slot]
    : null;

  // Copying a day or one meal to other days.
  type CopyTarget = { day: number; slot?: Slot; opened: number };
  const [copying, setCopying] = useState<CopyTarget | null>(null);
  const [lastCopy, setLastCopy] = useState<CopyTarget | null>(null);
  const copyReturn = useRef<HTMLElement | null>(null);
  const copyShown = copying ?? lastCopy;
  function openCopy(day: number, button: HTMLElement | null, slot?: Slot) {
    if (busy.current || waiting) return;
    copyReturn.current = button;
    const target = { day, slot, opened: nextOpening() };
    setCopying(target);
    setLastCopy(target);
  }

  function openPicker(day: number, slot: Slot, button: HTMLElement) {
    pickerReturn.current = button;
    const target = { day, slot, opened: nextOpening() };
    setPicking(target);
    setLastPick(target);
  }

  const editor: Editor = {
    open: (day, slot, button) => {
      if (busy.current || waiting) return;
      if (quickClosed.current === `${day}|${slot}`) return;
      setQuickAnchor(button);
      const target = { day, slot, opened: nextOpening() };
      setQuick(target);
      setLastQuick(target);
    },
    copyDay: (day, button) => openCopy(day, button),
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
            if (dish) {
              rememberDish(dishId);
              saveDay(day, (board, stored) => chooseCycleDish(board, program, slot, dishId, dish, figures, recipes, stored));
            }
          }}
          onRemove={() => {
            const { day, slot } = shown;
            setPicking(null);
            saveDay(day, (board) => clearDish(board, program, slot));
          }}
        />
      )}

      {quickShown && quickCell && (
        <QuickDish
          key={quickShown.opened}
          open={quick !== null}
          anchor={quickAnchor}
          onClose={(pressedAnchor) => {
            if (quick && pressedAnchor) {
              const key = `${quick.day}|${quick.slot}`;
              quickClosed.current = key;
              window.setTimeout(() => {
                if (quickClosed.current === key) quickClosed.current = null;
              }, 400);
            }
            setQuick(null);
          }}
          locale={locale}
          day={quickShown.day}
          cycleDays={cycleDays}
          slot={quickShown.slot}
          meal={m.slots[quickShown.slot]}
          program={`${program.name} · ${m.day(quickShown.day)}`}
          dishes={dishes}
          current={quickCell.mixed ? sameMainDish(Object.values(quickCell.mixed), dishes) : quickCell.dish}
          // This program only: the other programs' days are theirs.
          others={[]}
          shareByDefault={false}
          canRemove={quickCell.dish !== null || quickCell.mixed !== null}
          onChoose={(dishId) => {
            const dish = figures.get(dishId);
            const { day, slot } = quickShown;
            setQuick(null);
            if (dish) {
              rememberDish(dishId);
              saveDay(day, (board, stored) => chooseCycleDish(board, program, slot, dishId, dish, figures, recipes, stored));
            }
          }}
          onRemove={() => {
            const { day, slot } = quickShown;
            setQuick(null);
            saveDay(day, (board) => clearDish(board, program, slot));
          }}
          onAll={() => {
            // Gone at once, not fading out under the picker that takes its place.
            setQuick(null);
            setLastQuick(null);
            if (quickAnchor) openPicker(quickShown.day, quickShown.slot, quickAnchor);
          }}
          extra={
            quickCell.dish !== null || quickCell.mixed !== null
              ? {
                  label: m.edit.copyMeal,
                  onClick: () => {
                    setQuick(null);
                    setLastQuick(null);
                    openCopy(quickShown.day, quickAnchor, quickShown.slot);
                  },
                }
              : undefined
          }
        />
      )}

      {copyShown && (
        <CopyDialog
          key={copyShown.opened}
          open={copying !== null}
          onClose={() => setCopying(null)}
          returnFocus={copyReturn}
          locale={locale}
          title={
            copyShown.slot
              ? m.edit.copyMealTitle(m.slots[copyShown.slot], program.name, copyShown.day)
              : `${program.name} · ${m.edit.copyDayTitle(copyShown.day)}`
          }
          sourceDay={copyShown.day}
          cycleDays={cycleDays}
          programs={[program]}
          chooseProgram={false}
          slots={copyShown.slot ? [copyShown.slot] : SLOTS}
          source={buildBoard([program], savedDay(copyShown.day).rows, savedDay(copyShown.day).skips, recipes)}
          recipes={recipes}
          savedDay={savedDay}
          dishName={(id) => {
            const dish = dishes.find((d) => d.id === id);
            return (dish?.base ? dishes.find((d) => d.id === dish.base)?.name : dish?.name) ?? id;
          }}
          onCopied={() => {
            // Every cell waits for the copied days to come back.
            setAwaiting({ day: 0, rows, skips });
            router.refresh();
          }}
        />
      )}

      <Toast message={toastMessage} onDismiss={dismissToast} dismissLabel={m.edit.dismiss} duration={10_000} />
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
      aria-haspopup="dialog"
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

/** "Copy day to…" beside a day of the 30 days (docs/plans/menu-editing-ease.md, item 5): an icon with its name. */
export function CycleDayCopy({ day, label }: { day: number; label: string }) {
  const { copyDay, busyDay } = useContext(EditorContext);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={busyDay === day}
      onClick={(event) => copyDay(day, event.currentTarget)}
      className="adm-btn adm-btn-ghost adm-btn-sm adm-btn-icon"
    >
      <CopyPlus aria-hidden="true" />
    </button>
  );
}
