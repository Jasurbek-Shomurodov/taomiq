"use client";

import { Menu } from "@base-ui/react/menu";
import { CalendarRange, Check, ChevronLeft, ChevronRight, Ellipsis, Plus, Printer, Replace, Scale } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import { htmlLang, type Locale } from "@/i18n/config";
import type { FormState } from "@/lib/admin/actions";
import { saveMenuBoardDay } from "@/lib/admin/menu-actions";
import {
  SHARED_SLOTS,
  boardRows,
  boardSlots,
  boardSkips,
  buildBoard,
  cellDish,
  chooseDish,
  chooseLevelDish,
  clearDish,
  cycleHref,
  fitProgram,
  isServed,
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
  type Board,
  type BoardCell,
  type BoardDishFigures,
  type BoardLevel,
  type BoardProgram,
  type BoardRow,
  type BoardSkip,
} from "@/lib/admin/menu-board";
import { withinTarget } from "@/lib/admin/ration-print";
import { SLOTS, nextCycleDay, prevCycleDay, type Slot } from "@/lib/data/types";
import { Badge } from "../../kit/Badge";
import { BarLabel } from "../../kit/BarLabel";
import { BeforeHydration } from "../../kit/BeforeHydration";
import { MacroLine } from "../../kit/MacroLine";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";
import { TONE_FILL } from "../../kit/ProgressRow";
import { TopBarActions } from "../../shell/TopBarSlot";
import { DishPicker, sameMainDish, type PickerDish } from "./DishPicker";
import { menuHref, useReportDirty, useShownProgram } from "./MenuWorkspace";

/** The board's form id: the top bar's Save submits it with form=. */
const FORM_ID = "menu-board-form";

const GRAMS_MIN = 1;
const GRAMS_MAX = 2000;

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
 */
export function DayBoard({
  day,
  cycleDays,
  locale,
  programs,
  dishes,
  saved,
  savedSkips: allSkips,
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
}) {
  const router = useRouter();
  const t = getAdminDictionary(locale);
  const m = t.menu;
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<FormState>({});

  const dishById = new Map(dishes.map((dish) => [dish.id, dish]));
  const figures: ReadonlyMap<string, BoardDishFigures> = dishById;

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
  const savedKey = dayKey(saved, savedSkips);
  const [base, setBase] = useState(savedKey);
  const [board, setBoard] = useState<Board>(() => buildBoard(programs, saved, savedSkips));
  const [start, setStart] = useState<{ rows: BoardRow[]; skips: BoardSkip[] }>({ rows: saved, skips: savedSkips });
  /** The day as it was when the last save that wrote started; null when there is none. */
  const [sent, setSent] = useState<string | null>(null);
  const currentKey = dayKey(boardRows(programs, board), boardSkips(programs, board));
  if (savedKey !== base) {
    const ours = sent !== null;
    const untouched = currentKey === base || (ours && currentKey === sent);
    setBase(savedKey);
    setSent(null);
    if (untouched) setBoard(buildBoard(programs, saved, savedSkips));
    if (untouched || ours) setStart({ rows: saved, skips: savedSkips });
  }
  const dirty = currentKey !== savedKey;
  // Rows that are being saved right now are not "unsaved": no leave question for them.
  const beingSaved = pending && sent !== null && currentKey === sent;
  useReportDirty(dirty && !beingSaved);

  // One write at a time: a second Enter before the first save returns does nothing.
  const busy = useRef(false);

  function edit(next: Board) {
    setBoard(next);
    setResult({});
  }

  function save() {
    if (busy.current) return;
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
    busy.current = true;
    setSent(dayKey(rows, skips));
    startTransition(async () => {
      try {
        const levels = programs.flatMap((program) => program.levels.map((level) => level.id));
        // Only the levels on the board: a level that went from the page is neither compared nor written.
        const shown = new Set(levels);
        const outcome = await saveMenuBoardDay(
          day,
          levels,
          start.rows.filter((row) => shown.has(row.variant_id)),
          rows,
          start.skips.filter((skip) => shown.has(skip.variant_id)),
          skips,
        );
        setResult({ ok: outcome.ok, error: outcome.error });
        // Whenever the database changed, also after an error that came after a write, so the baseline is current.
        if (outcome.wrote) router.refresh();
        else setSent(null);
      } finally {
        busy.current = false;
      }
    });
  }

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


  // Below lg one program is on screen at a time (the day bar's switch); the workspace keeps the choice across days.
  const [shownId, setShownId] = useShownProgram();
  const onScreen = programs.find((program) => program.id === shownId)?.id ?? programs[0]?.id;
  // The meals on the board: the five, and the second breakfast, second lunch and evening snack where a level gets them.
  const slots = boardSlots(programs, board);

  const saveButton = (
    <button
      type="submit"
      form={FORM_ID}
      disabled={pending}
      aria-busy={pending || undefined}
      title={m.saveDay}
      className="adm-btn adm-btn-primary"
    >
      <BarLabel label={m.saveDay} pending={pending} pendingLabel={t.common.saving} />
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
        />

        {/* Scrolled to with room for the sticky day bar above it (taller below lg: two lines and the program switch). */}
        <div ref={resultRef} className="scroll-mt-28 empty:hidden max-lg:scroll-mt-48">
          {result.ok && <Notice tone="positive">{result.ok}</Notice>}
          {result.error && <Notice tone="negative">{result.error}</Notice>}
        </div>

        <div
          role="group"
          aria-label={m.boardAria(day)}
          // One column below lg (one program at a time); side by side from about 20 rem a card. The cards span the
          // grid's rows as subgrids.
          className="-mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-x-4 gap-y-0"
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
              onPick={(slot, button, level) => {
                pickerReturn.current = button;
                const target = { program: program.id, slot, opened: Date.now(), level };
                setPicking(target);
                setLastPick(target);
              }}
              onGrams={(slot, levelId, text) => edit(setGrams(board, program, slot, levelId, text))}
              onServed={(slot, levelId, on) => edit(setServed(board, program, slot, levelId, on, figures))}
              onFit={() => edit(fitProgram(board, program, figures))}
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
            if (dish && pickLevel) edit(chooseLevelDish(board, pickProgram, shown.slot, pickLevel.id, dishId, dish));
            else if (dish) edit(chooseDish(board, programs, [pickProgram.id, ...alsoFor], shown.slot, dishId, dish));
            setPicking(null);
          }}
          onRemove={() => {
            edit(clearDish(board, pickProgram, shown.slot));
            setPicking(null);
          }}
        />
      )}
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
}) {
  const m = getAdminDictionary(locale).menu;
  const prev = useRef<HTMLAnchorElement>(null);
  const next = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target instanceof Element ? event.target : null;
      // Arrows that move inside something (a field, a menu, a switch, the day grid's links) keep their own meaning.
      if (target?.closest("input, textarea, select, [contenteditable], [role=menu], [role=dialog], [role=alertdialog], .adm-segmented, nav")) return;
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
    <div className="sticky top-0 z-20 -mx-2 grid gap-2.5 border-b border-(--adm-hairline) bg-adm-page px-2 pt-1 pb-3">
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
        <span className="sr-only">{m.dayStateAria}:</span>
        <Badge status tone={state === "complete" ? "positive" : state === "partial" ? "caution" : "neutral"}>
          {m.legend[state]}
        </Badge>
        {unsaved && (
          <Badge tone="caution" className="ml-auto">
            {m.unsaved}
          </Badge>
        )}
      </div>

      {programs.length > 1 && (
        <div role="group" aria-label={m.programsSwitchAria} className="adm-segmented w-full lg:hidden">
          {programs.map((program) => (
            <button key={program.id} type="button" aria-pressed={program.id === shown} onClick={() => onShow(program.id)}>
              {/* The program's own tag colour, from the database. */}
              <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: program.color }} />
              {program.name}
            </button>
          ))}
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
  onPick,
  onGrams,
  onServed,
  onFit,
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
  /** `level`: one calorie level's own dish, not the program's. */
  onPick: (slot: Slot, button: HTMLElement, level?: string) => void;
  onGrams: (slot: Slot, levelId: string, text: string) => void;
  onServed: (slot: Slot, levelId: string, on: boolean) => void;
  onFit: () => void;
}) {
  const m = getAdminDictionary(locale).menu;
  const canFit = SLOTS.some((slot) => program.levels.some((level) => portionFigures(cells[slot], level.id, figures) !== null));

  return (
    <Panel
      flush
      aria-label={program.name}
      // Head, the day's totals and the meals (five to eight): a row of the board's grid each, shared with the other
      // cards.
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
          onPick={(button, level) => onPick(slot, button, level)}
          onGrams={(levelId, text) => onGrams(slot, levelId, text)}
          onServed={(levelId, on) => onServed(slot, levelId, on)}
        />
      ))}
    </Panel>
  );
}

/** Each calorie level's day against its target: kcal of target with a bar (±5 % is on target), meals, macros, its print. */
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
  const number = new Intl.NumberFormat(htmlLang[locale]);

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
                  <b className="font-semibold text-adm-text">{number.format(total.kcal)}</b> / {number.format(level.kcal)}
                </p>
                <Link href={printHref} aria-label={printName} title={printName} className="adm-btn adm-btn-ghost adm-btn-sm px-2 max-lg:hidden">
                  <Printer aria-hidden="true" />
                  {m.print}
                </Link>
              </div>
              <p className="text-sm text-adm-muted tabular-nums max-lg:hidden">
                <b className="text-lg font-semibold text-adm-text">{number.format(total.kcal)}</b> / {number.format(level.kcal)}{" "}
                {t.common.kcal}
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
                {total.filled === 0 ? m.dayEmpty : onTarget ? m.withinTarget : m.offTarget(`${deviation > 0 ? "+" : ""}${deviation}`)}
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
  onPick,
  onGrams,
  onServed,
}: {
  program: BoardProgram;
  slot: Slot;
  cells: Record<Slot, BoardCell>;
  dishById: ReadonlyMap<string, PickerDish>;
  figures: ReadonlyMap<string, BoardDishFigures>;
  locale: Locale;
  onPick: (button: HTMLElement, level?: string) => void;
  onGrams: (levelId: string, text: string) => void;
  onServed: (levelId: string, on: boolean) => void;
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

  return (
    <div className="adm-row grid content-start gap-2.5 px-4 py-3.5 sm:px-5">
      <p className="adm-micro">
        {meal}
        {share !== null && <span className="tabular-nums"> · {m.sharePercent(share)}</span>}
      </p>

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
        onClick={(event) => onPick(event.currentTarget)}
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
        // Level | grams and kcal | its menu: the columns line up across the levels and meals of the card.
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2">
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
              onServed={onServed}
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
  onServed,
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
  onServed: (levelId: string, on: boolean) => void;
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
        <span className="relative w-24 shrink-0">
          <input
            aria-label={m.gramsAria(program.name, level.kcal, meal)}
            type="text"
            inputMode="numeric"
            enterKeyHint="done"
            autoComplete="off"
            placeholder="—"
            value={cell.grams[level.id] ?? ""}
            onChange={(event) => onGrams(level.id, event.target.value)}
            className="adm-input adm-input-compact w-full pr-8 text-right font-semibold tabular-nums"
          />
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-adm-muted">
            {t.common.g}
          </span>
        </span>
        <span className="text-sm whitespace-nowrap text-adm-muted tabular-nums">
          {portion ? `${portion.kcal} ${t.common.kcal}` : "—"}
        </span>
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
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {mixed && levelDish !== null && (
        <p className="col-span-2 col-start-2 -mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-adm-muted">
          <Badge tone="info">{m.ownDish}</Badge>
          <span className="min-w-0 [overflow-wrap:anywhere]">{dishById.get(levelDish)?.name ?? levelDish}</span>
        </p>
      )}
    </>
  );
}
