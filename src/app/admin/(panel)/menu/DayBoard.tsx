"use client";

import { CalendarRange, Plus, Printer, Scale, TriangleAlert } from "lucide-react";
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
  buildBoard,
  cellDish,
  chooseDish,
  clearDish,
  cycleHref,
  fitProgram,
  levelTotals,
  portionFigures,
  programCells,
  rowsKey,
  setGrams,
  type Board,
  type BoardCell,
  type BoardDishFigures,
  type BoardProgram,
  type BoardRow,
} from "@/lib/admin/menu-board";
import { withinTarget } from "@/lib/admin/ration-print";
import { SLOTS, type Slot } from "@/lib/data/types";
import { Badge } from "../../kit/Badge";
import { BarLabel } from "../../kit/BarLabel";
import { BeforeHydration } from "../../kit/BeforeHydration";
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
 * meal with the program's dish and, per calorie level, its grams and the portion's kcal, then each level's day against
 * its target. Keyed by day, so it starts from the saved day on every switch. One Save writes every level.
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
}: {
  day: number;
  locale: Locale;
  programs: BoardProgram[];
  dishes: PickerDish[];
  saved: BoardRow[];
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
  // `start` is the day as the board believes the database holds it: the save sends it with the edited rows, and the
  // server writes only the pairs that differ between the two and refuses the save if someone else changed one of
  // them meanwhile. It moves to the saved rows when the board is rebuilt, and after a save of this board has written
  // (the refresh then brings what it wrote); a change that came from elsewhere while the board has edits leaves it,
  // so the next save finds the conflict.
  const savedKey = rowsKey(saved);
  const [base, setBase] = useState(savedKey);
  const [board, setBoard] = useState<Board>(() => buildBoard(programs, saved));
  const [start, setStart] = useState<BoardRow[]>(saved);
  /** The rows as they were when the last save that wrote started; null when there is none. */
  const [sent, setSent] = useState<string | null>(null);
  const currentKey = rowsKey(boardRows(programs, board));
  if (savedKey !== base) {
    const ours = sent !== null;
    const untouched = currentKey === base || (ours && currentKey === sent);
    setBase(savedKey);
    setSent(null);
    if (untouched) setBoard(buildBoard(programs, saved));
    if (untouched || ours) setStart(saved);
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
    const rows = boardRows(programs, board);
    if (rows.some((row) => !Number.isInteger(row.weight_g) || row.weight_g < GRAMS_MIN || row.weight_g > GRAMS_MAX)) {
      setResult({ error: m.weightRange(GRAMS_MIN, GRAMS_MAX) });
      return;
    }
    busy.current = true;
    setSent(rowsKey(rows));
    startTransition(async () => {
      try {
        const levels = programs.flatMap((program) => program.levels.map((level) => level.id));
        // Only the levels on the board: a level that went from the page is neither compared nor written.
        const shown = new Set(levels);
        const outcome = await saveMenuBoardDay(
          day,
          levels,
          start.filter((row) => shown.has(row.variant_id)),
          rows,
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
  // mounted while it closes, so the dialog can give focus back), and the button to return focus to.
  type Target = { program: string; slot: Slot; opened: number };
  const [picking, setPicking] = useState<Target | null>(null);
  const [lastPick, setLastPick] = useState<Target | null>(null);
  const pickerReturn = useRef<HTMLElement | null>(null);
  const shown = picking ?? lastPick;
  const pickProgram = shown ? programs.find((p) => p.id === shown.program) : undefined;
  const pickCell = shown && pickProgram ? programCells(board, pickProgram)[shown.slot] : undefined;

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
              onPick={(slot, button) => {
                pickerReturn.current = button;
                const target = { program: program.id, slot, opened: Date.now() };
                setPicking(target);
                setLastPick(target);
              }}
              onGrams={(slot, levelId, text) => edit(setGrams(board, program, slot, levelId, text))}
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
          program={pickProgram.name}
          dishes={dishes}
          current={pickCell.mixed ? null : pickCell.dish}
          others={programs
            .filter((p) => p.id !== pickProgram.id)
            .map((p) => ({ id: p.id, name: p.name, color: p.color, active: p.active }))}
          shareByDefault={SHARED_SLOTS.includes(shown.slot)}
          canRemove={pickCell.dish !== null || pickCell.mixed !== null}
          onChoose={(dishId, alsoFor) => {
            const dish = dishById.get(dishId);
            if (dish) edit(chooseDish(board, programs, [pickProgram.id, ...alsoFor], shown.slot, dishId, dish));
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
  onFit,
}: {
  program: BoardProgram;
  cells: Record<Slot, BoardCell>;
  dishById: ReadonlyMap<string, PickerDish>;
  figures: ReadonlyMap<string, BoardDishFigures>;
  day: number;
  locale: Locale;
  onPick: (slot: Slot, button: HTMLElement) => void;
  onGrams: (slot: Slot, levelId: string, text: string) => void;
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
          onPick={(button) => onPick(slot, button)}
          onGrams={(levelId, text) => onGrams(slot, levelId, text)}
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
                <Badge tone={total.filled >= total.meals ? "positive" : "neutral"} className="tabular-nums">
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
}: {
  program: BoardProgram;
  slot: Slot;
  cell: BoardCell;
  dishById: ReadonlyMap<string, PickerDish>;
  figures: ReadonlyMap<string, BoardDishFigures>;
  locale: Locale;
  onPick: (button: HTMLElement) => void;
  onGrams: (levelId: string, text: string) => void;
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

      {cell.mixed && (
        <div className="grid gap-1.5">
          <Badge tone="caution" icon={<TriangleAlert aria-hidden="true" className="size-3.5" />} className="justify-self-start">
            {m.mixed}
          </Badge>
          <ul className="grid gap-0.5 text-sm">
            {program.levels.map((level) => {
              const id = cell.mixed?.[level.id] ?? null;
              return (
                <li key={level.id} className="[overflow-wrap:anywhere]">
                  <span className="tabular-nums text-adm-muted">{level.kcal}:</span> {id ? dishName(id) : "—"}
                </li>
              );
            })}
          </ul>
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

      {filled &&
        program.levels.map((level) => {
          const levelDish = cellDish(cell, level.id);
          const portion = portionFigures(cell, level.id, figures);
          return (
            <label key={level.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="w-12 shrink-0 text-sm font-semibold tabular-nums text-adm-text">{level.kcal}</span>
              <input
                aria-label={m.gramsAria(program.name, level.kcal, meal)}
                type="text"
                inputMode="numeric"
                enterKeyHint="done"
                autoComplete="off"
                placeholder="—"
                disabled={levelDish === null}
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
            </label>
          );
        })}
    </div>
  );
}
