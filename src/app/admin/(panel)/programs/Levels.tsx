"use client";

import { Archive, CalendarRange, CircleCheck, LoaderCircle, Pencil, Plus, RotateCcw, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useId, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { formatDate } from "@/lib/dates";
import { nearestLevel } from "@/lib/admin/level-menu";
import { cycleHref } from "@/lib/admin/menu-board";
import { addLevel, archiveLevel, deleteLevel, restoreLevel, updateLevel, type LevelState } from "@/lib/admin/levels";
import { ConfirmDialog } from "../../ConfirmDialog";
import { Panel } from "../../kit/Panel";

/*
 * The calorie levels' own actions on the Programs page (docs/plans/calorie-levels.md, slice 1): change a level's
 * calories and meals, archive, delete one nothing refers to, add one, and the program's archive with Restore. Each is
 * its own small action (lib/admin/levels.ts), never part of the program's Save.
 *
 * They sit inside the program's <form> on the owner's page, so nothing here is a form or a named field: the fields post
 * nothing with the program, buttons are type="button", Enter in a field runs this block's own action (not the program's
 * Save), and their typing does not count as a change of the program form.
 */

/** A level as these actions need it. `usage` is null when it could not be read (then Archive and Delete wait). */
export type LevelView = {
  id: string;
  kcal: number;
  meals: number;
  archivedAt?: string | null;
  usage: { live: number; orders: number; costDays: number } | null;
  /**
   * On the site (the level's "active"). The manager's page only uses it to hold Edit, Archive and Delete (the database
   * refuses a manager those on a level on the site: level_on_site); it is never shown as a control there.
   */
  onSite?: boolean;
};

const whole = (text: string) => (/^\s*\d+\s*$/.test(text) ? Number(text) : Number.NaN);

/** Keeps this block's typing out of the program form: no "changed" mark, and Enter runs `onEnter`. */
function Isolated({ onEnter, className, children }: { onEnter?: () => void; className?: string; children: ReactNode }) {
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      onEnter?.();
    }
  };
  return (
    <div className={className} onChange={(event) => event.stopPropagation()} onKeyDown={keyDown}>
      {children}
    </div>
  );
}

/**
 * What the last action said: saved in green, refused in red, in words with an icon. The program shows the answer of an
 * Archive, Restore or Delete once under its levels (`onResult`), since the level's own row moves or goes.
 */
export function Said({ state }: { state: LevelState }) {
  if (state.error) {
    return (
      <p role="alert" className="inline-flex items-start gap-1.5 text-[16px] font-medium text-adm-negative">
        <TriangleAlert aria-hidden="true" className="mt-1 size-3.5 shrink-0" />
        {state.error}
      </p>
    );
  }
  if (state.ok) {
    return (
      <p role="status" className="inline-flex items-start gap-1.5 text-[16px] font-medium text-adm-positive">
        <CircleCheck aria-hidden="true" className="mt-1 size-3.5 shrink-0" />
        {state.ok}
      </p>
    );
  }
  return null;
}

/** Calories and meals, the two fields of Add and Edit. */
function LevelFields({
  kcal,
  meals,
  onKcal,
  onMeals,
  locked,
  locale,
  idPrefix,
}: {
  kcal: string;
  meals: string;
  onKcal: (value: string) => void;
  onMeals: (value: string) => void;
  /** A level with live orders: neither changes (update_program_level refuses). */
  locked?: boolean;
  locale: Locale;
  idPrefix: string;
}) {
  const l = getAdminDictionary(locale).levels;
  return (
    <>
      <label className="adm-label w-36" htmlFor={`${idPrefix}-kcal`}>
        <span className="adm-caption font-medium">{l.kcal}</span>
        <input
          id={`${idPrefix}-kcal`}
          type="number"
          inputMode="numeric"
          step="10"
          value={kcal}
          disabled={locked}
          onChange={(event) => onKcal(event.target.value)}
          className="adm-input tabular-nums"
        />
      </label>
      <label className="adm-label w-28" htmlFor={`${idPrefix}-meals`}>
        <span className="adm-caption font-medium">{l.meals}</span>
        <input
          id={`${idPrefix}-meals`}
          type="number"
          inputMode="numeric"
          value={meals}
          disabled={locked}
          onChange={(event) => onMeals(event.target.value)}
          className="adm-input tabular-nums"
        />
      </label>
    </>
  );
}

function Busy({ pending, label, busyLabel, icon }: { pending: boolean; label: string; busyLabel: string; icon: ReactNode }) {
  return (
    <>
      {pending ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : icon}
      {pending ? busyLabel : label}
    </>
  );
}

/**
 * Under a level's price: Edit, Archive and (when nothing refers to it) Delete. Edit opens the calories and meals in
 * place. Archive waits, with its reason in words, while the level has a live order.
 */
export function LevelActions({
  programName,
  level,
  locale,
  onResult,
  heldReason,
}: {
  programName: string;
  level: LevelView;
  locale: Locale;
  onResult: (state: LevelState) => void;
  /** Edit, Archive and Delete are held, and this says why (a manager on a level on the site). */
  heldReason?: string;
}) {
  const t = getAdminDictionary(locale);
  const l = t.levels;
  const idPrefix = useId();
  const held = heldReason !== undefined;
  const [editing, setEditing] = useState(false);
  const [kcal, setKcal] = useState(String(level.kcal));
  const [meals, setMeals] = useState(String(level.meals));
  const [state, setState] = useState<LevelState>({});
  const [pending, start] = useTransition();
  const [archiving, startArchive] = useTransition();
  const [deleting, startDelete] = useTransition();
  const name = `${programName} ${level.kcal} ${t.common.kcal}`;
  const live = level.usage?.live ?? 0;
  const unused = level.usage !== null && level.usage.orders === 0 && level.usage.costDays === 0;
  const busy = pending || archiving || deleting;

  /** Archive and Delete: a refusal stays here, beside the buttons; a success goes to the program (the row moves). */
  function report(result: LevelState) {
    setState(result.error ? result : {});
    onResult(result.error ? {} : result);
  }

  function open() {
    onResult({});
    setKcal(String(level.kcal));
    setMeals(String(level.meals));
    setState({});
    setEditing(true);
  }

  function save() {
    if (busy) return;
    const k = whole(kcal);
    const m = whole(meals);
    if (!(k >= 500 && k <= 6000) || !(m >= 3 && m <= 5)) {
      setState({ error: l.invalid(500, 6000, 3, 5) });
      return;
    }
    start(async () => {
      const result = await updateLevel({ id: level.id, kcal: k, meals: m });
      setState(result);
      if (!result.error) setEditing(false);
    });
  }

  return (
    <Isolated onEnter={editing && live === 0 ? save : undefined} className="mt-3 grid justify-items-start gap-2">
      {editing ? (
        <div role="group" aria-label={l.editAria(level.kcal)} className="grid gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <LevelFields
              kcal={kcal} meals={meals} onKcal={setKcal} onMeals={setMeals} locked={live > 0} locale={locale} idPrefix={idPrefix}
            />
          </div>
          <p className="adm-caption max-w-md">{live > 0 ? l.kcalLocked(live) : l.editHint}</p>
          <div className="flex flex-wrap gap-2">
            {live === 0 && (
              <button type="button" onClick={save} disabled={busy} aria-busy={pending || undefined} className="adm-btn adm-btn-primary adm-btn-sm">
                <Busy pending={pending} label={t.common.save} busyLabel={t.common.saving} icon={null} />
              </button>
            )}
            <button type="button" onClick={() => setEditing(false)} disabled={pending} className="adm-btn adm-btn-ghost adm-btn-sm">
              {t.common.cancel}
            </button>
          </div>
        </div>
      ) : (
        <div className="-ml-3 flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={open}
            disabled={busy || held}
            aria-label={l.editAria(level.kcal)}
            title={heldReason}
            className="adm-btn adm-btn-ghost adm-btn-sm"
          >
            <Pencil aria-hidden="true" />
            {l.edit}
          </button>
          <ConfirmDialog
            trigger={
              <>
                <Archive aria-hidden="true" />
                {l.archive}
              </>
            }
            triggerClassName="adm-btn adm-btn-ghost adm-btn-sm"
            disabled={busy || held || level.usage === null || live > 0}
            title={l.archiveTitle(name)}
            description={l.archiveText}
            confirmLabel={l.archive}
            pendingLabel={l.archiving}
            cancelLabel={t.common.cancel}
            pending={archiving}
            onConfirm={() => startArchive(async () => report(await archiveLevel(level.id)))}
          />
          {unused && (
            <ConfirmDialog
              trigger={
                <>
                  <Trash2 aria-hidden="true" />
                  {l.delete}
                </>
              }
              triggerClassName="adm-btn adm-btn-ghost adm-btn-danger adm-btn-sm"
              disabled={busy || held}
              title={l.deleteTitle(name)}
              description={l.deleteText}
              confirmLabel={l.delete}
              pendingLabel={l.deleting}
              cancelLabel={t.common.cancel}
              destructive
              pending={deleting}
              onConfirm={() => startDelete(async () => report(await deleteLevel(level.id)))}
            />
          )}
        </div>
      )}
      {!editing && held && <p className="adm-caption max-w-md">{heldReason}</p>}
      {!editing && !held && live > 0 && <p className="adm-caption max-w-md">{l.archiveBlocked(live)}</p>}
      {!busy && <Said state={state} />}
    </Isolated>
  );
}

/**
 * "Add calorie level" at the foot of a program's levels: calories, meals and, for the owner, the price per day. Says
 * that the level starts hidden and which level its 30 days are filled from.
 */
export function AddLevel({
  programId,
  programName,
  levels,
  withPrice,
  locale,
}: {
  programId: string;
  programName: string;
  /** The program's levels that are not archived: the nearest one fills the new level's menu. */
  levels: { id: string; kcal: number }[];
  withPrice: boolean;
  locale: Locale;
}) {
  const t = getAdminDictionary(locale);
  const l = t.levels;
  const idPrefix = useId();
  const [opened, setOpened] = useState(false);
  const [kcal, setKcal] = useState("");
  const [meals, setMeals] = useState("5");
  const [price, setPrice] = useState("");
  const [state, setState] = useState<LevelState>({});
  const [pending, start] = useTransition();
  const k = whole(kcal);
  const source = Number.isFinite(k) ? nearestLevel(levels, k) : null;

  function submit() {
    if (pending) return;
    const m = whole(meals);
    if (!(k >= 500 && k <= 6000) || !(m >= 3 && m <= 5)) {
      setState({ error: l.invalid(500, 6000, 3, 5) });
      return;
    }
    const p = price.trim() === "" ? null : whole(price);
    if (p !== null && !(p >= 0)) {
      setState({ error: l.priceInvalid });
      return;
    }
    start(async () => {
      const result = await addLevel({ programId, kcal: k, meals: m, price: withPrice ? p : null });
      setState(result);
      if (result.id) {
        setKcal("");
        setPrice("");
        setOpened(false);
      }
    });
  }

  return (
    <Isolated onEnter={opened ? submit : undefined} className="adm-row grid gap-3 px-4 py-4 sm:px-5">
      {opened ? (
        <div role="group" aria-label={l.addAria(programName)} className="grid gap-3">
          <p className="text-sm font-semibold text-adm-text">{l.addTitle}</p>
          <div className="flex flex-wrap items-end gap-3">
            <LevelFields kcal={kcal} meals={meals} onKcal={setKcal} onMeals={setMeals} locale={locale} idPrefix={idPrefix} />
            {withPrice && (
              <label className="adm-label w-40" htmlFor={`${idPrefix}-price`}>
                <span className="adm-caption font-medium">{l.price}</span>
                <input
                  id={`${idPrefix}-price`}
                  type="number"
                  inputMode="numeric"
                  step="1000"
                  value={price}
                  onChange={(event) => setPrice(event.target.value)}
                  className="adm-input tabular-nums"
                />
              </label>
            )}
          </div>
          <p className="adm-caption max-w-xl">
            {source
              ? (withPrice ? l.addHint : l.addHintManager)(`${programName} ${source.kcal}`)
              : levels.length > 0
                ? l.addHintPending
                : l.addHintEmpty}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={submit} disabled={pending} aria-busy={pending || undefined} className="adm-btn adm-btn-primary adm-btn-sm">
              <Busy pending={pending} label={l.addButton} busyLabel={l.adding} icon={<Plus aria-hidden="true" />} />
            </button>
            <button
              type="button"
              onClick={() => {
                setOpened(false);
                setState({});
              }}
              disabled={pending}
              className="adm-btn adm-btn-ghost adm-btn-sm"
            >
              {t.common.cancel}
            </button>
          </div>
        </div>
      ) : (
        <div>
          <button
            type="button"
            onClick={() => {
              setOpened(true);
              setState({});
            }}
            aria-label={l.addAria(programName)}
            className="adm-btn adm-btn-outline adm-btn-sm"
          >
            <Plus aria-hidden="true" />
            {l.add}
          </button>
        </div>
      )}
      {!pending && <Said state={state} />}
    </Isolated>
  );
}

/** One archived level: its calories, since when, Restore and (when nothing refers to it) Delete. */
function ArchivedLevel({
  programName,
  level,
  locale,
  onResult,
}: {
  programName: string;
  level: LevelView;
  locale: Locale;
  onResult: (state: LevelState) => void;
}) {
  const t = getAdminDictionary(locale);
  const l = t.levels;
  const [state, setState] = useState<LevelState>({});
  const [restoring, startRestore] = useTransition();
  const [deleting, startDelete] = useTransition();
  const name = `${programName} ${level.kcal} ${t.common.kcal}`;
  const unused = level.usage !== null && level.usage.orders === 0 && level.usage.costDays === 0;
  const busy = restoring || deleting;

  function report(result: LevelState) {
    setState(result.error ? result : {});
    onResult(result.error ? {} : result);
  }

  return (
    <li className="adm-row flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold tabular-nums text-adm-text">
          {level.kcal} {t.common.kcal}
        </p>
        <p className="adm-caption tabular-nums">
          {l.mealsCount(level.meals)}
          {level.archivedAt && ` · ${l.archivedOn(formatDate(level.archivedAt))}`}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => startRestore(async () => report(await restoreLevel(level.id)))}
          disabled={busy}
          aria-busy={restoring || undefined}
          aria-label={l.restoreAria(level.kcal)}
          className="adm-btn adm-btn-outline adm-btn-sm"
        >
          <Busy pending={restoring} label={l.restore} busyLabel={l.restoring} icon={<RotateCcw aria-hidden="true" />} />
        </button>
        {unused && (
          <ConfirmDialog
            trigger={
              <>
                <Trash2 aria-hidden="true" />
                {l.delete}
              </>
            }
            triggerClassName="adm-btn adm-btn-ghost adm-btn-danger adm-btn-sm"
            disabled={busy}
            title={l.deleteTitle(name)}
            description={l.deleteText}
            confirmLabel={l.delete}
            pendingLabel={l.deleting}
            cancelLabel={t.common.cancel}
            destructive
            pending={deleting}
            onConfirm={() => startDelete(async () => report(await deleteLevel(level.id)))}
          />
        )}
      </div>
      {!busy && (state.error || state.ok) && (
        <div className="basis-full">
          <Said state={state} />
        </div>
      )}
    </li>
  );
}

/** "Archive (n)" under a program's levels, closed until opened. Nothing when the program has no archived level. */
export function ArchivedLevels({
  programName,
  levels,
  locale,
  onResult,
}: {
  programName: string;
  levels: LevelView[];
  locale: Locale;
  onResult: (state: LevelState) => void;
}) {
  const l = getAdminDictionary(locale).levels;
  if (levels.length === 0) return null;
  return (
    <details className="group border-t border-adm-border">
      <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium text-adm-accent-ink sm:px-5">
        {l.archiveList(levels.length)}
      </summary>
      <p className="adm-caption px-4 pb-2 sm:px-5">{l.archiveListHint}</p>
      <ul>
        {levels.map((level) => (
          <ArchivedLevel key={level.id} programName={programName} level={level} locale={locale} onResult={onResult} />
        ))}
      </ul>
    </details>
  );
}

/**
 * A program's calorie levels for a manager (slice 2): the program's name and its 30-day menu, then each level with its
 * meals and actions, Add (no price) and the archive. Nothing about prices, costs, "On the site" or the program's texts.
 * Each level is a group named by its calories, as on the owner's page.
 */
export function ProgramLevels({
  program,
  locale,
}: {
  program: { id: string; slug: string; name: string; color: string; levels: LevelView[] };
  locale: Locale;
}) {
  const t = getAdminDictionary(locale);
  const [note, setNote] = useState<LevelState>({});
  const levels = program.levels.filter((level) => !level.archivedAt);
  return (
    <Panel
      flush
      title={
        <span className="flex min-w-0 items-center gap-3">
          {/* The program's own tag colour, from the database. */}
          <span aria-hidden="true" className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: program.color }} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{program.name}</span>
        </span>
      }
      actions={
        <Link href={cycleHref(program)} aria-label={t.programs.menuAria(program.name)} className="adm-btn adm-btn-outline adm-btn-sm">
          <CalendarRange aria-hidden="true" />
          {t.programs.menu}
        </Link>
      }
    >
      <h3 className="adm-table-head px-4 py-2.5 sm:px-5">{t.programs.variantsTitle}</h3>
      <div>
        {levels.map((level) => (
          <LevelRow key={level.id} level={level} locale={locale}>
            <LevelActions
              programName={program.name}
              level={level}
              locale={locale}
              onResult={setNote}
              heldReason={level.onSite ? t.levels.onSite : undefined}
            />
          </LevelRow>
        ))}
        <AddLevel
          programId={program.id}
          programName={program.name}
          levels={levels.map((level) => ({ id: level.id, kcal: level.kcal }))}
          withPrice={false}
          locale={locale}
        />
      </div>
      <ArchivedLevels
        programName={program.name}
        levels={program.levels.filter((level) => level.archivedAt)}
        locale={locale}
        onResult={setNote}
      />
      {(note.ok || note.error) && (
        <div className="border-t border-adm-border px-4 py-3 sm:px-5">
          <Said state={note} />
        </div>
      )}
    </Panel>
  );
}

/** One level's row on the manager's page: its calories and meals on the left, its actions beside them. */
function LevelRow({ level, locale, children }: { level: LevelView; locale: Locale; children: ReactNode }) {
  const t = getAdminDictionary(locale);
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId} className="adm-row flex flex-wrap items-start gap-x-6 gap-y-1 px-4 py-4 sm:px-5">
      <div className="min-w-0 basis-full sm:basis-48 sm:shrink-0 sm:pt-2.5">
        <p id={labelId} className="text-sm font-semibold tabular-nums text-adm-text">
          {level.kcal} {t.common.kcal}
        </p>
        <p className="adm-caption mt-0.5 tabular-nums">{t.levels.mealsCount(level.meals)}</p>
      </div>
      {/* LevelActions starts with its own top margin (it sits under the price on the owner's page). */}
      <div className="min-w-0 flex-1 basis-full sm:basis-0 [&>*:first-child]:mt-0 sm:[&>*:first-child]:mt-1">{children}</div>
    </div>
  );
}
