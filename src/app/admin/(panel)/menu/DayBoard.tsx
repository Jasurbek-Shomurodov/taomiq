"use client";

import { Menu } from "@base-ui/react/menu";
import {
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CopyPlus,
  Ellipsis,
  Plus,
  Printer,
  Redo2,
  Replace,
  RotateCcw,
  Scale,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { RollingNumber } from "@/components/motion/RollingNumber";
import { getAdminDictionary } from "@/i18n/admin";
import { numberLang, type Locale } from "@/i18n/config";
import type { FormState } from "@/lib/admin/actions";
import { saveMenuBoardDay } from "@/lib/admin/menu-actions";
import {
  BOARD_GRAMS,
  SHARED_SLOTS,
  boardRows,
  boardSlots,
  boardSkips,
  buildBoard,
  cellDish,
  changedCells,
  chooseDish,
  chooseLevelDish,
  clearDish,
  copyFromProgram,
  cycleHref,
  fitLevel,
  fitMeal,
  fitMealAll,
  fitProgram,
  isServed,
  levelRecipesOf,
  levelRows,
  levelSlots,
  levelTotals,
  liveSkips,
  mealShares,
  missingPortion,
  portionFigures,
  programCells,
  rowsKey,
  servedSlots,
  skipsKey,
  setGrams,
  setServed,
  shownCellDish,
  stepPortion,
  type Board,
  type BoardCell,
  type BoardDishFigures,
  type BoardLevel,
  type BoardProgram,
  type BoardRow,
  type BoardSkip,
  type CycleRow,
  type CycleSkip,
} from "@/lib/admin/menu-board";
import { withinTarget } from "@/lib/admin/ration-print";
import { SLOTS, nextCycleDay, prevCycleDay, type Slot } from "@/lib/data/types";
import { Badge } from "../../kit/Badge";
import { BarLabel } from "../../kit/BarLabel";
import { BeforeHydration } from "../../kit/BeforeHydration";
import { ChipFilter } from "../../kit/ChipFilter";
import { MacroLine } from "../../kit/MacroLine";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";
import { ProgramGlyph } from "../../kit/ProgramDot";
import { TONE_FILL } from "../../kit/ProgressRow";
import { Toast, type ToastMessage } from "../../kit/Toast";
import { TopBarActions } from "../../shell/TopBarSlot";
import { CopyDialog } from "./CopyDialog";
import { DishPicker, sameMainDish, type PickerDish } from "./DishPicker";
import { GramsField } from "./GramsField";
import { menuHref, useReportDirty, useShownProgram } from "./MenuWorkspace";
import { QuickDish } from "./QuickDish";
import { rememberDish } from "./recent-dishes";

/** The board's form id: the top bar's Save submits it with form=. */
const FORM_ID = "menu-board-form";

const [GRAMS_MIN, GRAMS_MAX] = BOARD_GRAMS;

/**
 * A new key for each opening of the picker, the quick search or the copy dialog (they remount per opening). Called from
 * event handlers only.
 */
let openings = 0;
const nextOpening = () => ++openings;

/** Undo keeps this many steps. */
const HISTORY = 100;

/**
 * The board and its undo history (docs/plans/menu-editing-ease.md, item 3): the boards before (`past`, oldest first) and
 * after (`future`, next first) the one shown, since the last save or rebuild. `group`: the run of edits the last step
 * belongs to (typing in one grams field, holding its + or −): a step of the same run replaces it instead of adding one.
 */
type History = { board: Board; past: Board[]; future: Board[]; group: string | null };

/** The toast after a save, discard or undo; `undo` puts a saved day back (the rows the save started from). */
type Toasted = {
  id: number;
  text: string;
  undo?: { before: { rows: BoardRow[]; skips: BoardSkip[] }; after: { rows: BoardRow[]; skips: BoardSkip[] } };
  /** Discard: undo the discard on the board. */
  local?: boolean;
};

/**
 * One day of the menu cycle for every program (docs/plans/menu-day-board.md, slice 1; layout:
 * docs/plans/menu-board-ux.md): a sticky day bar (previous / next day, the day's state, unsaved changes), then a card per
 * program: its levels' day against their targets at the top, then a row per meal with the program's dish and, per
 * calorie level, its grams and the portion's kcal, and a menu for a dish of its own and whether it gets the meal at all
 * (docs/plans/calorie-levels.md, slice 3). Keyed by day, so it starts from the saved day on every switch. One Save
 * writes every level.
 *
 * The cards sit in one grid and span its rows as a subgrid, so on a wide window the meal rows line up across the
 * programs. Below lg a phone shows one program at a time (the day bar's switch); the others stay mounted, hidden, so
 * their edits are kept.
 *
 * Editing (docs/plans/menu-editing-ease.md): − / + and the arrow keys on the grams, a quick type-ahead dish search on
 * the dish button (the full picker one press away), undo / redo and discard in the day bar, Save with the count of
 * changed meals and a toast with Undo after it, changed meals marked, copying the day or a meal to other days and a meal
 * from another program, and Fit per meal and per level in the menus.
 */
export function DayBoard({
  day,
  cycleDays,
  locale,
  programs,
  dishes,
  saved,
  savedSkips: allSkips,
  cycleRows,
  cycleSkips,
}: {
  day: number;
  /** The menu cycle's length (settings.cycle_days): the day bar wraps after it, the picker's repeat rule follows it. */
  cycleDays: number;
  locale: Locale;
  programs: BoardProgram[];
  dishes: PickerDish[];
  saved: BoardRow[];
  /** The day's menu_skips rows (migration 0046): the meals a level's count serves that it does not get. */
  savedSkips: BoardSkip[];
  /** Every day's saved rows and skips of the board's levels: the days a copy goes to start from them. */
  cycleRows: CycleRow[];
  cycleSkips: CycleSkip[];
}) {
  const router = useRouter();
  const t = getAdminDictionary(locale);
  const m = t.menu;
  const e = m.edit;
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<FormState>({});

  const dishById = new Map(dishes.map((dish) => [dish.id, dish]));
  const figures: ReadonlyMap<string, BoardDishFigures> = dishById;
  // A calorie level's recipe copy (migration 0050) stands for its main dish, and goes only on its own level.
  // Every choice, tick and copy below goes through `recipes`, so a level that has its own copy of a dish gets it.
  const recipes = levelRecipesOf(dishes);
  const { mainOf, copyFor } = recipes;

  // The board starts from the saved day. When the saved rows change on the server it takes them, unless the person
  // changed something since: then their edits stay, still marked unsaved.
  //
  // `start` is the day as the board believes the database holds it, rows and skips: the save sends it with the edited
  // ones, and the server writes only the pairs that differ between the two and refuses the save if someone else changed
  // one of them meanwhile. It moves to the saved day when the board is rebuilt, and after a save of this board has
  // written (the refresh then brings what it wrote); a change that came from elsewhere while the board has edits leaves
  // it, so the next save finds the conflict.
  const dayKey = (rows: BoardRow[], skips: BoardSkip[]) => `${rowsKey(rows)}${skipsKey(skips)}`;
  // Only the skips the board would write back count (liveSkips), so a stale one never reads as an unsaved change.
  const savedSkips = liveSkips(programs, saved, allSkips);
  // An old row on a main dish its level has a copy of reads as the copy (levelRows): not an unsaved change, and written so
  // by the next save (`start` keeps the row as it is in the database).
  const savedKey = dayKey(levelRows(saved, recipes), savedSkips);
  const [base, setBase] = useState(savedKey);
  // The rows as they are in the database: a save that only put a level's copy in place of its main dish changes these, not
  // `savedKey`, and the board and `start` follow it.
  const storedKey = dayKey(saved, savedSkips);
  const [storedBase, setStoredBase] = useState(storedKey);
  const [history, setHistory] = useState<History>(() => ({ board: buildBoard(programs, saved, savedSkips, recipes), past: [], future: [], group: null }));
  const board = history.board;
  const setBoard = (next: Board) => setHistory({ board: next, past: [], future: [], group: null });
  const [start, setStart] = useState<{ rows: BoardRow[]; skips: BoardSkip[] }>({ rows: saved, skips: savedSkips });
  /** The day as it was when the last save that wrote started; null when there is none. */
  const [sent, setSent] = useState<string | null>(null);
  const currentKey = dayKey(boardRows(programs, board), boardSkips(programs, board));
  // A level added or gone (a refresh after the programs changed): an untouched board is built again for the new levels.
  const levelsKey = programs.map((program) => `${program.id}:${program.levels.map((level) => level.id).join(",")}`).join(";");
  const [boardLevels, setBoardLevels] = useState(levelsKey);
  if (levelsKey !== boardLevels) {
    setBoardLevels(levelsKey);
    if (storedKey === storedBase && savedKey === base && currentKey === base) {
      setBoard(buildBoard(programs, saved, savedSkips, recipes));
      setStart({ rows: saved, skips: savedSkips });
    }
  }
  // `savedKey` alone moves when a copy appears for a row that is already saved.
  if (storedKey !== storedBase || savedKey !== base) {
    const ours = sent !== null;
    const untouched = currentKey === base || (ours && currentKey === sent);
    setBase(savedKey);
    setStoredBase(storedKey);
    setSent(null);
    if (untouched) setBoard(buildBoard(programs, saved, savedSkips, recipes));
    if (untouched || ours) setStart({ rows: saved, skips: savedSkips });
  }
  const dirty = currentKey !== savedKey;
  // Rows that are being saved right now are not "unsaved": no leave question for them.
  const beingSaved = pending && sent !== null && currentKey === sent;
  useReportDirty(dirty && !beingSaved);
  // The meals whose save differs from the saved day: Save counts them and each is marked.
  const savedBoard = buildBoard(programs, saved, savedSkips, recipes);
  const changed = changedCells(programs, board, savedBoard);

  // One write at a time: a second Enter before the first save returns does nothing.
  const busy = useRef(false);

  /**
   * One edit of the board: `change` works from the latest board (a held + steps from what the last step left). A step of
   * the same `group` as the last one joins it for undo.
   */
  function edit(change: (board: Board) => Board, group: string | null = null) {
    setHistory((h) => {
      const next = change(h.board);
      if (next === h.board) return h;
      const join = group !== null && h.group === group;
      return { board: next, past: join ? h.past : [...h.past, h.board].slice(-HISTORY), future: [], group };
    });
    setResult({});
  }
  /** Ends the run of edits that undo takes as one (a field left, a button let go). */
  const endGroup = useCallback(() => setHistory((h) => (h.group === null ? h : { ...h, group: null })), []);
  const undo = useCallback(
    () =>
      setHistory((h) =>
        h.past.length === 0 ? h : { board: h.past[h.past.length - 1], past: h.past.slice(0, -1), future: [h.board, ...h.future], group: null },
      ),
    [],
  );
  const redo = useCallback(
    () => setHistory((h) => (h.future.length === 0 ? h : { board: h.future[0], past: [...h.past, h.board], future: h.future.slice(1), group: null })),
    [],
  );

  // Ctrl/⌘+Z and Shift+Ctrl/⌘+Z (or Ctrl+Y) anywhere on the board, the grams fields too (their edits are the board's);
  // other fields and open dialogs keep their own.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) return;
      const key = event.key.toLowerCase();
      const back = key === "z" && !event.shiftKey;
      const forward = (key === "z" && event.shiftKey) || (key === "y" && event.ctrlKey && !event.shiftKey);
      if (!back && !forward) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable]") && !target.closest("input[data-grams-field]")) return;
      if (target?.closest("[role=dialog], [role=alertdialog], [role=menu]")) return;
      event.preventDefault();
      if (back) undo();
      else redo();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  // The toast after a save (with Undo for 10 s) or a discard.
  const [toast, setToast] = useState<Toasted | null>(null);
  const toastSeq = useRef(0);
  const showToast = (next: Omit<Toasted, "id">) => {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, ...next });
  };
  const dismissToast = useCallback(() => setToast(null), []);

  function save() {
    // Nothing to save: the button is off, and Enter in a field does not save either.
    if (busy.current || !dirty) return;
    // A ticked level without its portion of a meal the others have: say so instead of saving a hole.
    const missing = missingPortion(programs, board);
    if (missing) {
      setResult({ error: m.missingPortion(missing.program.name, missing.level.kcal, m.slots[missing.slot]) });
      return;
    }
    const rows = boardRows(programs, board);
    if (rows.some((row) => !Number.isInteger(row.weight_g) || row.weight_g < GRAMS_MIN || row.weight_g > GRAMS_MAX)) {
      setResult({ error: m.weightRange(GRAMS_MIN, GRAMS_MAX) });
      return;
    }
    const skips = boardSkips(programs, board);
    write(rows, skips, (outcome, before) => {
      if (!outcome.ok) return;
      showToast({
        text: outcome.ok,
        // The rows as written: the save may have put a level's own copy in place of a main dish.
        undo: outcome.wrote ? { before, after: { rows: outcome.rows ?? rows, skips } } : undefined,
      });
    });
  }

  /** Writes the day's rows and skips over the day the board started from (`start`), as Save does. */
  function write(
    rows: BoardRow[],
    skips: BoardSkip[],
    then: (outcome: { ok?: string; error?: string; wrote?: boolean; rows?: BoardRow[] }, before: { rows: BoardRow[]; skips: BoardSkip[] }) => void,
    from: { rows: BoardRow[]; skips: BoardSkip[] } = start,
  ) {
    busy.current = true;
    setSent(dayKey(rows, skips));
    startTransition(async () => {
      try {
        const levels = programs.flatMap((program) => program.levels.map((level) => level.id));
        // Only the levels on the board: a level that went from the page is neither compared nor written.
        const shown = new Set(levels);
        const before = {
          rows: from.rows.filter((row) => shown.has(row.variant_id)),
          skips: from.skips.filter((skip) => shown.has(skip.variant_id)),
        };
        const outcome = await saveMenuBoardDay(day, levels, before.rows, rows, before.skips, skips);
        setResult({ error: outcome.error });
        then(outcome, before);
        // Whenever the database changed, also after an error that came after a write, so the baseline is current.
        if (outcome.wrote) router.refresh();
        else setSent(null);
      } finally {
        busy.current = false;
      }
    });
  }

  /**
   * The toast's Undo after a save: the day goes back to the rows and skips that save started from, through the same save
   * and its check (from what that save wrote), and the board shows it. Only while the board shows that save, unchanged.
   */
  function undoSave(undo: NonNullable<Toasted["undo"]>) {
    if (busy.current) return;
    write(
      undo.before.rows,
      undo.before.skips,
      (outcome) => {
        // Refused (someone changed the day meanwhile): the board and its history stay, the error says why.
        if (!outcome.ok) return;
        setBoard(buildBoard(programs, undo.before.rows, undo.before.skips, recipes));
        showToast({ text: e.saveUndone(day) });
      },
      undo.after,
    );
  }

  /** "Discard": back to the saved day, as one step that undo takes back. */
  function discard() {
    edit(() => buildBoard(programs, saved, savedSkips, recipes));
    // The board is the saved day again, so is what a save compares with (a refresh may have moved it meanwhile).
    setStart({ rows: saved, skips: savedSkips });
    setSent(null);
    showToast({ text: e.discarded, local: true });
  }

  const toastMessage: ToastMessage | null = toast
    ? {
        id: toast.id,
        text: toast.text,
        tone: "success",
        button: toast.undo
          ? {
              label: e.undoSave,
              title: e.undoSaveTitle,
              onClick: () => toast.undo && undoSave(toast.undo),
              disabled: pending || dirty || storedBase !== dayKey(toast.undo.after.rows, toast.undo.after.skips),
            }
          : toast.local
            ? { label: e.undo, onClick: undo, disabled: history.past.length === 0 }
            : undefined,
      }
    : null;

  // Save sits in the top bar, so bring its outcome into view.
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result.ok || result.error) resultRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [result]);

  // The picker: which program and meal it is open for (null: closed), the last one it was open for (it stays
  // mounted while it closes, so the dialog can give focus back), and the button to return focus to. `level`: the picker
  // chooses one calorie level's own dish, not the program's.
  type Target = { program: string; slot: Slot; opened: number; level?: string };
  const [picking, setPicking] = useState<Target | null>(null);
  const [lastPick, setLastPick] = useState<Target | null>(null);
  const pickerReturn = useRef<HTMLElement | null>(null);
  const shown = picking ?? lastPick;
  const pickProgram = shown ? programs.find((p) => p.id === shown.program) : undefined;
  const pickCell = shown && pickProgram ? programCells(board, pickProgram)[shown.slot] : undefined;
  const pickLevel = shown?.level && pickProgram ? pickProgram.levels.find((level) => level.id === shown.level) : undefined;

  // The quick dish search: which program and meal it is open for, from which dish button.
  type Quick = { program: string; slot: Slot; opened: number };
  const [quick, setQuick] = useState<Quick | null>(null);
  const [lastQuick, setLastQuick] = useState<Quick | null>(null);
  const [quickAnchor, setQuickAnchor] = useState<HTMLElement | null>(null);
  // A press on the dish button that closed the search (a press outside it) does not open it again.
  const quickClosed = useRef<string | null>(null);
  const quickShown = quick ?? lastQuick;
  const quickProgram = quickShown ? programs.find((p) => p.id === quickShown.program) : undefined;
  const quickCell = quickShown && quickProgram ? programCells(board, quickProgram)[quickShown.slot] : undefined;

  function openPicker(program: string, slot: Slot, button: HTMLElement, level?: string) {
    pickerReturn.current = button;
    const target = { program, slot, opened: nextOpening(), level };
    setPicking(target);
    setLastPick(target);
  }
  function openQuick(program: string, slot: Slot, button: HTMLElement) {
    if (quickClosed.current === `${program}|${slot}`) return;
    setQuickAnchor(button);
    const target = { program, slot, opened: nextOpening() };
    setQuick(target);
    setLastQuick(target);
  }
  function closeQuick(pressedAnchor: boolean) {
    if (quick && pressedAnchor) {
      // The press that closed it was on its own dish button: that press's click must not open it again.
      const key = `${quick.program}|${quick.slot}`;
      quickClosed.current = key;
      window.setTimeout(() => {
        if (quickClosed.current === key) quickClosed.current = null;
      }, 400);
    }
    setQuick(null);
  }

  // Copying the day or one meal to other days.
  type CopyTarget = { opened: number; program?: string; slot?: Slot };
  const [copying, setCopying] = useState<CopyTarget | null>(null);
  const [lastCopy, setLastCopy] = useState<CopyTarget | null>(null);
  const copyReturn = useRef<HTMLElement | null>(null);
  const copyShown = copying ?? lastCopy;
  const copyProgram = copyShown?.program ? programs.find((p) => p.id === copyShown.program) : undefined;
  function openCopy(button: HTMLElement | null, program?: string, slot?: Slot) {
    copyReturn.current = button;
    const target = { opened: nextOpening(), program, slot };
    setCopying(target);
    setLastCopy(target);
  }
  /** A day of the cycle as saved, the board's levels: a copy starts from it. */
  function savedDay(d: number): { rows: BoardRow[]; skips: BoardSkip[] } {
    return {
      rows: cycleRows
        .filter((row) => row.cycle_day === d)
        .map((row) => ({ variant_id: row.variant_id, slot: row.slot, dish_id: row.dish_id, weight_g: row.weight_g })),
      skips: cycleSkips.filter((skip) => skip.cycle_day === d).map((skip) => ({ variant_id: skip.variant_id, slot: skip.slot })),
    };
  }


  // Below lg one program is on screen at a time (the day bar's switch); the workspace keeps the choice across days.
  const [shownId, setShownId] = useShownProgram();
  const onScreen = programs.find((program) => program.id === shownId)?.id ?? programs[0]?.id;
  // The meals on the board: the five, and the second breakfast, second lunch and evening snack where a level gets them.
  const slots = boardSlots(programs, board);

  const count = changed.size;
  // Off while nothing changed since the day was saved (as the kit's SaveButton, which has no room for the count).
  const saveOff = pending || !dirty;
  const saveButton = (
    <button
      type="submit"
      form={FORM_ID}
      disabled={saveOff}
      aria-disabled={saveOff || undefined}
      aria-busy={pending || undefined}
      data-dirty={dirty ? "true" : "false"}
      aria-label={count > 0 && !pending ? `${m.saveDay} · ${e.saveCount(count)}` : undefined}
      title={count > 0 ? `${m.saveDay} · ${e.saveCount(count)}` : m.saveDay}
      className="adm-btn adm-btn-primary"
    >
      <BarLabel label={m.saveDay} pending={pending} pendingLabel={t.common.saving} />
      {count > 0 && !pending && (
        <span aria-hidden="true" data-testid="save-count" className="adm-count adm-count-highlight -mr-1.5 min-w-6 px-1.5 text-xs">
          {count}
        </span>
      )}
    </button>
  );

  return (
    <>
      <TopBarActions>{saveButton}</TopBarActions>

      <form
        id={FORM_ID}
        // The day is saved from state, not from form fields. The server checks the grams, so the browser's own
        // checks stay off.
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="grid gap-4"
      >
        {/* Before the scripts run, a press of Save reloads this same day. */}
        <input type="hidden" name="day" value={day} />

        <DayBar
          day={day}
          cycleDays={cycleDays}
          locale={locale}
          programs={programs}
          board={board}
          figures={figures}
          unsaved={dirty && !beingSaved}
          shown={onScreen}
          onShow={setShownId}
          canUndo={history.past.length > 0}
          canRedo={history.future.length > 0}
          onUndo={undo}
          onRedo={redo}
          onDiscard={discard}
          canDiscard={dirty && !beingSaved}
          onCopy={(button) => openCopy(button)}
        />

        {/* Scrolled to with room for the sticky day bar above it (taller below lg: two lines and the program switch). */}
        <div ref={resultRef} className="scroll-mt-28 empty:hidden max-lg:scroll-mt-48">
          {result.error && <Notice tone="negative">{result.error}</Notice>}
        </div>

        <div
          role="group"
          aria-label={m.boardAria(day)}
          // One column below lg (one program at a time); side by side from about 20 rem a card. The cards span the
          // grid's rows as subgrids. They rise in one after another when the day is painted (and a phone's program
          // when it comes on screen); under reduced motion they are simply there.
          className="motion-stagger -mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-x-4 gap-y-0"
        >
          {programs.map((program) => (
            <ProgramCard
              key={program.id}
              program={program}
              cells={programCells(board, program)}
              slots={slots}
              dishById={dishById}
              figures={figures}
              day={day}
              locale={locale}
              offScreen={program.id !== onScreen}
              changed={changed}
              others={programs.filter((p) => p.id !== program.id)}
              board={board}
              onPick={(slot, button, level) => openPicker(program.id, slot, button, level)}
              onQuick={(slot, button) => openQuick(program.id, slot, button)}
              onGrams={(slot, levelId, text) => edit((b) => setGrams(b, program, slot, levelId, text), `grams|${program.id}|${slot}|${levelId}`)}
              onStep={(slot, levelId, delta) =>
                edit(
                  (b) => stepPortion(b, program, slot, levelId, delta, figures),
                  `grams|${program.id}|${slot}|${levelId}`,
                )
              }
              onGramsDone={endGroup}
              onServed={(slot, levelId, on) => edit((b) => setServed(b, program, slot, levelId, on, figures, recipes))}
              onFit={() => edit((b) => fitProgram(b, program, figures))}
              onFitLevel={(levelId) => edit((b) => fitLevel(b, program, levelId, figures))}
              onFitMeal={(slot, levelId) =>
                edit((b) => (levelId ? fitMeal(b, program, slot, levelId, figures) : fitMealAll(b, program, slot, figures)))
              }
              onCopyMeal={(slot, button) => openCopy(button, program.id, slot)}
              onCopyFrom={(slot, from) => edit((b) => copyFromProgram(b, from, program, slot, figures, mainOf, copyFor))}
            />
          ))}
        </div>

        <BeforeHydration>
          {/* Until the scripts run, the top bar has no Save: the form keeps its own. */}
          <div>{saveButton}</div>
        </BeforeHydration>
      </form>

      {shown && pickProgram && pickCell && (
        <DishPicker
          key={shown.opened}
          open={picking !== null}
          onClose={() => setPicking(null)}
          returnFocus={pickerReturn}
          locale={locale}
          day={day}
          cycleDays={cycleDays}
          meal={m.slots[shown.slot]}
          program={pickLevel ? `${pickProgram.name} ${pickLevel.kcal}` : pickProgram.name}
          lead={pickLevel ? m.levelPickerLead(day, pickLevel.kcal) : undefined}
          dishes={dishes}
          current={
            pickLevel ? cellDish(pickCell, pickLevel.id) : pickCell.mixed ? sameMainDish(Object.values(pickCell.mixed), dishes) : pickCell.dish
          }
          // One level's own dish goes to that level only: no other programs, and no "Remove" (its menu's "serve" does that).
          others={
            pickLevel
              ? []
              : programs.filter((p) => p.id !== pickProgram.id).map((p) => ({ id: p.id, name: p.name, color: p.color, active: p.active }))
          }
          shareByDefault={!pickLevel && SHARED_SLOTS.includes(shown.slot)}
          canRemove={!pickLevel && (pickCell.dish !== null || pickCell.mixed !== null)}
          onChoose={(dishId, alsoFor) => {
            const dish = dishById.get(dishId);
            if (dish && pickLevel) edit((b) => chooseLevelDish(b, pickProgram, shown.slot, pickLevel.id, dishId, dish, recipes));
            else if (dish) edit((b) => chooseDish(b, programs, [pickProgram.id, ...alsoFor], shown.slot, dishId, dish, recipes));
            if (dish) rememberDish(dishId);
            setPicking(null);
          }}
          onRemove={() => {
            edit((b) => clearDish(b, pickProgram, shown.slot));
            setPicking(null);
          }}
        />
      )}

      {quickShown && quickProgram && quickCell && (
        <QuickDish
          key={quickShown.opened}
          open={quick !== null}
          anchor={quickAnchor}
          onClose={closeQuick}
          locale={locale}
          day={day}
          cycleDays={cycleDays}
          slot={quickShown.slot}
          meal={m.slots[quickShown.slot]}
          program={quickProgram.name}
          dishes={dishes}
          current={quickCell.mixed ? sameMainDish(Object.values(quickCell.mixed), dishes) : quickCell.dish}
          others={programs.filter((p) => p.id !== quickProgram.id).map((p) => ({ id: p.id, name: p.name, color: p.color, active: p.active }))}
          shareByDefault={SHARED_SLOTS.includes(quickShown.slot)}
          canRemove={quickCell.dish !== null || quickCell.mixed !== null}
          onChoose={(dishId, alsoFor) => {
            const dish = dishById.get(dishId);
            if (dish) {
              edit((b) => chooseDish(b, programs, [quickProgram.id, ...alsoFor], quickShown.slot, dishId, dish, recipes));
              rememberDish(dishId);
            }
            setQuick(null);
          }}
          onRemove={() => {
            edit((b) => clearDish(b, quickProgram, quickShown.slot));
            setQuick(null);
          }}
          onAll={() => {
            // Gone at once, not fading out under the picker that takes its place.
            setQuick(null);
            setLastQuick(null);
            if (quickAnchor) openPicker(quickProgram.id, quickShown.slot, quickAnchor);
          }}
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
            copyProgram && copyShown.slot
              ? e.copyMealTitle(m.slots[copyShown.slot], copyProgram.name, day)
              : e.copyDayTitle(day)
          }
          sourceDay={day}
          cycleDays={cycleDays}
          programs={copyProgram ? [copyProgram] : programs}
          chooseProgram={!copyProgram}
          slots={copyShown.slot ? [copyShown.slot] : SLOTS}
          source={board}
          recipes={recipes}
          savedDay={savedDay}
          dishName={(id) => dishById.get(mainOf(id))?.name ?? dishById.get(id)?.name ?? id}
          onCopied={() => router.refresh()}
        />
      )}

      <Toast message={toastMessage} onDismiss={dismissToast} dismissLabel={e.dismiss} duration={10_000} />
    </>
  );
}

// ---------- the day bar ----------

/**
 * The day's title between the previous and next day (the ← → keys press them, outside fields and open dialogs; both
 * are links, so the unsaved-changes question still asks), the day's state over every program and level (the day grid's
 * rule: complete when every level has all its meals), unsaved changes, and on a phone the program switch. Sticky
 * under the top bar while the board scrolls.
 */
function DayBar({
  day,
  cycleDays,
  locale,
  programs,
  board,
  figures,
  unsaved,
  shown,
  onShow,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  canDiscard,
  onDiscard,
  onCopy,
}: {
  day: number;
  cycleDays: number;
  locale: Locale;
  programs: BoardProgram[];
  board: Board;
  figures: ReadonlyMap<string, BoardDishFigures>;
  unsaved: boolean;
  shown: string | undefined;
  onShow: (id: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  canDiscard: boolean;
  onDiscard: () => void;
  onCopy: (button: HTMLElement) => void;
}) {
  const m = getAdminDictionary(locale).menu;
  const e = m.edit;
  const prev = useRef<HTMLAnchorElement>(null);
  const next = useRef<HTMLAnchorElement>(null);
  const more = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target instanceof Element ? event.target : null;
      // Arrows that move inside something (a field, a menu, a switch, the day grid's links) keep their own meaning.
      if (target?.closest("input, textarea, select, [contenteditable], [role=menu], [role=dialog], [role=alertdialog], .adm-segmented, .adm-chips, nav")) return;
      // An open dialog or menu has the keys (the phone drawer stays mounted, hidden: it does not count).
      const open = document.querySelectorAll("[role=dialog], [role=alertdialog], [role=menu]");
      const visible = (el: Element) =>
        typeof el.checkVisibility === "function" ? el.checkVisibility({ visibilityProperty: true }) : el.getClientRects().length > 0;
      if (Array.from(open).some(visible)) return;
      event.preventDefault();
      (event.key === "ArrowLeft" ? prev : next).current?.click();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  let filled = 0;
  let needed = 0;
  for (const program of programs) {
    const cells = programCells(board, program);
    for (const level of program.levels) {
      const total = levelTotals(cells, level, figures);
      filled += total.filled;
      needed += total.meals;
    }
  }
  const state = needed > 0 && filled >= needed ? "complete" : filled > 0 ? "partial" : "empty";
  // Around the cycle: its first day follows its last.
  const before = prevCycleDay(day, cycleDays);
  const after = nextCycleDay(day, cycleDays);

  return (
    // Sticky, in the top bar's look (admin.css, .adm-daybar: the translucent page colour with a blur, the hairline).
    <div className="adm-daybar sticky top-0 z-20 -mx-2 grid gap-2.5 px-2 pt-1 pb-3">
      {/* A phone: the day and its tools on the first line, the day's state under them. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 sm:gap-x-3">
        <div className="flex items-center gap-1 sm:gap-2">
          <Link
            ref={prev}
            href={menuHref(before)}
            aria-label={m.prevDay(before)}
            title={`${m.prevDay(before)} (←)`}
            aria-keyshortcuts="ArrowLeft"
            className="adm-btn adm-btn-outline adm-btn-sm adm-btn-icon"
          >
            <ChevronLeft aria-hidden="true" />
          </Link>
          <h2 className="adm-title text-center sm:px-1 tabular-nums max-sm:text-lg sm:min-w-[4.5em]">{m.day(day)}</h2>
          <Link
            ref={next}
            href={menuHref(after)}
            aria-label={m.nextDay(after)}
            title={`${m.nextDay(after)} (→)`}
            aria-keyshortcuts="ArrowRight"
            className="adm-btn adm-btn-outline adm-btn-sm adm-btn-icon"
          >
            <ChevronRight aria-hidden="true" />
          </Link>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:order-1 max-sm:basis-full">
          <span className="sr-only">{m.dayStateAria}:</span>
          <Badge status tone={state === "complete" ? "positive" : state === "partial" ? "caution" : "neutral"}>
            {m.legend[state]}
          </Badge>
          {unsaved && <Badge tone="caution">{m.unsaved}</Badge>}
        </div>
        {/* The edits: undo, redo and discard since the last save, and the day copied to other days. */}
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label={e.undoAria}
            title={e.undoAria}
            aria-keyshortcuts="Control+Z Meta+Z"
            className="adm-btn adm-btn-outline adm-btn-sm adm-btn-icon"
          >
            <Undo2 aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label={e.redoAria}
            title={e.redoAria}
            aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
            className="adm-btn adm-btn-outline adm-btn-sm adm-btn-icon"
          >
            <Redo2 aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onDiscard}
            disabled={!canDiscard}
            aria-label={e.discardAria(day)}
            title={e.discardAria(day)}
            className="adm-btn adm-btn-ghost adm-btn-sm max-sm:hidden"
          >
            <RotateCcw aria-hidden="true" />
            {e.discard}
          </button>
          <button
            type="button"
            onClick={(event) => onCopy(event.currentTarget)}
            aria-label={e.copyDayAria(day)}
            title={e.copyDayAria(day)}
            className="adm-btn adm-btn-outline adm-btn-sm max-sm:hidden"
          >
            <CopyPlus aria-hidden="true" />
            {e.copyDay}
          </button>
          {/* A phone has no room for both beside the day: they wait in a menu. */}
          <Menu.Root modal={false}>
            <Menu.Trigger
              ref={more}
              type="button"
              aria-label={e.dayActionsAria(day)}
              title={e.dayActionsAria(day)}
              className="adm-btn adm-btn-outline adm-btn-sm adm-btn-icon sm:hidden"
            >
              <Ellipsis aria-hidden="true" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={12} className="z-50 outline-none">
                <Menu.Popup className={MENU_POPUP}>
                  <Menu.Item className={MENU_ITEM} disabled={!canDiscard} onClick={onDiscard}>
                    <RotateCcw aria-hidden="true" className="size-4 shrink-0 text-adm-muted" />
                    {e.discard}
                  </Menu.Item>
                  <Menu.Item className={MENU_ITEM} onClick={() => more.current && onCopy(more.current)}>
                    <CopyPlus aria-hidden="true" className="size-4 shrink-0 text-adm-muted" />
                    {e.copyDay}
                  </Menu.Item>
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        </div>
      </div>

      {/* The programs as chips, each with its own tag colour in the round (docs/plans/warm-wide-motion.md, slice 9);
          they wrap rather than scroll, so every program is on the screen. */}
      {programs.length > 1 && (
        <div className="lg:hidden">
          <ChipFilter<string>
            label={m.programsSwitchAria}
            wrap
            value={shown ?? null}
            onChange={(id) => id && onShow(id)}
            chips={programs.map((program) => ({
              key: program.id,
              label: program.name,
              icon: CalendarRange,
              glyph: <ProgramGlyph color={program.color} />,
            }))}
          />
        </div>
      )}
    </div>
  );
}

// ---------- one program ----------

function ProgramCard({
  program,
  cells,
  slots,
  dishById,
  figures,
  day,
  locale,
  offScreen,
  changed,
  others,
  board,
  onPick,
  onQuick,
  onGrams,
  onStep,
  onGramsDone,
  onServed,
  onFit,
  onFitLevel,
  onFitMeal,
  onCopyMeal,
  onCopyFrom,
}: {
  program: BoardProgram;
  cells: Record<Slot, BoardCell>;
  /** The meals the board shows (boardSlots): the same rows in every card. */
  slots: readonly Slot[];
  dishById: ReadonlyMap<string, PickerDish>;
  figures: ReadonlyMap<string, BoardDishFigures>;
  day: number;
  locale: Locale;
  /** Below lg another program is on screen: this card is hidden there (still mounted). */
  offScreen: boolean;
  /** The board's changed meals ("program id|slot"). */
  changed: ReadonlySet<string>;
  /** The other programs, for "Take from …". */
  others: BoardProgram[];
  board: Board;
  /** `level`: one calorie level's own dish, not the program's. */
  onPick: (slot: Slot, button: HTMLElement, level?: string) => void;
  onQuick: (slot: Slot, button: HTMLElement) => void;
  onGrams: (slot: Slot, levelId: string, text: string) => void;
  onStep: (slot: Slot, levelId: string, delta: number) => void;
  onGramsDone: () => void;
  onServed: (slot: Slot, levelId: string, on: boolean) => void;
  onFit: () => void;
  onFitLevel: (levelId: string) => void;
  /** No level: every level of the program that has a portion in the meal. */
  onFitMeal: (slot: Slot, levelId?: string) => void;
  onCopyMeal: (slot: Slot, button: HTMLElement | null) => void;
  onCopyFrom: (slot: Slot, from: BoardProgram) => void;
}) {
  const m = getAdminDictionary(locale).menu;
  const canFit = SLOTS.some((slot) => program.levels.some((level) => portionFigures(cells[slot], level.id, figures) !== null));

  return (
    <Panel
      flush
      aria-label={program.name}
      // Head, the day's totals and the meals (five to eight): a row of the board's grid each, shared with the other
      // cards.
      data-grams-scope=""
      className={`mb-4 grid grid-rows-subgrid gap-y-0 ${offScreen ? "max-lg:hidden" : ""}`}
      style={{ gridRow: `span ${slots.length + 2} / span ${slots.length + 2}` }}
      title={
        <span className="flex min-w-0 items-center gap-2.5">
          {/* The program's own tag colour, from the database. */}
          <span aria-hidden="true" className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: program.color }} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{program.name}</span>
        </span>
      }
      // The program's two actions under its name, in every card alike (beside it they wrapped in one card and not in
      // the next, so the heads did not match).
      description={
        <span className="mt-1 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onFit}
            disabled={!canFit}
            aria-label={m.fitAria(program.name)}
            className="adm-btn adm-btn-outline adm-btn-sm"
          >
            <Scale aria-hidden="true" />
            {m.fit}
          </button>
          {/* The program's 30 days (/menu/cycle). */}
          <Link href={cycleHref(program)} aria-label={m.allDaysAria(program.name)} className="adm-btn adm-btn-ghost adm-btn-sm px-2">
            <CalendarRange aria-hidden="true" />
            {m.allDays}
          </Link>
        </span>
      }
    >
      <LevelTotals program={program} cells={cells} figures={figures} day={day} locale={locale} />

      {slots.map((slot) => (
        <MealRow
          key={slot}
          program={program}
          slot={slot}
          cells={cells}
          dishById={dishById}
          figures={figures}
          locale={locale}
          changed={changed.has(`${program.id}|${slot}`)}
          others={others.filter((other) => {
            const cell = programCells(board, other)[slot];
            return cell.dish !== null || cell.mixed !== null;
          })}
          onPick={(button, level) => onPick(slot, button, level)}
          onQuick={(button) => onQuick(slot, button)}
          onGrams={(levelId, text) => onGrams(slot, levelId, text)}
          onStep={(levelId, delta) => onStep(slot, levelId, delta)}
          onGramsDone={onGramsDone}
          onServed={(levelId, on) => onServed(slot, levelId, on)}
          onFitLevel={onFitLevel}
          onFitMeal={(levelId) => onFitMeal(slot, levelId)}
          onCopyMeal={(button) => onCopyMeal(slot, button)}
          onCopyFrom={(from) => onCopyFrom(slot, from)}
        />
      ))}
    </Panel>
  );
}

/**
 * Each calorie level's day against its target: kcal of target with a bar (±5 % is on target), meals, macros, the day's
 * drinks (counted in the total), its print.
 */
function LevelTotals({
  program,
  cells,
  figures,
  day,
  locale,
}: {
  program: BoardProgram;
  cells: Record<Slot, BoardCell>;
  figures: ReadonlyMap<string, BoardDishFigures>;
  day: number;
  locale: Locale;
}) {
  const t = getAdminDictionary(locale);
  const m = t.menu;
  const number = new Intl.NumberFormat(numberLang[locale]);

  // Under lg (one program on a phone or a tablet) each level is two short lines, so the first meal shows on the first
  // screen: "1800 ккал · 1 170 / 1 800" with print as an icon, the bar, then the two badges in the small size. From lg
  // the total is the big figure at the right, print says its word, and the macros follow the badges.
  return (
    <div className="grid content-start gap-3 border-b border-(--adm-hairline) bg-adm-surface-muted px-4 py-3 sm:px-5 lg:gap-4 lg:py-4">
      {program.levels.map((level) => {
        const total = levelTotals(cells, level, figures);
        const deviation = total.kcal - level.kcal;
        const onTarget = withinTarget(total.kcal, level.kcal);
        const tone = total.filled === 0 ? "neutral" : onTarget ? "positive" : "caution";
        const share = level.kcal > 0 ? Math.min(1, total.kcal / level.kcal) : 0;
        const printHref = `/menu/print?variant=${encodeURIComponent(level.id)}&day=${day}`;
        const printName = m.printLevel(program.name, level.kcal);
        return (
          <div key={level.id} className="grid gap-1 lg:gap-1.5">
            <div className="flex items-center justify-between gap-x-3 gap-y-0.5 lg:flex-wrap">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 lg:items-center">
                <p className="text-sm font-semibold text-adm-text tabular-nums">{m.levelKcal(level.kcal)}</p>
                <p className="text-sm text-adm-muted tabular-nums lg:hidden">
                  <span aria-hidden="true">· </span>
                  <b className="font-semibold text-adm-text">
                    <RollingNumber value={total.kcal} format={number.format} />
                  </b>{" "}
                  / {number.format(level.kcal)}
                </p>
                <Link href={printHref} aria-label={printName} title={printName} className="adm-btn adm-btn-ghost adm-btn-sm px-2 max-lg:hidden">
                  <Printer aria-hidden="true" />
                  {m.print}
                </Link>
              </div>
              <p className="text-sm text-adm-muted tabular-nums max-lg:hidden">
                {/* The day's total rolls to each new figure as grams and dishes change. */}
                <b className="text-lg font-semibold text-adm-text">
                  <RollingNumber value={total.kcal} format={number.format} />
                </b>{" "}
                / {number.format(level.kcal)} {t.common.kcal}
              </p>
              <Link href={printHref} aria-label={printName} title={printName} className="adm-btn adm-btn-ghost adm-btn-sm adm-btn-icon -my-1 shrink-0 lg:hidden">
                <Printer aria-hidden="true" />
              </Link>
            </div>
            {/* Decoration: the figures above say the same. */}
            <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-adm-border">
              <span className={`block h-full rounded-full ${TONE_FILL[tone]}`} style={{ width: `${share * 100}%` }} />
            </span>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 lg:gap-x-2 lg:gap-y-1.5">
              <Badge status tone={tone} className="tabular-nums max-lg:gap-1 max-lg:px-2 max-lg:text-xs">
                {total.filled === 0
                  ? m.dayEmpty
                  : onTarget
                    ? deviation === 0
                      ? m.withinTarget
                      : `${m.edit.offBy(`${deviation > 0 ? "+" : "−"}${Math.abs(deviation)}`)} · ${m.withinTarget}`
                    : m.offTarget(`${deviation > 0 ? "+" : ""}${deviation}`)}
              </Badge>
              {/* A meal the level gets with no dish yet is still to fill. */}
              <Badge
                tone={total.filled >= total.meals ? "positive" : total.filled > 0 ? "caution" : "neutral"}
                className="tabular-nums max-lg:px-2 max-lg:text-xs"
              >
                <span className="max-lg:hidden">{m.meals(total.filled, total.meals)}</span>
                <span className="lg:hidden">{m.mealsShort(total.filled, total.meals)}</span>
              </Badge>
              <span className="text-sm text-adm-muted tabular-nums max-lg:hidden">
                <MacroLine protein={total.protein} fat={total.fat} carbs={total.carbs} labels={t.common} />
              </span>
              {/* The day's drinks, counted in its total against the target (DRINKS_KCAL_PER_DAY, the kitchen PDF). */}
              {total.drinks > 0 && <span className="text-sm text-adm-muted tabular-nums max-lg:text-xs">{m.drinks(total.drinks)}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------- one meal of one program ----------

/** The meal's share of each level's day that gets it: one figure, or a range when the levels differ. */
function shareLabel(program: BoardProgram, cells: Record<Slot, BoardCell>, slot: Slot): string | null {
  const shares = program.levels
    .filter((level) => isServed(cells[slot], level, slot))
    .map((level) => mealShares(levelSlots(cells, level))[slot])
    .filter((share): share is number => share !== undefined)
    .map((share) => Math.round(share));
  if (shares.length === 0) return null;
  const low = Math.min(...shares);
  const high = Math.max(...shares);
  return low === high ? `${low}` : `${low}–${high}`;
}

function MealRow({
  program,
  slot,
  cells,
  dishById,
  figures,
  locale,
  changed,
  others,
  onPick,
  onQuick,
  onGrams,
  onStep,
  onGramsDone,
  onServed,
  onFitLevel,
  onFitMeal,
  onCopyMeal,
  onCopyFrom,
}: {
  program: BoardProgram;
  slot: Slot;
  cells: Record<Slot, BoardCell>;
  dishById: ReadonlyMap<string, PickerDish>;
  figures: ReadonlyMap<string, BoardDishFigures>;
  locale: Locale;
  /** The meal differs from the saved day: marked until saved. */
  changed: boolean;
  /** The other programs with a dish in this meal: "Take from …". */
  others: BoardProgram[];
  onPick: (button: HTMLElement, level?: string) => void;
  onQuick: (button: HTMLElement) => void;
  onGrams: (levelId: string, text: string) => void;
  onStep: (levelId: string, delta: number) => void;
  onGramsDone: () => void;
  onServed: (levelId: string, on: boolean) => void;
  onFitLevel: (levelId: string) => void;
  onFitMeal: (levelId?: string) => void;
  onCopyMeal: (button: HTMLElement | null) => void;
  onCopyFrom: (from: BoardProgram) => void;
}) {
  const t = getAdminDictionary(locale);
  const m = t.menu;
  const cell = cells[slot];
  const meal = m.slots[slot];
  // Each level's recipe copy of one dish (migration 0050) shows as that main dish, not as different dishes.
  const shownId = shownCellDish(cell, (id) => dishById.get(id)?.base ?? id);
  const mixed = cell.mixed !== null && shownId === null;
  const dish = shownId ? dishById.get(shownId) : undefined;
  const filled = cell.dish !== null || cell.mixed !== null;
  const share = shareLabel(program, cells, slot);
  // An empty meal lists the levels whose meal count serves it; a meal with a dish lists every level.
  const levels = filled ? program.levels : program.levels.filter((level) => servedSlots(level.mealsPerDay).includes(slot));
  const canFit = program.levels.some((level) => portionFigures(cell, level.id, figures) !== null);
  const mealTrigger = useRef<HTMLButtonElement>(null);
  const mealActions = m.edit.mealActionsAria(program.name, meal);

  return (
    <div
      data-changed={changed || undefined}
      // A changed meal: a warm bar on its edge and a word beside its name, until it is saved.
      className="adm-row relative grid content-start gap-2.5 px-4 py-3.5 data-changed:before:absolute data-changed:before:inset-y-2 data-changed:before:left-0 data-changed:before:w-1 data-changed:before:rounded-r-full data-changed:before:bg-adm-warm sm:px-5"
    >
      <div className="-my-1 flex min-h-8 items-center gap-2">
        <p className="adm-micro min-w-0">
          {meal}
          {share !== null && <span className="tabular-nums"> · {m.sharePercent(share)}</span>}
        </p>
        {changed && (
          <Badge tone="warm" className="px-1.5 py-0 text-xs">
            {m.edit.changed}
          </Badge>
        )}
        <Menu.Root modal={false}>
          <Menu.Trigger
            ref={mealTrigger}
            type="button"
            aria-label={mealActions}
            title={mealActions}
            className="adm-btn adm-btn-ghost adm-btn-sm adm-btn-icon ml-auto -mr-1.5 size-8 min-h-8 pointer-coarse:size-11"
          >
            <Ellipsis aria-hidden="true" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={12} className="z-50 outline-none">
              <Menu.Popup className={MENU_POPUP}>
                <Menu.Item className={MENU_ITEM} disabled={!canFit} onClick={() => onFitMeal()}>
                  <Scale aria-hidden="true" />
                  {m.edit.fitMealAll}
                </Menu.Item>
                <Menu.Item className={MENU_ITEM} disabled={!filled} onClick={() => onCopyMeal(mealTrigger.current)}>
                  <CopyPlus aria-hidden="true" />
                  {m.edit.copyMeal}
                </Menu.Item>
                {others.map((other) => (
                  <Menu.Item key={other.id} className={MENU_ITEM} onClick={() => onCopyFrom(other)}>
                    <Copy aria-hidden="true" />
                    {m.edit.copyFrom(other.name)}
                  </Menu.Item>
                ))}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </div>

      {/* Each level's own dish is named under its grams. */}
      {mixed && (
        <div className="grid gap-1.5">
          <Badge tone="info" className="justify-self-start">
            {m.mixed}
          </Badge>
          <p className="adm-caption">{m.mixedHint}</p>
        </div>
      )}

      <button
        type="button"
        // The quick type-ahead search in place; the full picker is one press away from it.
        onClick={(event) => onQuick(event.currentTarget)}
        aria-haspopup="dialog"
        aria-label={m.cellAria(program.name, meal, mixed ? null : dish ? dish.name : shownId)}
        className={
          shownId
            ? "adm-btn adm-btn-outline h-auto w-full justify-start py-2 text-left whitespace-normal"
            : "adm-btn h-auto w-full justify-start border-dashed border-adm-border py-2 text-left whitespace-normal text-adm-muted hover:border-adm-accent hover:text-adm-text"
        }
      >
        {shownId ? (
          <span className="grid min-w-0 gap-0.5">
            <span className="[overflow-wrap:anywhere]">{dish ? dish.name : shownId}</span>
            {/* What a portion is made of, so a choice is informed: per 100 g (each level's copy has its own: not shown). */}
            {dish && cell.dish && (
              <span className="text-sm font-normal text-adm-muted tabular-nums">
                {m.per100}: {dish.kcal} {t.common.kcal} · <MacroLine protein={dish.protein} fat={dish.fat} carbs={dish.carbs} labels={t.common} />
              </span>
            )}
          </span>
        ) : (
          <>
            <Plus aria-hidden="true" />
            <span className="min-w-0">{m.chooseDish}</span>
          </>
        )}
      </button>

      {levels.length > 0 && (
        // Level | grams and kcal | its menu: the columns line up across the levels and meals of the card. A narrow card
        // (a phone) puts the portion's kcal on a line of its own under the grams, so the row's controls stay on one line.
        <div className="@container grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2">
          {levels.map((level) => (
            <LevelRow
              key={level.id}
              program={program}
              level={level}
              slot={slot}
              cell={cell}
              dishById={dishById}
              figures={figures}
              locale={locale}
              onPick={onPick}
              onGrams={onGrams}
              onStep={onStep}
              onGramsDone={onGramsDone}
              onServed={onServed}
              onFitLevel={() => onFitLevel(level.id)}
              onFitMeal={() => onFitMeal(level.id)}
              canFitLevel={SLOTS.some((s) => portionFigures(cells[s], level.id, figures) !== null)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const MENU_POPUP =
  "min-w-60 max-w-[calc(100vw-2rem)] origin-(--transform-origin) rounded-adm-card border border-adm-border bg-adm-surface p-1 text-adm-text shadow-(--adm-shadow-pop) outline-none transition-[opacity,scale] duration-(--motion-fast) ease-out data-ending-style:scale-[0.97] data-ending-style:opacity-0 data-starting-style:scale-[0.97] data-starting-style:opacity-0";
const MENU_ITEM =
  "flex min-h-10 cursor-pointer items-center gap-2.5 rounded-adm-btn px-3 py-2 text-sm font-medium outline-none select-none data-highlighted:bg-adm-hover pointer-coarse:min-h-11 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-adm-muted";

/**
 * One calorie level in one meal: the level, then its grams (the strongest element) and the portion's kcal, or a state
 * ("not served", a dish still to choose), and a labelled menu: a dish of its own, and whether it gets the meal.
 */
function LevelRow({
  program,
  level,
  slot,
  cell,
  dishById,
  figures,
  locale,
  onPick,
  onGrams,
  onStep,
  onGramsDone,
  onServed,
  onFitLevel,
  onFitMeal,
  canFitLevel,
}: {
  program: BoardProgram;
  level: BoardLevel;
  slot: Slot;
  cell: BoardCell;
  dishById: ReadonlyMap<string, PickerDish>;
  figures: ReadonlyMap<string, BoardDishFigures>;
  locale: Locale;
  onPick: (button: HTMLElement, level?: string) => void;
  onGrams: (levelId: string, text: string) => void;
  onStep: (levelId: string, delta: number) => void;
  onGramsDone: () => void;
  onServed: (levelId: string, on: boolean) => void;
  onFitLevel: () => void;
  onFitMeal: () => void;
  /** The level has a portion somewhere in the day. */
  canFitLevel: boolean;
}) {
  const t = getAdminDictionary(locale);
  const m = t.menu;
  const meal = m.slots[slot];
  const trigger = useRef<HTMLButtonElement>(null);
  const filled = cell.dish !== null || cell.mixed !== null;
  const levelDish = cellDish(cell, level.id);
  // Recipe copies of one main dish (migration 0050) are not a level's own dish.
  const mixed = cell.mixed !== null && shownCellDish(cell, (id) => dishById.get(id)?.base ?? id) === null;
  const served = isServed(cell, level, slot);
  const portion = served ? portionFigures(cell, level.id, figures) : null;
  const actions = m.levelActionsAria(program.name, level.kcal, meal);
  const portionKcal = portion ? `${portion.kcal} ${t.common.kcal}` : "—";
  // A level's recipe copy (migration 0050): its grams are the kitchen PDF's, so "Fit grams" leaves them (menu-board.ts
  // isFixedDish). Marked with its kitchen code; typing its grams by hand still works.
  const copyDish = served && levelDish !== null ? dishById.get(levelDish) : undefined;
  const recipe = copyDish?.base ? (
    <span
      title={m.pdfRecipeHint(copyDish.code ?? null)}
      className="inline-flex h-6 shrink-0 items-center rounded-md border border-adm-border px-1.5 text-xs font-medium whitespace-nowrap text-adm-muted"
    >
      {copyDish.code || m.pdfRecipe}
      <span className="sr-only">: {m.pdfRecipeHint(copyDish.code ?? null)}</span>
    </span>
  ) : null;

  let state: ReactNode;
  if (!served) {
    state = (
      <Badge tone="neutral" className="justify-self-start">
        {m.notServed}
      </Badge>
    );
  } else if (levelDish === null) {
    state = <span className="text-sm text-adm-muted">{filled ? m.noLevelDish : m.awaitingDish}</span>;
  } else {
    state = (
      <span className="flex min-w-0 items-center gap-3">
        <GramsField
          value={cell.grams[level.id] ?? ""}
          label={m.gramsAria(program.name, level.kcal, meal)}
          lessLabel={m.edit.gramsLess(5, program.name, level.kcal, meal)}
          moreLabel={m.edit.gramsMore(5, program.name, level.kcal, meal)}
          keysHint={m.edit.gramsKeys}
          unit={t.common.g}
          onChange={(text) => onGrams(level.id, text)}
          onStep={(delta) => onStep(level.id, delta)}
          onDone={onGramsDone}
        />
        <span className="hidden text-sm whitespace-nowrap text-adm-muted tabular-nums @min-[24rem]:inline">{portionKcal}</span>
        {recipe && <span className="hidden @min-[24rem]:inline-flex">{recipe}</span>}
      </span>
    );
  }

  return (
    <>
      <span className="inline-flex h-7 min-w-[3.25rem] items-center justify-center justify-self-start rounded-md bg-adm-surface-muted px-2 text-sm font-semibold text-adm-muted tabular-nums">
        {level.kcal}
      </span>
      <div className="flex min-w-0 items-center">{state}</div>
      <Menu.Root modal={false}>
        <Menu.Trigger ref={trigger} type="button" aria-label={actions} title={actions} className="adm-btn adm-btn-ghost adm-btn-sm adm-btn-icon">
          <Ellipsis aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={12} className="z-50 outline-none">
            <Menu.Popup className={MENU_POPUP}>
              {/* A dish of the level's own exists only beside the meal's dish: an empty meal offers serve or not. */}
              {filled && (
                <Menu.Item className={MENU_ITEM} onClick={() => trigger.current && onPick(trigger.current, level.id)}>
                  <Replace aria-hidden="true" />
                  {m.levelDishItem(level.kcal)}
                </Menu.Item>
              )}
              <Menu.CheckboxItem className={MENU_ITEM} checked={served} onCheckedChange={(on) => onServed(level.id, on)} closeOnClick>
                <span className="flex size-4 shrink-0 items-center justify-center rounded border border-adm-border">
                  <Menu.CheckboxItemIndicator>
                    <Check aria-hidden="true" className="size-3.5" />
                  </Menu.CheckboxItemIndicator>
                </span>
                {m.serveItem(level.kcal)}
              </Menu.CheckboxItem>
              {/* Fit per meal and per level (besides the program's Fit). */}
              <Menu.Separator className="my-1 h-px bg-adm-border" />
              {/* A recipe copy's grams are its level's recipe: fitting this meal would leave them (isFixedDish). */}
              <Menu.Item className={MENU_ITEM} disabled={portion === null || !!copyDish?.base} onClick={onFitMeal}>
                <Scale aria-hidden="true" />
                {m.edit.fitMeal(level.kcal)}
              </Menu.Item>
              <Menu.Item className={MENU_ITEM} disabled={!canFitLevel} onClick={onFitLevel}>
                <Scale aria-hidden="true" />
                {m.edit.fitLevel(level.kcal)}
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {served && levelDish !== null && (
        <p className="col-span-2 col-start-2 -mt-1 flex items-center gap-2 text-sm text-adm-muted tabular-nums @min-[24rem]:hidden">
          {portionKcal}
          {recipe}
        </p>
      )}
      {mixed && levelDish !== null && (
        <p className="col-span-2 col-start-2 -mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-adm-muted">
          <Badge tone="info">{m.ownDish}</Badge>
          <span className="min-w-0 [overflow-wrap:anywhere]">{dishById.get(levelDish)?.name ?? levelDish}</span>
        </p>
      )}
    </>
  );
}
