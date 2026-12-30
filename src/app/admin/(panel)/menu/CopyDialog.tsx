"use client";

import { Dialog } from "@base-ui/react/dialog";
import { LoaderCircle } from "lucide-react";
import { useState, useTransition, type RefObject } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { saveMenuBoardDay } from "@/lib/admin/menu-actions";
import {
  BOARD_GRAMS,
  copyIntoDay,
  missingPortion,
  programCells,
  type Board,
  type BoardProgram,
  type BoardRow,
  type BoardSkip,
  type LevelRecipes,
} from "@/lib/admin/menu-board";
import type { Slot } from "@/lib/data/types";
import { Notice } from "../../kit/Notice";

const enterExit =
  "transition-[opacity,scale] duration-(--duration-base) ease-out-calm data-starting-style:opacity-0 data-ending-style:opacity-0 data-ending-style:duration-(--motion-exit) data-ending-style:ease-exit";

type Step = "pick" | "check" | "running" | "done";
type Outcome = { saved: number[]; failed: { day: number; error: string }[]; unchanged: boolean };

/**
 * "Copy day to…" and "Copy meal to…" (docs/plans/menu-editing-ease.md, item 5). Three steps in one dialog: the target
 * days (and, for a whole day on the board, all programs or one), then what each day will lose (the meals that change and
 * the dishes they replace), then the copy itself, one day at a time through the board's own save (saveMenuBoardDay)
 * with its check that nobody changed those meals meanwhile: a day that fails says why, the others are still copied.
 * Dishes, grams and ticks are copied as they are (copyIntoDay). `source` is the meals as the board shows them.
 */
export function CopyDialog({
  open,
  onClose,
  returnFocus,
  locale,
  title,
  sourceDay,
  cycleDays,
  programs,
  chooseProgram,
  slots,
  source,
  recipes,
  savedDay,
  dishName,
  onCopied,
}: {
  open: boolean;
  onClose: () => void;
  returnFocus: RefObject<HTMLElement | null>;
  locale: Locale;
  title: string;
  sourceDay: number;
  cycleDays: number;
  /** The programs copied (all of them unless `chooseProgram` lets the person pick one). */
  programs: BoardProgram[];
  chooseProgram: boolean;
  /** The meals copied: every meal for a day, one for a meal. */
  slots: readonly Slot[];
  source: Board;
  /** The levels' own recipe copies: a level still on a main dish it has its own copy of is copied with that copy. */
  recipes: LevelRecipes;
  /** A target day as saved: its rows and skips (any levels; copyIntoDay keeps those of the programs copied). */
  savedDay: (day: number) => { rows: BoardRow[]; skips: BoardSkip[] };
  dishName: (id: string) => string;
  /** At least one day was written: refresh what the page shows. */
  onCopied: () => void;
}) {
  const t = getAdminDictionary(locale);
  const m = t.menu;
  const e = m.edit;
  const [step, setStep] = useState<Step>("pick");
  const [days, setDays] = useState<Set<number>>(new Set());
  const [only, setOnly] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [, startTransition] = useTransition();

  const scope = only ? programs.filter((program) => program.id === only) : programs;
  const chosen = [...days].sort((a, b) => a - b);
  const plan = () => chosen.map((day) => ({ day, ...copyIntoDay(scope, source, savedDay(day), slots, recipes) }));
  // What the check step shows is frozen when it opens, and exactly that is written: a refresh meanwhile changes nothing
  // here (the server's stale check still refuses a day someone else changed).
  const [plans, setPlans] = useState<ReturnType<typeof plan>>([]);
  const toWrite = plans.filter((one) => one.changes.length > 0);
  const others = Array.from({ length: cycleDays }, (_, i) => i + 1).filter((d) => d !== sourceDay);
  const hasDish = scope.some((program) => slots.some((slot) => {
    const cell = programCells(source, program)[slot];
    return cell.dish !== null || cell.mixed !== null;
  }));

  function next() {
    if (chosen.length === 0) return setError(e.copyPickDay);
    if (!hasDish) return setError(e.copyEmpty);
    // Any gap in the meals copied (only those: a gap elsewhere on the board is not copied).
    const missing = missingPortion(scope, source, slots);
    if (missing) {
      return setError(m.missingPortion(missing.program.name, missing.level.kcal, m.slots[missing.slot]));
    }
    const frozen = plan();
    const rows = frozen.flatMap((one) => one.rows);
    if (rows.some((row) => !Number.isInteger(row.weight_g) || row.weight_g < BOARD_GRAMS[0] || row.weight_g > BOARD_GRAMS[1])) {
      return setError(m.weightRange(BOARD_GRAMS[0], BOARD_GRAMS[1]));
    }
    setPlans(frozen);
    setError(null);
    setStep("check");
  }

  function run() {
    const levels = scope.flatMap((program) => program.levels.map((level) => level.id));
    const list = toWrite;
    if (list.length === 0) {
      setOutcome({ saved: [], failed: [], unchanged: true });
      setStep("done");
      return;
    }
    setStep("running");
    setDone(0);
    startTransition(async () => {
      const result: Outcome = { saved: [], failed: [], unchanged: false };
      let wrote = false;
      for (const one of list) {
        try {
          const answer = await saveMenuBoardDay(one.day, levels, one.start.rows, one.rows, one.start.skips, one.skips);
          if (answer.wrote) wrote = true;
          if (answer.error) result.failed.push({ day: one.day, error: answer.error });
          else result.saved.push(one.day);
        } catch {
          result.failed.push({ day: one.day, error: t.common.saveFailed("") });
        }
        setDone((n) => n + 1);
      }
      setOutcome(result);
      setStep("done");
      if (wrote) onCopied();
    });
  }

  const programName = (id: string) => programs.find((program) => program.id === id)?.name ?? id;
  const toggle = (day: number) => {
    const next = new Set(days);
    if (next.has(day)) next.delete(day);
    else next.add(day);
    setDays(next);
    setError(null);
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        // A copy in flight finishes first.
        if (!next && step !== "running") onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className={`fixed inset-0 isolate z-50 bg-adm-scrim ${enterExit}`} />
        <Dialog.Popup
          finalFocus={() => {
            const el = returnFocus.current;
            return el && el.isConnected && el.getClientRects().length > 0 ? el : true;
          }}
          className={`fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[36rem] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-adm-dialog border border-adm-border bg-adm-surface text-adm-text shadow-(--adm-shadow-pop) outline-none data-starting-style:scale-[0.97] data-ending-style:scale-[0.97] ${enterExit}`}
        >
          <div className="grid gap-1 border-b border-adm-border p-4 sm:p-5">
            <Dialog.Title className="text-lg font-bold tracking-display text-adm-text [overflow-wrap:anywhere]">{title}</Dialog.Title>
            <Dialog.Description className="text-sm text-pretty text-adm-muted">
              {step === "check" ? e.copyCheck : e.copyLead}
            </Dialog.Description>
          </div>

          <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto p-4 sm:p-5">
            {step === "pick" && (
              <>
                <fieldset className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                  <legend className="adm-caption float-left font-medium">{e.copyDays}</legend>
                  <span className="flex justify-end gap-1">
                    <button type="button" className="adm-btn adm-btn-ghost adm-btn-sm" onClick={() => setDays(new Set(others))}>
                      {e.copyAllDays}
                    </button>
                    <button type="button" className="adm-btn adm-btn-ghost adm-btn-sm" onClick={() => setDays(new Set())}>
                      {e.copyNoDays}
                    </button>
                  </span>
                  <div className="col-span-2 grid grid-cols-6 gap-1.5 sm:grid-cols-10">
                    {Array.from({ length: cycleDays }, (_, i) => i + 1).map((d) => {
                      const self = d === sourceDay;
                      const on = days.has(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          disabled={self}
                          aria-pressed={self ? undefined : on}
                          aria-label={m.day(d)}
                          title={m.day(d)}
                          onClick={() => toggle(d)}
                          className={`flex aspect-square min-h-10 w-full items-center justify-center rounded-lg border text-sm tabular-nums transition-colors pointer-coarse:min-h-11 ${
                            self
                              ? "cursor-not-allowed border-adm-highlight bg-adm-highlight text-adm-on-highlight"
                              : on
                                ? "border-adm-accent bg-adm-accent font-semibold text-adm-on-accent"
                                : "border-adm-border bg-adm-surface text-adm-text hover:bg-adm-hover"
                          }`}
                        >
                          {d}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {chooseProgram && programs.length > 1 && (
                  <fieldset className="grid gap-1">
                    <legend className="adm-caption mb-1 font-medium">{e.copyPrograms}</legend>
                    <div role="group" aria-label={e.copyPrograms} className="adm-segmented w-full">
                      {[{ id: null, name: e.copyAllPrograms, color: null }, ...programs.map((p) => ({ id: p.id as string | null, name: p.name, color: p.color as string | null }))].map(
                        (item) => (
                          <button
                            key={item.id ?? "all"}
                            type="button"
                            aria-pressed={only === item.id}
                            onClick={() => setOnly(item.id)}
                          >
                            {item.color && (
                              // The program's own tag colour, from the database.
                              <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: item.color }} />
                            )}
                            {item.name}
                          </button>
                        ),
                      )}
                    </div>
                  </fieldset>
                )}
              </>
            )}

            {step === "check" && (
              <ul className="grid gap-3">
                {plans.map((plan) => (
                  <li key={plan.day} className="grid gap-1">
                    <p className="text-sm font-semibold tabular-nums">{m.day(plan.day)}</p>
                    {plan.changes.length === 0 ? (
                      <p className="text-sm text-adm-muted">{e.copySame}</p>
                    ) : (
                      <ul className="grid gap-0.5 text-sm text-adm-muted">
                        {plan.changes.map((change) => {
                          const meal = scope.length > 1 ? `${programName(change.program)} · ${m.slots[change.slot]}` : m.slots[change.slot];
                          return (
                            <li key={`${change.program}|${change.slot}`} className="[overflow-wrap:anywhere]">
                              {change.replaced.length > 0
                                ? e.copyReplaces(meal, change.replaced.map(dishName).filter((name, i, all) => all.indexOf(name) === i).join(", "))
                                : e.copyFills(meal)}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}

            {step === "running" && (
              <p role="status" className="inline-flex items-center gap-2 text-sm text-adm-muted">
                <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                {e.copyRunning(done, toWrite.length)}
              </p>
            )}

            {step === "done" && outcome && (
              <div className="grid gap-2">
                {outcome.unchanged && <Notice tone="info">{e.copyNothing}</Notice>}
                {outcome.saved.length > 0 && <Notice tone="positive">{e.copyDone(outcome.saved.join(", "))}</Notice>}
                {outcome.failed.map((fail) => (
                  <Notice key={fail.day} tone="negative">
                    {e.copyFailed(fail.day, fail.error)}
                  </Notice>
                ))}
              </div>
            )}

            {error && (
              <p role="alert" className="text-sm text-pretty text-adm-negative">
                {error}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-adm-border p-4 sm:px-5">
            {step === "pick" && (
              <>
                <Dialog.Close className="adm-btn adm-btn-outline">{t.common.cancel}</Dialog.Close>
                <button type="button" onClick={next} className="adm-btn adm-btn-primary">
                  {e.copyNext}
                </button>
              </>
            )}
            {step === "check" && (
              <>
                <button type="button" onClick={() => setStep("pick")} className="adm-btn adm-btn-outline">
                  {e.copyBack}
                </button>
                <button type="button" onClick={run} className="adm-btn adm-btn-primary">
                  {toWrite.length > 0 ? e.copyRun(toWrite.length) : e.copyClose}
                </button>
              </>
            )}
            {step === "running" && (
              <button type="button" disabled aria-busy="true" className="adm-btn adm-btn-primary">
                {t.common.saving}
              </button>
            )}
            {step === "done" && <Dialog.Close className="adm-btn adm-btn-primary">{e.copyClose}</Dialog.Close>}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
