"use client";

import { CalendarRange, CircleCheck, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { RollingNumber } from "@/components/motion/RollingNumber";
import { useActionState, useId, useRef, useState, type ReactNode } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { saveDurations, saveProgram, type FormState } from "@/lib/admin/actions";
import { cycleHref } from "@/lib/admin/menu-board";
import type { LevelState } from "@/lib/admin/levels";
import type { AdminProgram } from "@/lib/admin/queries";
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

/**
 * Length discounts (docs/plans/any-length-orders.md): each row is a tier, "from N days", with its discount off the
 * price per day (0–90 %). Stored as a negative durations.markup_pct (−5 = 5 % off), so a markup can no longer be typed
 * here; a stored markup above 0 (none since migration 0053) shows as no discount.
 */
export function DurationsForm({ durations, locale }: { durations: Duration[]; locale: Locale }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveDurations, {});
  const { changed, markEdited, markSubmitted } = useChangedSinceSubmit();
  const formRef = useRef<HTMLFormElement>(null);
  const { dirty } = useDirtyForm(formRef, { saved: state.ok ? state : null });
  const t = getAdminDictionary(locale);
  const p = t.programs;

  return (
    <Panel flush title={p.durations} description={p.durationsHint}>

      <form ref={formRef} action={action} onChange={markEdited} onSubmit={markSubmitted}>
        <div>
          {durations.map((d) => {
            const period = `${p.fromDays(d.days)}${d.is_trial ? p.trial : ""}`;
            const discount = Number(d.markup_pct) < 0 ? -Number(d.markup_pct) : 0;
            return (
              <Row key={d.days} label={period} htmlFor={`discount-${d.days}`}>
                <input type="hidden" name="days" value={d.days} />
                <span className="flex items-center gap-2 text-sm text-adm-muted">
                  <span aria-hidden>{p.discountLabel}</span>
                  <input
                    id={`discount-${d.days}`}
                    aria-label={p.discountAria(period)}
                    name={`discount_${d.days}`} type="number" min={0} max={90} step="0.5" required
                    defaultValue={discount} className="adm-input w-24 tabular-nums"
                  />
                </span>
              </Row>
            );
          })}
        </div>

        <SaveFoot state={state} pending={pending} changed={changed} dirty={dirty} label={p.saveDurations} savingLabel={t.common.saving} />
      </form>
    </Panel>
  );
}
