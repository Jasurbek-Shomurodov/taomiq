"use client";

import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { getAdminDictionary, type AdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import {
  checkPromotion,
  hasPromotionErrors,
  type PromotionErrors,
  type PromotionField,
  type PromotionInput,
} from "@/lib/admin/promotion-rules";
import { savePromotion, type PromotionFormState } from "@/lib/admin/promotions";
import { PROMOTION_LIMITS, type Promotion } from "@/lib/data/promotions";
import { BarLabel } from "../../kit/BarLabel";
import { BeforeHydration } from "../../kit/BeforeHydration";
import { CheckRow } from "../../kit/CheckRow";
import { DateInput } from "../../kit/DateInput";
import { DialogClose, DialogFooter } from "../../kit/Dialog";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";
import { SwitchRow } from "../../kit/SwitchRow";
import { TopBarActions } from "../../shell/TopBarSlot";

const FORM_ID = "promotion-form";

/** The message for a field's problem, in the reader's language. */
function problemText(field: PromotionField, errors: PromotionErrors, t: AdminDictionary): string | null {
  const e = t.promotions.fieldErrors;
  switch (errors[field]) {
    case undefined:
      return null;
    case "required":
      return field === "startsOn" ? e.date : e.required;
    case "too_short":
      return e.tooShort(PROMOTION_LIMITS.nameMin);
    case "too_long":
      return e.tooLong(PROMOTION_LIMITS.nameMax);
    case "before_start":
      return e.beforeStart;
    case "past":
      return e.past;
    case "invalid":
      if (field === "percent") return e.percent;
      if (field === "durations") return e.durations;
      if (field === "programs") return e.programs;
      return e.date;
  }
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <span role="alert" className="text-[16px] font-medium text-adm-negative">
      {text}
    </span>
  ) : null;
}

function Field({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error: string | null; children: ReactNode }) {
  return (
    <label className="adm-label">
      {label}
      {children}
      {hint && <span className="adm-caption font-normal">{hint}</span>}
      <Problem text={error} />
    </label>
  );
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");

const same = (a: PromotionInput, b: PromotionInput) =>
  a.name.trim() === b.name.trim() &&
  a.nameRu.trim() === b.nameRu.trim() &&
  a.nameEn.trim() === b.nameEn.trim() &&
  a.percent.trim() === b.percent.trim() &&
  a.startsOn === b.startsOn &&
  a.endsOn === b.endsOn &&
  a.active === b.active &&
  sameList(a.durations, b.durations) &&
  sameList(a.programIds, b.programIds);

/**
 * The promotion editor (docs/plans/promotions.md, slice 1): the names in uz / ru / en and the percent, then the days,
 * the order lengths and programs it covers (none ticked: all) and the switch. Save in the top bar, off until something
 * changed; the fields are checked with the action's own rules (promotion-rules.ts) before sending. Saving goes back to
 * the list. In the dialog over the list (`variant="dialog"`) nothing goes to the top bar, which belongs to the list:
 * Cancel and Save sit in the dialog's footer, and the save's move to the list closes the dialog.
 */
export function PromotionForm({
  promotion,
  durations,
  programs,
  today,
  locale,
  variant = "page",
}: {
  promotion: Promotion | null;
  durations: { days: number; trial: boolean }[];
  programs: { id: string; name: string; active: boolean }[];
  /** Tashkent day the page was rendered on: a new promotion starts on it. */
  today: string;
  locale: Locale;
  /** The full page (Save in the top bar) or the dialog over the list (Cancel and Save in its footer). */
  variant?: "page" | "dialog";
}) {
  const [state, action, pending] = useActionState<PromotionFormState, FormData>(savePromotion, {});
  const t = getAdminDictionary(locale);
  const tp = t.promotions;
  const id = useId();
  const isNew = promotion === null;
  const [initial] = useState<PromotionInput>(() => ({
    name: promotion?.names.uz ?? "",
    nameRu: promotion?.names.ru ?? "",
    nameEn: promotion?.names.en ?? "",
    percent: promotion ? String(promotion.percentOff) : "",
    startsOn: promotion?.startsOn ?? today,
    endsOn: promotion?.endsOn ?? "",
    durations: (promotion?.durations ?? []).map(String),
    programIds: promotion?.programIds ?? [],
    active: promotion?.active ?? true,
  }));
  const [values, setValues] = useState<PromotionInput>(initial);
  const known = { durations: durations.map((d) => d.days), programIds: programs.map((p) => p.id) };

  // Problems show for a field once the form was sent (here or by the server), then follow the edits.
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<PromotionErrors>({});
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    setServer(state.fields ?? {});
  }
  const local = tried ? checkPromotion(values, today, known) : {};
  const errors: PromotionErrors = { ...server, ...local };
  const problem = (field: PromotionField) => problemText(field, errors, t);
  const dirty = isNew || !same(values, initial);

  const update = (patch: Partial<PromotionInput>) => {
    setValues((current) => ({ ...current, ...patch }));
    if (Object.keys(server).length) setServer({});
  };
  const toggle = (list: readonly string[], value: string, on: boolean) =>
    on ? [...list.filter((v) => v !== value), value] : list.filter((v) => v !== value);

  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.error || state.fields) noticeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [state]);

  const button = (
    <button
      type="submit"
      form={FORM_ID}
      disabled={pending || !dirty}
      aria-busy={pending || undefined}
      title={t.common.save}
      className="adm-btn adm-btn-primary"
    >
      <BarLabel label={t.common.save} pending={pending} pendingLabel={t.common.saving} />
    </button>
  );

  return (
    <>
      {variant === "page" && <TopBarActions>{button}</TopBarActions>}
      <form
        id={FORM_ID}
        action={action}
        noValidate
        onSubmit={(event) => {
          setTried(true);
          if (hasPromotionErrors(checkPromotion(values, today, known))) event.preventDefault();
        }}
        className="grid min-w-0 content-start gap-5"
        data-promotion-form
      >
        {promotion && <input type="hidden" name="id" value={promotion.id} />}
        <div ref={noticeRef} className="empty:hidden">
          {(state.error || hasPromotionErrors(errors)) && <Notice tone="negative">{state.error ?? tp.problems}</Notice>}
        </div>

        <Panel title={tp.detailsTitle} description={tp.detailsLead}>
          <div className="grid gap-4">
            <div className="grid gap-4 lg:grid-cols-3">
              <Field label={tp.nameUz} error={problem("name")}>
                <input
                  name="name"
                  maxLength={PROMOTION_LIMITS.nameMax}
                  value={values.name}
                  onChange={(event) => update({ name: event.currentTarget.value })}
                  aria-invalid={Boolean(errors.name) || undefined}
                  className="adm-input font-normal"
                />
              </Field>
              <Field label={tp.nameRu} error={problem("nameRu")}>
                <input
                  name="name_ru"
                  maxLength={PROMOTION_LIMITS.nameMax}
                  value={values.nameRu}
                  placeholder={tp.namePlaceholder}
                  onChange={(event) => update({ nameRu: event.currentTarget.value })}
                  aria-invalid={Boolean(errors.nameRu) || undefined}
                  className="adm-input font-normal"
                />
              </Field>
              <Field label={tp.nameEn} error={problem("nameEn")}>
                <input
                  name="name_en"
                  maxLength={PROMOTION_LIMITS.nameMax}
                  value={values.nameEn}
                  onChange={(event) => update({ nameEn: event.currentTarget.value })}
                  aria-invalid={Boolean(errors.nameEn) || undefined}
                  className="adm-input font-normal"
                />
              </Field>
            </div>
            <Field label={tp.percent} hint={tp.percentHint} error={problem("percent")}>
              <input
                name="percent"
                type="number"
                inputMode="numeric"
                min={PROMOTION_LIMITS.percentMin}
                max={PROMOTION_LIMITS.percentMax}
                step={1}
                autoComplete="off"
                value={values.percent}
                onChange={(event) => update({ percent: event.currentTarget.value })}
                aria-invalid={Boolean(errors.percent) || undefined}
                className="adm-input w-28 font-normal tabular-nums"
              />
            </Field>
          </div>
        </Panel>

        <Panel title={tp.termsTitle}>
          <div className="grid gap-5">
            <div className="flex flex-wrap gap-x-5 gap-y-3">
              <div className="grid content-start gap-1">
                <label htmlFor={`${id}-starts`} className="text-sm font-medium text-adm-text">
                  {tp.startsOn}
                </label>
                <DateInput
                  id={`${id}-starts`}
                  name="starts_on"
                  value={values.startsOn}
                  onValueChange={(day) => update({ startsOn: day })}
                  aria-invalid={Boolean(errors.startsOn) || undefined}
                  className="w-48"
                />
                <Problem text={problem("startsOn")} />
              </div>
              <div className="grid content-start gap-1">
                <label htmlFor={`${id}-ends`} className="text-sm font-medium text-adm-text">
                  {tp.endsOn}
                </label>
                <DateInput
                  id={`${id}-ends`}
                  name="ends_on"
                  min={values.startsOn || undefined}
                  value={values.endsOn}
                  onValueChange={(day) => update({ endsOn: day })}
                  aria-invalid={Boolean(errors.endsOn) || undefined}
                  aria-describedby={`${id}-ends-hint`}
                  className="w-48"
                />
                <p id={`${id}-ends-hint`} className="adm-caption max-w-xs">
                  {tp.endsOnHint}
                </p>
                <Problem text={problem("endsOn")} />
              </div>
            </div>

            <fieldset className="grid gap-1" aria-describedby={`${id}-durations-hint`}>
              <legend className="text-sm font-medium text-adm-text">{tp.durations}</legend>
              <p id={`${id}-durations-hint`} className="adm-caption">
                {tp.durationsHint}
              </p>
              <div className="flex flex-wrap gap-x-5">
                {durations.map((d) => (
                  <CheckRow
                    key={d.days}
                    name="durations"
                    value={String(d.days)}
                    checked={values.durations.includes(String(d.days))}
                    onChange={(event) =>
                      update({ durations: toggle(values.durations, String(d.days), event.currentTarget.checked) })
                    }
                  >
                    <span className="tabular-nums">{tp.days(d.days)}</span>
                    {d.trial && <span className="adm-caption"> · {tp.trialMark}</span>}
                  </CheckRow>
                ))}
              </div>
              <Problem text={problem("durations")} />
            </fieldset>

            <fieldset className="grid gap-1" aria-describedby={`${id}-programs-hint`}>
              <legend className="text-sm font-medium text-adm-text">{tp.programs}</legend>
              <p id={`${id}-programs-hint`} className="adm-caption">
                {tp.programsHint}
              </p>
              <div className="flex flex-wrap gap-x-5">
                {programs.map((p) => (
                  <CheckRow
                    key={p.id}
                    name="program_ids"
                    value={p.id}
                    checked={values.programIds.includes(p.id)}
                    onChange={(event) =>
                      update({ programIds: toggle(values.programIds, p.id, event.currentTarget.checked) })
                    }
                  >
                    {p.name}
                    {!p.active && <span className="adm-caption"> · {tp.hiddenProgram}</span>}
                  </CheckRow>
                ))}
              </div>
              <Problem text={problem("programs")} />
            </fieldset>

            <SwitchRow
              label={tp.active}
              hint={tp.activeHint}
              role="switch"
              name="active"
              value="on"
              checked={values.active}
              onChange={(event) => update({ active: event.currentTarget.checked })}
              className="sm:max-w-md"
            />
          </div>
        </Panel>

        {variant === "page" ? (
          <BeforeHydration>
            <div>{button}</div>
          </BeforeHydration>
        ) : (
          <DialogFooter>
            <DialogClose>{t.common.cancel}</DialogClose>
            {button}
          </DialogFooter>
        )}
      </form>
    </>
  );
}
