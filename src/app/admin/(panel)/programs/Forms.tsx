"use client";

import { CalendarRange, CircleCheck, Plus, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { RollingNumber } from "@/components/motion/RollingNumber";
import { useActionState, useId, useRef, useState, type ReactNode } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { saveDurations, saveProgram, type FormState } from "@/lib/admin/actions";
import { cycleHref } from "@/lib/admin/menu-board";
import type { LevelState } from "@/lib/admin/levels";
import type { AdminProgram } from "@/lib/admin/queries";
import { LENGTH_RANGES_MAX, checkLengthRanges, rangeText, type LengthRangeText } from "@/lib/data/length-ranges";
import { lengthRangeMessage } from "@/lib/admin/length-range-words";
import type { Duration } from "@/lib/data/types";
import { Panel } from "../../kit/Panel";
import { PhotoField } from "../../kit/PhotoField";
import { SaveButton } from "../../kit/SaveButton";
import { SwitchRow } from "../../kit/SwitchRow";
import { useDirtyForm } from "../../kit/useDirtyForm";
import { EnglishField } from "../EnglishField";
import { pct, resultClass, signed } from "../finance/figures";
import { AutoTextarea } from "@/app/admin/kit/AutoTextarea";
import { AddLevel, ArchivedLevels, LevelCard, Said, type LevelView } from "./Levels";
import { MoneyInput } from "@/app/admin/kit/MoneyInput";

/**
 * One settings row: the label (and a hint) on the left, the control on the right. On phones the control drops
 * under its label at full width. `htmlFor` ties the label to a single control; without it the row is a group named
 * by its label (several fields, each with its own short label).
 */
function Row({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
}) {
  const labelId = useId();
  const group = htmlFor ? {} : { role: "group", "aria-labelledby": labelId };
  return (
    <div {...group} className="adm-row flex flex-wrap items-start gap-x-6 gap-y-3 px-4 py-4 sm:px-5">
      <div className="min-w-0 basis-full sm:basis-48 sm:shrink-0 sm:pt-2.5">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-sm font-semibold text-adm-text">
            {label}
          </label>
        ) : (
          <p id={labelId} className="text-sm font-semibold text-adm-text">
            {label}
          </p>
        )}
        {hint && <p className="adm-caption mt-0.5">{hint}</p>}
      </div>
      <div className="min-w-0 flex-1 basis-full sm:basis-0">{children}</div>
    </div>
  );
}

/**
 * The foot of a panel: what the last save did (saved / failed, in words with an icon) and the panel's Save, which
 * shows the busy state while the write runs. "Saved" goes away as soon as a field changes again. Save is off while
 * nothing differs from what is saved (`dirty`, kit/useDirtyForm.ts) and while `blocked`: something the form needs is
 * not ready yet (a photo still uploading).
 */
function SaveFoot({
  state,
  pending,
  changed,
  dirty,
  blocked = false,
  label,
  savingLabel,
}: {
  state: FormState;
  pending: boolean;
  changed: boolean;
  dirty: boolean;
  blocked?: boolean;
  label: string;
  savingLabel: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 border-t border-adm-border bg-adm-page px-4 py-3 sm:px-5">
      {!pending && state.error && (
        <span role="alert" className="mr-auto inline-flex items-center gap-1.5 text-[16px] font-medium text-adm-negative">
          <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
          {state.error}
        </span>
      )}
      {!pending && state.ok && !changed && (
        <span role="status" className="mr-auto inline-flex items-center gap-1.5 text-[16px] font-medium text-adm-positive">
          <CircleCheck aria-hidden="true" className="size-3.5 shrink-0" />
          {state.ok}
        </span>
      )}
      <SaveButton dirty={dirty} pending={pending} blocked={blocked} label={label} pendingLabel={savingLabel} />
    </div>
  );
}

/**
 * Whether the form changed after the last save started, so "Saved" never shows for a form that has moved on
 * (an edit while the save was running, or after it). Typing, "Fill from Latin" and a photo uploaded or removed
 * all count.
 */
function useChangedSinceSubmit() {
  const [edits, setEdits] = useState(0);
  const [editsAtSubmit, setEditsAtSubmit] = useState(0);
  return {
    changed: edits !== editsAtSubmit,
    markEdited: () => setEdits((n) => n + 1),
    markSubmitted: () => setEditsAtSubmit(edits),
  };
}

/** A calorie level's real cost of one day against its saved price (lib/admin/tech-cards.ts RationLevel, the part shown here). */
export type LevelCost = {
  /** Null when no day of the menu could be costed. */
  avgCost: number | null;
  avgMargin: number | null;
  avgMarginPct: number | null;
  daysComplete: number;
  daysNotFull: number;
  daysNoCost: number;
  /** The days of the menu cycle the average is taken over (settings.cycle_days). */
  cycleDays: number;
};

/**
 * Under a level's price: what a day really costs in food and what is left of the price. Unknown stays unknown: a
 * level whose menu or tech cards are not complete says why instead of showing a partial figure. Both sums roll into
 * place (components/motion/RollingNumber.tsx; docs/plans/warm-wide-motion.md, slice 9), the currency standing beside
 * them in the same type; their text is still "96 400 сум", once.
 */
function LevelCostLine({ cost, locale }: { cost: LevelCost | undefined; locale: Locale }) {
  const t = getAdminDictionary(locale);
  const c = t.programs.cost;
  const gaps = cost && (cost.daysNotFull > 0 || cost.daysNoCost > 0) ? t.rationCost.notCounted(cost.daysNotFull, cost.daysNoCost) : "";
  if (!cost || cost.avgCost === null) {
    return (
      <p className="adm-caption mt-3" data-testid="level-cost">
        {c.title}: {c.unknown}
        {gaps && ` (${gaps})`}
      </p>
    );
  }
  return (
    <dl className="mt-3 flex flex-wrap items-baseline gap-x-8 gap-y-2 text-[16px]" data-testid="level-cost">
      <div className="flex items-baseline gap-2">
        <dt className="text-adm-muted">{c.title}</dt>
        <dd className="font-semibold tabular-nums text-adm-text">
          <RollingNumber value={cost.avgCost} format={signed} unit={t.common.currency} unitClassName="ml-[0.3em]" />
        </dd>
      </div>
      <div className="flex items-baseline gap-2">
        <dt className="text-adm-muted">{c.margin}</dt>
        <dd className={`font-semibold tabular-nums ${resultClass(cost.avgMargin) || "text-adm-text"}`}>
          {cost.avgMargin === null ? "—" : (
            <RollingNumber value={cost.avgMargin} format={signed} unit={t.common.currency} unitClassName="ml-[0.3em]" />
          )}
          {cost.avgMarginPct !== null && <span className="ml-1.5 font-normal">({pct(cost.avgMarginPct, locale)})</span>}
        </dd>
      </div>
      <div className="adm-caption">
        {c.days(cost.daysComplete, cost.cycleDays)}
        {gaps && `; ${gaps}`}
      </div>
    </dl>
  );
}

/** What refers to a level (public.program_level_usage, migration 0046): live orders, all orders, cost history days. */
export type LevelUsage = { live: number; orders: number; costDays: number };

export function ProgramForm({
  program,
  costs,
  usage,
  locale,
}: {
  /** With its archived levels (archived_at set): they are listed under "Archive", not edited here. */
  program: AdminProgram;
  /** By variant id; null when the costs could not be read (the page says so once). */
  costs: Record<string, LevelCost> | null;
  /** By variant id; null when it could not be read (then Archive and Delete wait, and the page says so). */
  usage: Record<string, LevelUsage> | null;
  locale: Locale;
}) {
  // The photo as this form last loaded or saved it (photo_url_prev): saveProgram replaces the photo only while the
  // row still holds this one. Not taken from later server renders, which would move it forward under an open form
  // and let a stale photo replace a colleague's; a successful save moves it to the photo this form sent, which the
  // row then holds (the form stays mounted after a save).
  const [loadedPhoto, setLoadedPhoto] = useState(program.photo_url ?? "");
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, form) => {
    const result = await saveProgram(prev, form);
    if (result.ok) setLoadedPhoto(String(form.get("photo_url") ?? "").trim());
    return result;
  }, {});
  const { changed, markEdited, markSubmitted } = useChangedSinceSubmit();
  const [uploading, setUploading] = useState(false);
  const levels = program.variants.filter((variant) => !variant.archived_at);
  // Save only with something to save. The form stays after a save, so it is read again then; a level added, archived
  // or restored (its own action) adds or takes away its price fields, which are no edit of the program.
  const formRef = useRef<HTMLFormElement>(null);
  const { dirty } = useDirtyForm(formRef, {
    saved: state.ok ? state : null,
    rebase: levels.map((variant) => variant.id).join(","),
  });
  const t = getAdminDictionary(locale);
  const p = t.programs;
  const lang = t.common.fieldLang;
  const id = program.id;
  // The answer of the last Archive, Restore or Delete of a level: its row moves or goes, so the program shows it.
  const [levelNote, setLevelNote] = useState<LevelState>({});
  const view = (variant: AdminProgram["variants"][number]): LevelView => ({
    id: variant.id,
    kcal: variant.kcal,
    meals: variant.meals_per_day,
    archivedAt: variant.archived_at ?? null,
    usage: usage ? (usage[variant.id] ?? { live: 0, orders: 0, costDays: 0 }) : null,
  });

  return (
    <Panel
      flush
      title={
        <span className="flex min-w-0 items-center gap-3">
          {/* The program's own tag colour, from the database. */}
          <span aria-hidden="true" className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: program.tag_color }} />
          <span className="min-w-0 [overflow-wrap:anywhere]">{program.name}</span>
        </span>
      }
      actions={
        // The program's 30-day menu (/menu/cycle; docs/plans/menu-day-board.md, slice 3).
        <Link href={cycleHref(program)} aria-label={p.menuAria(program.name)} className="adm-btn adm-btn-outline adm-btn-sm">
          <CalendarRange aria-hidden="true" />
          {p.menu}
        </Link>
      }
    >
      <form ref={formRef} action={action} onChange={markEdited} onSubmit={markSubmitted}>
        <input type="hidden" name="id" value={program.id} />
        <div>
          {/* A row like the others, but all of it is the switch's label: on phones the switch sits at the end of the
              row, from sm up where the other rows' fields start. */}
          <SwitchRow
            label={p.showOnSite}
            hint={p.showOnSiteHint}
            name="active"
            defaultChecked={program.active}
            className="adm-row px-4 py-4 font-semibold sm:justify-start sm:gap-x-6 sm:px-5"
            textClassName="sm:w-48 sm:shrink-0"
          />

          <Row label={p.photo} htmlFor={`program-photo-${id}`}>
            {/* What this form was loaded with: saveProgram refuses to replace a photo that changed elsewhere. */}
            <input type="hidden" name="photo_url_prev" value={loadedPhoto} />
            <PhotoField
              bucket="program-photos"
              name="photo_url"
              inputId={`program-photo-${id}`}
              defaultUrl={program.photo_url}
              aspect="3 / 2"
              labels={{
                hint: p.photoHint,
                noPhoto: p.noPhoto,
                choose: p.choosePhoto,
                replace: p.replacePhoto,
                uploading: p.uploading,
                remove: p.removePhoto,
                uploadFailed: p.uploadFailed,
              }}
              onUploadingChange={setUploading}
              onChange={markEdited}
            />
          </Row>

          {/* One language per line, each field as wide as the column: the three texts line up under each other and
              a description shows whole (it grows with its text). */}
          <Row label={p.tagline}>
            <div className="grid max-w-2xl gap-4">
              <label className="adm-label">
                {lang.ru}
                <input name="tagline_ru" defaultValue={program.tagline_ru} className="adm-input" autoCorrect="off" autoCapitalize="off" spellCheck={false} />
              </label>
              <label className="adm-label">
                {lang.uz}
                <input name="tagline_uz" defaultValue={program.tagline_uz} className="adm-input" autoCorrect="off" autoCapitalize="off" spellCheck={false} />
              </label>
              <EnglishField name="tagline_en" label={lang.en} defaultValue={program.tagline_en ?? ""} t={t.englishField} />
            </div>
          </Row>

          <Row label={p.description}>
            <div className="grid max-w-2xl gap-4">
              <label className="adm-label">
                {lang.ru}
                <AutoTextarea name="description_ru" rows={2} defaultValue={program.description_ru} className="adm-input" />
              </label>
              <label className="adm-label">
                {lang.uz}
                <AutoTextarea name="description_uz" rows={2} defaultValue={program.description_uz} className="adm-input" />
              </label>
              <EnglishField
                name="description_en" label={lang.en} rows={2} defaultValue={program.description_en ?? ""} t={t.englishField}
              />
            </div>
          </Row>
        </div>

        {/* Calorie levels: one card each (Levels.tsx LevelCard: a tap opens its calories and meals in a dialog, the × in
            its corner archives or deletes it), with its price per day, whether the site shows it and its cost; then Add
            and the archive. */}
        <h3 className="adm-table-head border-t border-adm-border px-4 py-2.5 sm:px-5">{p.variantsTitle}</h3>
        <div>
          {levels.map((variant) => (
            <LevelCard key={variant.id} programName={program.name} level={view(variant)} locale={locale} onResult={setLevelNote}>
              <input type="hidden" name="variant_id" value={variant.id} />
              <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
                <label className="adm-label w-40">
                  <span className="adm-caption font-medium">{p.pricePerDay}</span>
                  <MoneyInput
                    aria-label={p.priceAria(variant.kcal)}
                    name={`price_${variant.id}`} required
                    defaultValue={String(variant.price_per_day)}
                  />
                </label>
                <SwitchRow
                  label={p.onSite}
                  aria-label={p.showAria(variant.kcal)}
                  name={`active_${variant.id}`}
                  defaultChecked={variant.active}
                  className="basis-full sm:basis-auto sm:gap-3"
                />
              </div>
              {!variant.active && variant.price_per_day <= 0 && <p className="adm-caption mt-2">{t.levels.needsPrice}</p>}
              {costs && <LevelCostLine cost={costs[variant.id]} locale={locale} />}
            </LevelCard>
          ))}
          <AddLevel
            programId={program.id}
            programName={program.name}
            levels={levels.map((variant) => ({ id: variant.id, kcal: variant.kcal }))}
            withPrice
            locale={locale}
          />
        </div>
        <ArchivedLevels
          programName={program.name}
          levels={program.variants.filter((variant) => variant.archived_at).map(view)}
          locale={locale}
          onResult={setLevelNote}
        />
        {(levelNote.ok || levelNote.error) && (
          <div className="border-t border-adm-border px-4 py-3 sm:px-5">
            <Said state={levelNote} />
          </div>
        )}

        <SaveFoot
          state={state} pending={pending} changed={changed} dirty={dirty} blocked={uploading}
          label={p.saveProgram} savingLabel={t.common.saving}
        />
      </form>
    </Panel>
  );
}

/** One range of the card as typed, with a key that stays with it while rows are added and removed. */
type RangeRow = LengthRangeText & { id: number };

/**
 * Length discounts (docs/plans/any-length-orders.md, slice 3): a list of ranges of order lengths, each "from day",
 * "to day" (empty: no end) and its discount off the price per day (0–90 %, stored as a negative
 * durations.markup_pct). Rows are added and removed here and the whole list is saved at once
 * (public.save_length_discounts, migration 0054). The list is checked before it is sent, as the server and the
 * database check it (lib/data/length-ranges.ts): whole days 1..60, from ≤ to, no two ranges over one day, at most
 * twelve rows, at least one. The trial's range keeps its "(trial)" mark; it can be deleted. Owners (on the Promotions
 * tab) and managers (on their Programs page) see it.
 */
export function DurationsForm({ durations, locale }: { durations: Duration[]; locale: Locale }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveDurations, {});
  const { changed, markEdited, markSubmitted } = useChangedSinceSubmit();
  const formRef = useRef<HTMLFormElement>(null);
  const { dirty } = useDirtyForm(formRef, { saved: state.ok ? state : null });
  const t = getAdminDictionary(locale);
  const p = t.programs;

  const [rows, setRows] = useState<RangeRow[]>(() =>
    [...durations].sort((a, b) => a.days - b.days).map((d, id) => ({ ...rangeText(d), id })),
  );
  const [nextId, setNextId] = useState(durations.length);
  // The list's problem shows once a save was tried with it, and follows the edits from then on.
  const [tried, setTried] = useState(false);
  const checked = checkLengthRanges(rows);
  const problem = tried && !checked.ok ? checked.problem : null;
  const badRows = new Set(
    problem === null
      ? []
      : problem.kind === "overlap"
        ? [problem.row, problem.other]
        : "row" in problem
          ? [problem.row]
          : [],
  );

  const edit = (update: (list: RangeRow[]) => RangeRow[]) => {
    setRows(update);
    markEdited();
  };
  const setField = (id: number, field: "from" | "to" | "discount", value: string) =>
    edit((list) => list.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
  const digits = (value: string) => value.replace(/\D/g, "").slice(0, 2);
  /** "7–13 дней (пробные)" once its days are right, else "Строка 2". */
  const rowName = (row: RangeRow, index: number) => {
    const from = /^\d+$/.test(row.from) ? Number(row.from) : null;
    const to = row.to === "" ? null : /^\d+$/.test(row.to) ? Number(row.to) : NaN;
    if (from === null || from < 1 || from > 60 || Number.isNaN(to) || (to !== null && (to < from || to > 60))) {
      return p.rowN(index + 1);
    }
    return `${p.range(from, to)}${row.trial ? p.trial : ""}`;
  };

  return (
    <Panel flush title={p.durations} description={p.durationsHint}>
      <form
        ref={formRef}
        action={action}
        onChange={markEdited}
        onSubmit={(event) => {
          if (!checked.ok) {
            event.preventDefault();
            setTried(true);
            return;
          }
          markSubmitted();
        }}
        noValidate
        data-length-discounts
      >
        <ol className="m-0 list-none p-0">
          {rows.map((row, index) => {
            const name = rowName(row, index);
            const position = p.rowN(index + 1);
            const bad = badRows.has(index) || undefined;
            return (
              <li key={row.id} data-length-range>
                <Row label={name}>
                  <input type="hidden" name="trial" value={row.trial ? "1" : "0"} />
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="adm-label w-28 text-[16px] font-medium">
                      {p.rangeFrom}
                      <input
                        name="from" type="text" inputMode="numeric" autoComplete="off" maxLength={2}
                        value={row.from}
                        onChange={(event) => setField(row.id, "from", digits(event.currentTarget.value))}
                        aria-label={p.rangeFromAria(position)} aria-invalid={bad}
                        className="adm-input tabular-nums"
                      />
                    </label>
                    <label className="adm-label w-40 text-[16px] font-medium">
                      {p.rangeTo}
                      <input
                        name="to" type="text" inputMode="numeric" autoComplete="off" maxLength={2}
                        value={row.to} placeholder={p.rangeOpen}
                        onChange={(event) => setField(row.id, "to", digits(event.currentTarget.value))}
                        aria-label={p.rangeToAria(position)} aria-invalid={bad}
                        className="adm-input tabular-nums"
                      />
                    </label>
                    <label className="adm-label w-28 text-[16px] font-medium">
                      {p.discountLabel}
                      <input
                        name="discount" type="number" min={0} max={90} step="0.5"
                        value={row.discount}
                        onChange={(event) => setField(row.id, "discount", event.currentTarget.value)}
                        aria-label={p.discountAria(position)} aria-invalid={bad}
                        className="adm-input tabular-nums"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => edit((list) => list.filter((entry) => entry.id !== row.id))}
                      disabled={pending || rows.length <= 1}
                      aria-label={p.removeRange(name)}
                      title={rows.length <= 1 ? p.rangesEmpty : p.removeRange(name)}
                      className="adm-btn adm-btn-ghost adm-btn-icon adm-as-field hover:text-adm-negative"
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </div>
                </Row>
              </li>
            );
          })}
        </ol>
        <div className="border-t border-adm-border px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={() => {
              edit((list) => [...list, { id: nextId, from: "", to: "", discount: "0", trial: false }]);
              setNextId((id) => id + 1);
            }}
            disabled={pending || rows.length >= LENGTH_RANGES_MAX}
            className="adm-btn adm-btn-ghost adm-btn-sm"
          >
            <Plus aria-hidden="true" />
            {p.addRange}
          </button>
        </div>
        {problem && (
          <p role="alert" className="flex items-center gap-1.5 px-4 pb-3 text-[16px] font-medium text-adm-negative sm:px-5" data-length-problem>
            <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
            {lengthRangeMessage(problem, t)}
          </p>
        )}

        <SaveFoot state={state} pending={pending} changed={changed} dirty={dirty} label={p.saveDurations} savingLabel={t.common.saving} />
      </form>
    </Panel>
  );
}
