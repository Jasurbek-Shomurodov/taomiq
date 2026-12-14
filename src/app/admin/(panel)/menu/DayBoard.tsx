"use client";

import { CalendarRange, Plus, Printer, Replace, Scale } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import type { FormState } from "@/lib/admin/actions";
import { saveMenuBoardDay } from "@/lib/admin/menu-actions";
import {
  SHARED_SLOTS,
  boardRows,
  boardSkips,
  buildBoard,
  cellDish,
  chooseDish,
  chooseLevelDish,
  clearDish,
  cycleHref,
  fitProgram,
  isServed,
  levelTotals,
  liveSkips,
  missingPortion,
  portionFigures,
  programCells,
  rowsKey,
  servedSlots,
  skipsKey,
  setGrams,
  setServed,
  type Board,
  type BoardCell,
  type BoardDishFigures,
  type BoardProgram,
  type BoardRow,
  type BoardSkip,
} from "@/lib/admin/menu-board";
import { withinTarget } from "@/lib/admin/ration-print";
import { SLOTS, type Slot } from "@/lib/data/types";
import { Badge } from "../../kit/Badge";
import { BarLabel } from "../../kit/BarLabel";
import { BeforeHydration } from "../../kit/BeforeHydration";
import { CheckRow } from "../../kit/CheckRow";
import { MacroLine } from "../../kit/MacroLine";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";
import { TopBarActions } from "../../shell/TopBarSlot";
import { DishPicker, type PickerDish } from "./DishPicker";
import { useReportDirty } from "./MenuWorkspace";

/** The board's form id: the top bar's Save submits it with form=. */
const FORM_ID = "menu-board-form";

const GRAMS_MIN = 1;
const GRAMS_MAX = 2000;

/**
 * One day of the 30-day menu for every program (docs/plans/menu-day-board.md, slice 1): a card per program, a row per
 * meal with the program's dish and, per calorie level, whether it gets the meal, its grams, the portion's kcal and a
 * dish of its own (docs/plans/calorie-levels.md, slice 3), then each level's day against its target. Keyed by day, so
 * it starts from the saved day on every switch. One Save writes every level.
 *
 * The cards sit in one grid and span its rows as a subgrid, so on a wide window the meal rows line up across the
 * programs; on a phone the grid has one column and the cards stack.
 */
export function DayBoard({
  day,
  locale,
  programs,
  dishes,
  saved,
  savedSkips: allSkips,
}: {
  day: number;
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

      <div ref={resultRef} className="empty:hidden">
        {result.ok && <Notice tone="positive">{result.ok}</Notice>}
        {result.error && <Notice tone="negative">{result.error}</Notice>}
      </div>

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

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="adm-title">{m.day(day)}</h2>
          {dirty && !beingSaved && <Badge tone="caution">{m.unsaved}</Badge>}
        </div>

        <div
          role="group"
          aria-label={m.boardAria(day)}
          // One column on a phone; side by side from about 20 rem a card. The cards span the grid's rows as subgrids.
          className="-mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-x-4 gap-y-0"
        >
          {programs.map((program) => (
            <ProgramCard
              key={program.id}
              program={program}
              cells={programCells(board, program)}
              dishById={dishById}
              figures={figures}
              day={day}
              locale={locale}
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
          meal={m.slots[shown.slot]}
          program={pickLevel ? `${pickProgram.name} ${pickLevel.kcal}` : pickProgram.name}
          lead={pickLevel ? m.levelPickerLead(day, pickLevel.kcal) : undefined}
          dishes={dishes}
          current={pickLevel ? cellDish(pickCell, pickLevel.id) : pickCell.mixed ? null : pickCell.dish}
          // One level's own dish goes to that level only: no other programs, and no "Remove" (its tick does that).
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

// ---------- one program ----------

function ProgramCard({
  program,
  cells,
  dishById,
  figures,
  day,
  locale,
  onPick,
  onGrams,
  onServed,
  onFit,
}: {
  program: BoardProgram;
  cells: Record<Slot, BoardCell>;
  dishById: ReadonlyMap<string, PickerDish>;
  figures: ReadonlyMap<string, BoardDishFigures>;
  day: number;
  locale: Locale;
  /** `level`: one calorie level's own dish, not the program's. */
  onPick: (slot: Slot, button: HTMLElement, level?: string) => void;
  onGrams: (slot: Slot, levelId: string, text: string) => void;
  onServed: (slot: Slot, levelId: string, on: boolean) => void;
  onFit: () => void;
}) {
  const t = getAdminDictionary(locale);
  const m = t.menu;
  const canFit = SLOTS.some((slot) => program.levels.some((level) => portionFigures(cells[slot], level.id, figures) !== null));

  return (
    <Panel
      flush
      aria-label={program.name}
      // Head, five meals and the day's totals: seven rows of the board's grid, shared with the other cards.
      className="row-span-7 mb-4 grid grid-rows-subgrid gap-y-0"
      title={
        <span className="flex min-w-0 items-center gap-2.5">
          {/* The program's own tag colour, from the database. */}
          <span aria-hidden="true" className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: program.color }} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{program.name}</span>
        </span>
      }
      description={<span className="tabular-nums">{m.levelsLine(program.levels.map((level) => `${level.kcal}`).join(" / "))}</span>}
      actions={
        <>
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
          <Link href={cycleHref(program)} aria-label={m.allDaysAria(program.name)} className="adm-btn adm-btn-ghost adm-btn-sm">
            <CalendarRange aria-hidden="true" />
            {m.allDays}
          </Link>
        </>
      }
    >
      {SLOTS.map((slot) => (
        <MealRow
          key={slot}
          program={program}
          slot={slot}
          cell={cells[slot]}
          dishById={dishById}
          figures={figures}
          locale={locale}
          onPick={(button, level) => onPick(slot, button, level)}
          onGrams={(levelId, text) => onGrams(slot, levelId, text)}
          onServed={(levelId, on) => onServed(slot, levelId, on)}
        />
      ))}

      {/* The day of each calorie level against its target. */}
      <div className="grid content-start gap-4 bg-adm-page px-4 py-4 sm:px-5">
        {program.levels.map((level) => {
          const total = levelTotals(cells, level, figures);
          const deviation = total.kcal - level.kcal;
          return (
            <div key={level.id} className="grid gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="adm-caption font-medium">
                  {m.total} · <span className="tabular-nums">{level.kcal}</span>
                </p>
                <Link
                  href={`/menu/print?variant=${encodeURIComponent(level.id)}&day=${day}`}
                  aria-label={m.printLevel(program.name, level.kcal)}
                  title={m.printLevel(program.name, level.kcal)}
                  className="adm-btn adm-btn-outline adm-btn-sm"
                >
                  <Printer aria-hidden="true" />
                  {m.print}
                </Link>
              </div>
              <p className="tabular-nums">
                <span className="text-2xl font-semibold leading-tight text-adm-text">{total.kcal}</span>{" "}
                <span className="font-medium text-adm-muted">
                  / {level.kcal} {t.common.kcal}
                </span>
              </p>
              <p className="text-sm text-adm-muted tabular-nums">
                <MacroLine protein={total.protein} fat={total.fat} carbs={total.carbs} labels={t.common} />
              </p>
              <div className="flex flex-wrap gap-2">
                <Badge
                  status
                  tone={total.filled === 0 ? "neutral" : withinTarget(total.kcal, level.kcal) ? "positive" : "caution"}
                  className="tabular-nums"
                >
                  {total.filled === 0
                    ? m.dayEmpty
                    : withinTarget(total.kcal, level.kcal)
                      ? m.withinTarget
                      : m.offTarget(`${deviation > 0 ? "+" : ""}${deviation}`)}
                </Badge>
                {/* A meal the level gets with no dish yet is still to fill. */}
                <Badge
                  tone={total.filled >= total.meals ? "positive" : total.filled > 0 ? "caution" : "neutral"}
                  className="tabular-nums"
                >
                  {m.meals(total.filled, total.meals)}
                </Badge>
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

// ---------- one meal of one program ----------

function MealRow({
  program,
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
  const dish = cell.dish ? dishById.get(cell.dish) : undefined;
  const filled = cell.dish !== null || cell.mixed !== null;
  // A dish the catalogue no longer has (it cannot happen through the database's keys): its id, never a blank.
  const dishName = (id: string) => dishById.get(id)?.name ?? id;

  return (
    <div className="adm-row grid content-start gap-2 px-4 py-3 sm:px-5">
      <p className="adm-micro">{meal}</p>

      {/* Each level's own dish is named under its grams. */}
      {cell.mixed && (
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
        aria-label={m.cellAria(program.name, meal, cell.mixed ? null : dish ? dish.name : cell.dish)}
        className={
          cell.dish
            ? "adm-btn adm-btn-outline h-auto w-full justify-start py-2 text-left whitespace-normal"
            : "adm-btn h-auto w-full justify-start border-dashed border-adm-border py-2 text-left whitespace-normal text-adm-muted hover:border-adm-accent hover:text-adm-text"
        }
      >
        {cell.dish ? (
          <span className="min-w-0 [overflow-wrap:anywhere]">{dish ? dish.name : cell.dish}</span>
        ) : (
          <>
            <Plus aria-hidden="true" />
            <span className="min-w-0">{m.chooseDish}</span>
          </>
        )}
      </button>

      {/* An empty meal: which levels it is still to fill for. Untick a level that does not get it that day. */}
      {!filled && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {program.levels
            .filter((level) => servedSlots(level.mealsPerDay).includes(slot))
            .map((level) => (
              <CheckRow
                key={level.id}
                checked={isServed(cell, level, slot)}
                aria-label={m.servedAria(program.name, level.kcal, meal)}
                onChange={(event) => onServed(level.id, event.target.checked)}
                className="text-sm font-semibold tabular-nums"
              >
                {level.kcal}
              </CheckRow>
            ))}
        </div>
      )}

      {/* Per calorie level: whether it gets the meal (the tick), its grams and kcal, and a dish of its own. */}
      {filled &&
        program.levels.map((level) => {
          const levelDish = cellDish(cell, level.id);
          const served = isServed(cell, level, slot);
          const portion = served ? portionFigures(cell, level.id, figures) : null;
          return (
            <div key={level.id} className="grid gap-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <CheckRow
                  checked={served}
                  aria-label={m.servedAria(program.name, level.kcal, meal)}
                  onChange={(event) => onServed(level.id, event.target.checked)}
                  className="w-[4.75rem] shrink-0 text-sm font-semibold tabular-nums"
                >
                  {level.kcal}
                </CheckRow>
                <input
                  aria-label={m.gramsAria(program.name, level.kcal, meal)}
                  type="text"
                  inputMode="numeric"
                  enterKeyHint="done"
                  autoComplete="off"
                  placeholder="—"
                  disabled={!served || levelDish === null}
                  value={cell.grams[level.id] ?? ""}
                  onChange={(event) => onGrams(level.id, event.target.value)}
                  className="adm-input adm-input-compact w-20 text-right tabular-nums"
                />
                <span className="text-sm text-adm-muted">{t.common.g}</span>
                <span className="ml-auto text-sm tabular-nums text-adm-muted">
                  {portion ? (
                    <>
                      <b className="font-semibold text-adm-text">{portion.kcal}</b> {t.common.kcal}
                    </>
                  ) : (
                    "—"
                  )}
                </span>
                <button
                  type="button"
                  onClick={(event) => onPick(event.currentTarget, level.id)}
                  aria-label={m.levelDishAria(program.name, level.kcal, meal)}
                  title={m.levelDish}
                  className="adm-btn adm-btn-ghost adm-btn-sm adm-btn-icon"
                >
                  <Replace aria-hidden="true" />
                </button>
              </div>
              {cell.mixed && (
                <p className="adm-caption pl-7 [overflow-wrap:anywhere]">{levelDish ? dishName(levelDish) : m.noLevelDish}</p>
              )}
            </div>
          );
        })}
    </div>
  );
}
