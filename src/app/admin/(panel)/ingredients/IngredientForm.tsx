"use client";

import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { getAdminDictionary, type AdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { ConfirmDialog } from "@/app/admin/ConfirmDialog";
import type { FormState } from "@/lib/admin/actions";
import { saveIngredient, setIngredientArchived, type IngredientFormState } from "@/lib/admin/ingredient-actions";
import {
  INGREDIENT_LIMITS,
  INGREDIENT_UNITS,
  NUTRITION_FIELDS,
  checkIngredient,
  countedInPieces,
  hasIngredientErrors,
  nutritionBasis,
  type Ingredient,
  type IngredientErrors,
  type IngredientField,
  type IngredientInput,
} from "@/lib/admin/ingredients";
import { localized } from "@/lib/data/localized";
import { DEFAULT_CATEGORY_ICON, isIngredientIconKey, type IngredientIconKey } from "@/lib/ingredient-icons";
import { BarLabel } from "../../kit/BarLabel";
import { BeforeHydration } from "../../kit/BeforeHydration";
import { IconPicker } from "../../kit/IconPicker";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";
import { SwitchRow } from "../../kit/SwitchRow";
import { TopBarActions } from "../../shell/TopBarSlot";
import { MoneyInput } from "@/app/admin/kit/MoneyInput";

const FORM_ID = "ingredient-form";

/** The message for a field's problem, in the reader's language. */
export function ingredientProblem(
  field: IngredientField,
  problem: IngredientErrors[IngredientField],
  t: AdminDictionary,
): string | null {
  const e = t.ingredients.fieldErrors;
  switch (problem) {
    case undefined:
      return null;
    case "duplicate":
      return e.duplicate;
    case "incomplete":
      return e.nutritionIncomplete;
    case "sum":
      return e.nutritionSum;
    case "too_long":
      return e.tooLong(INGREDIENT_LIMITS.nameMax);
    case "required":
      return field === "category" ? e.category : field === "unit" ? e.unit : e.required;
    case "invalid":
      if (field === "usual_price") return e.price;
      if (field === "pieces_per_unit") return e.pieces;
      if (field === "kcal_100") return e.kcal;
      if (field === "protein_100" || field === "fat_100" || field === "carbs_100") return e.macro;
      if (field === "piece_weight_g") return e.pieceWeight;
      if (field === "loss_pct") return e.loss;
      if (field === "icon") return e.icon;
      return e.required;
  }
}

function Field({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error: string | null; children: ReactNode }) {
  return (
    <label className="adm-label">
      {label}
      {children}
      {hint && <span className="adm-caption font-normal">{hint}</span>}
      {error && (
        <span role="alert" className="text-[16px] font-medium text-adm-negative">
          {error}
        </span>
      )}
    </label>
  );
}

/** A stored number as the field shows it; empty for "not set". */
const shown = (value: number | null | undefined) => (value === null || value === undefined ? "" : String(value));

function initialInput(ingredient: Ingredient | null, defaultCategory: string): IngredientInput {
  return {
    name_ru: ingredient?.name_ru ?? "",
    name_uz: ingredient?.name_uz ?? "",
    name_en: ingredient?.name_en ?? "",
    category_id: ingredient?.category_id ?? defaultCategory,
    unit: ingredient?.unit ?? "kg",
    usual_price: ingredient?.usual_price === null || ingredient?.usual_price === undefined ? "" : String(ingredient.usual_price),
    pieces_per_unit:
      ingredient?.pieces_per_unit === null || ingredient?.pieces_per_unit === undefined ? "" : String(ingredient.pieces_per_unit),
    kcal_100: shown(ingredient?.kcal_100),
    protein_100: shown(ingredient?.protein_100),
    fat_100: shown(ingredient?.fat_100),
    carbs_100: shown(ingredient?.carbs_100),
    piece_weight_g: shown(ingredient?.piece_weight_g),
    loss_pct: shown(ingredient?.loss_pct ?? 0),
    icon: ingredient?.icon ?? "",
    // A new ingredient is on the site until switched off (the column's default, 0034).
    show_on_site: ingredient && !ingredient.show_on_site ? "0" : "1",
  };
}

function readForm(form: HTMLFormElement): IngredientInput {
  const data = new FormData(form);
  const get = (key: string) => String(data.get(key) ?? "");
  return {
    name_ru: get("name_ru"),
    name_uz: get("name_uz"),
    name_en: get("name_en"),
    category_id: get("category_id"),
    unit: get("unit"),
    usual_price: get("usual_price"),
    pieces_per_unit: get("pieces_per_unit"),
    kcal_100: get("kcal_100"),
    protein_100: get("protein_100"),
    fat_100: get("fat_100"),
    carbs_100: get("carbs_100"),
    // Hidden while the unit is not counted in pieces; it is then neither checked nor saved (ingredientRow).
    piece_weight_g: get("piece_weight_g"),
    loss_pct: get("loss_pct"),
    icon: get("icon"),
    show_on_site: data.get("show_on_site") === "1" ? "1" : "0",
  };
}

const same = (a: IngredientInput, b: IngredientInput) =>
  (Object.keys(a) as (keyof IngredientInput)[]).every((key) => a[key].trim() === b[key].trim());

/**
 * The ingredient editor: names (with "fill Cyrillic from Latin"), category, unit, usual price, pieces per unit and the
 * trimming loss, then nutrition per 100 g (per 100 ml for what is bought by the litre) and, for what is counted in pieces, the weight of
 * one piece. Beside them (under them on a phone): the icon ("as the category" first, drawn with the chosen category's
 * icon) and whether the public site may name it. Save in the top bar, disabled until something changed. A new
 * ingredient goes back to the list when saved.
 */
export function IngredientForm({
  ingredient,
  categories,
  locale,
}: {
  ingredient: Ingredient | null;
  categories: { id: string; name: string; icon: IngredientIconKey }[];
  locale: Locale;
}) {
  const [state, action, pending] = useActionState<IngredientFormState, FormData>(saveIngredient, {});
  const t = getAdminDictionary(locale);
  const ti = t.ingredients;
  const lang = t.common.fieldLang;
  const formRef = useRef<HTMLFormElement>(null);
  const [initial] = useState(() => initialInput(ingredient, ""));
  // The unit decides what the nutrition is per (100 g or 100 ml), whether the piece weight is asked for and which
  // example the trimming loss gives.
  const [unit, setUnit] = useState(initial.unit);
  // The "as the category" choice shows the icon of the category chosen right now.
  const [categoryId, setCategoryId] = useState(initial.category_id);
  const categoryIcon = categories.find((c) => c.id === categoryId)?.icon ?? DEFAULT_CATEGORY_ICON;
  const [dirty, setDirty] = useState(ingredient === null);
  const [local, setLocal] = useState<IngredientErrors>({});
  const [server, setServer] = useState<IngredientErrors>({});
  const [seen, setSeen] = useState(state);
  if (state !== seen) {
    setSeen(state);
    setServer(state.fields ?? {});
  }
  const errors: IngredientErrors = { ...local, ...server };

  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.error || state.fields) noticeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [state]);

  function onChange() {
    const form = formRef.current;
    if (!form) return;
    setDirty(ingredient === null || !same(readForm(form), initial));
    if (Object.keys(server).length) setServer({});
  }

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
  const problem = (field: IngredientField) => ingredientProblem(field, errors[field], t);
  const anyProblem = hasIngredientErrors(errors);

  return (
    <>
      <TopBarActions>{button}</TopBarActions>
      <form
        id={FORM_ID}
        ref={formRef}
        action={action}
        noValidate
        onInput={onChange}
        onChange={onChange}
        onSubmit={(event) => {
          const checked = checkIngredient(readForm(event.currentTarget), categories.map((c) => c.id));
          setLocal(checked);
          if (hasIngredientErrors(checked)) event.preventDefault();
        }}
        className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start"
      >
        {ingredient && <input type="hidden" name="id" value={ingredient.id} />}
        <div ref={noticeRef} className="empty:hidden xl:col-span-2">
          {(state.error || anyProblem) && <Notice tone="negative">{state.error ?? ti.problems}</Notice>}
        </div>

        <div className="grid min-w-0 content-start gap-5">
          <Panel title={ti.namesTitle}>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={`${ti.name} (${lang.ru})`} error={problem("name_ru")}>
                <input
                  name="name_ru"
                  required
                  maxLength={INGREDIENT_LIMITS.nameMax}
                  defaultValue={initial.name_ru}
                  aria-invalid={Boolean(errors.name_ru) || undefined}
                  className="adm-input"
                />
              </Field>
              <Field label={`${ti.name} (${lang.uz})`} error={problem("name_uz")}>
                <input
                  name="name_uz"
                  required
                  maxLength={INGREDIENT_LIMITS.nameMax}
                  defaultValue={initial.name_uz}
                  aria-invalid={Boolean(errors.name_uz) || undefined}
                  className="adm-input"
                />
              </Field>
              <Field label={`${ti.name} (${lang.en})`} hint={t.englishField.emptyHint} error={problem("name_en")}>
                <input
                  name="name_en"
                  lang="en"
                  maxLength={INGREDIENT_LIMITS.nameMax}
                  defaultValue={initial.name_en}
                  aria-invalid={Boolean(errors.name_en) || undefined}
                  className="adm-input"
                />
              </Field>
            </div>
          </Panel>

          <Panel title={ti.detailsTitle}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={ti.category} error={problem("category")}>
                <select
                  name="category_id"
                  required
                  defaultValue={initial.category_id}
                  onChange={(event) => setCategoryId(event.target.value)}
                  aria-invalid={Boolean(errors.category) || undefined}
                  className="adm-input font-normal"
                >
                  <option value="" disabled>
                    {ti.chooseCategory}
                  </option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={ti.unit} hint={ti.unitHint} error={problem("unit")}>
                <select
                  name="unit"
                  required
                  value={unit}
                  onChange={(event) => setUnit(event.target.value)}
                  className="adm-input font-normal"
                >
                  {INGREDIENT_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {ti.unitNames[unit]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={ti.usualPrice} hint={ti.usualPriceHint} error={problem("usual_price")}>
                <MoneyInput
                  name="usual_price"
                  maxLength={20}
                  defaultValue={initial.usual_price}
                  aria-invalid={Boolean(errors.usual_price) || undefined}
                  className="adm-input font-normal"
                />
              </Field>
              <Field label={ti.pieces} hint={ti.piecesHint} error={problem("pieces_per_unit")}>
                <input
                  name="pieces_per_unit"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={7}
                  defaultValue={initial.pieces_per_unit}
                  aria-invalid={Boolean(errors.pieces_per_unit) || undefined}
                  className="adm-input font-normal tabular-nums"
                />
              </Field>
              <Field label={ti.loss} hint={countedInPieces(unit) ? ti.lossHintPieces : ti.lossHint} error={problem("loss_pct")}>
                <input
                  name="loss_pct"
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={5}
                  defaultValue={initial.loss_pct}
                  aria-invalid={Boolean(errors.loss_pct) || undefined}
                  className="adm-input font-normal tabular-nums"
                />
              </Field>
            </div>
          </Panel>

          <Panel title={ti.nutrition.title(ti.nutrition.per[nutritionBasis(unit)])} description={ti.nutrition.lead}>
            <div className="grid gap-4">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {NUTRITION_FIELDS.map((field) => (
                  <Field key={field} label={ti.nutrition.fields[field]} error={problem(field)}>
                    <input
                      name={field}
                      inputMode="decimal"
                      autoComplete="off"
                      maxLength={8}
                      defaultValue={initial[field]}
                      aria-invalid={Boolean(errors[field] || errors.nutrition) || undefined}
                      className="adm-input font-normal tabular-nums"
                    />
                  </Field>
                ))}
              </div>
              {errors.nutrition && (
                <p role="alert" className="text-[16px] font-medium text-adm-negative">
                  {problem("nutrition")}
                </p>
              )}
              {/* Kept in the form and only hidden for kg and l, so switching the unit back and forth loses nothing. */}
              <div className={countedInPieces(unit) ? "grid gap-4 sm:grid-cols-2" : "hidden"}>
                <Field label={ti.nutrition.pieceWeight} hint={ti.nutrition.pieceWeightHint} error={problem("piece_weight_g")}>
                  <input
                    name="piece_weight_g"
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={9}
                    defaultValue={initial.piece_weight_g}
                    aria-invalid={Boolean(errors.piece_weight_g) || undefined}
                    className="adm-input font-normal tabular-nums"
                  />
                </Field>
              </div>
            </div>
          </Panel>
        </div>

        <div className="grid min-w-0 content-start gap-5">
          <Panel title={ti.site.title}>
            <SwitchRow
              label={ti.site.label}
              hint={ti.site.hint}
              name="show_on_site"
              value="1"
              defaultChecked={initial.show_on_site === "1"}
              className="-my-1.5"
            />
          </Panel>
          <Panel>
            <IconPicker
              name="icon"
              legend={ti.icon.title}
              description={ti.icon.lead}
              locale={locale}
              defaultValue={isIngredientIconKey(initial.icon) ? initial.icon : ""}
              inherit={{ label: ti.icon.asCategory, icon: categoryIcon }}
            />
            {errors.icon && (
              <p role="alert" className="mt-2 text-[16px] font-medium text-adm-negative">
                {problem("icon")}
              </p>
            )}
          </Panel>
        </div>

        <BeforeHydration>
          <div className="xl:col-span-2">{button}</div>
        </BeforeHydration>
      </form>
    </>
  );
}

/** Archive (asked first, naming the ingredient) or restore, under the editor. */
export function IngredientArchive({ ingredient, locale }: { ingredient: Ingredient; locale: Locale }) {
  const [state, action, pending] = useActionState<FormState, FormData>(setIngredientArchived, {});
  const t = getAdminDictionary(locale);
  const ti = t.ingredients;
  const id = useId();
  const archived = ingredient.archived_at !== null;
  const name = localized(ingredient, "name", locale);

  return (
    <Panel title={ti.archiveTitle} description={ti.archiveLead}>
      <form action={action} className="grid justify-items-start gap-2">
        <input type="hidden" name="id" value={ingredient.id} />
        <input type="hidden" name="archive" value={archived ? "0" : "1"} />
        {archived ? (
          <button type="submit" disabled={pending} aria-busy={pending || undefined} className="adm-btn adm-btn-outline">
            {pending ? ti.restoring : ti.restore}
          </button>
        ) : (
          <ConfirmDialog
            trigger={ti.archive}
            triggerClassName="adm-btn adm-btn-outline"
            disabled={pending}
            title={ti.archiveConfirmTitle(name)}
            description={ti.archiveConfirmText}
            confirmLabel={ti.archive}
            pendingLabel={ti.archiving}
            cancelLabel={t.common.cancel}
            pending={pending}
          />
        )}
        <p id={id} aria-live="polite" className="empty:hidden">
          {state.error ? (
            <span role="alert" className="text-sm font-medium text-adm-negative">
              {state.error}
            </span>
          ) : state.ok ? (
            <span className="text-sm text-adm-positive">{state.ok}</span>
          ) : null}
        </p>
      </form>
    </Panel>
  );
}
