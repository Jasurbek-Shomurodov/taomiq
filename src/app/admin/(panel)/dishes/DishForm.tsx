"use client";

import { ClipboardList } from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import type { Locale } from "@/i18n/config";
import { saveDish, setDishArchived, type FormState } from "@/lib/admin/actions";
import { sameMacros, type DishNutrition, type Macros } from "@/lib/admin/nutrition";
import { MacroDot } from "@/components/dish-parts";
import { ALLERGEN_KEYS, allergenName, isAllergenKey } from "@/lib/allergens";
import { localized } from "@/lib/data/localized";
import type { Dish } from "@/lib/data/types";
import { ConfirmDialog } from "@/app/admin/ConfirmDialog";
import { BeforeHydration } from "../../kit/BeforeHydration";
import { CheckRow } from "../../kit/CheckRow";
import { MacroLine } from "../../kit/MacroLine";
import { Notice } from "../../kit/Notice";
import { Panel } from "../../kit/Panel";
import { PhotoField } from "../../kit/PhotoField";
import { SaveButton } from "../../kit/SaveButton";
import { SwitchRow } from "../../kit/SwitchRow";
import { useDirtyForm } from "../../kit/useDirtyForm";
import { TopBarActions } from "../../shell/TopBarSlot";
import { EnglishField } from "../EnglishField";
import { macrosText, nutritionReason } from "../tech-cards/NutritionFigures";
import { AutoTextarea } from "@/app/admin/kit/AutoTextarea";

/** The editor form's id: the top bar's Save button submits it with form=. */
const FORM_ID = "dish-form";

/** The four fields per 100 g, in the dish's column names, and the matching key of the card's values. */
const FIELDS = [
  ["kcal_100", "kcal"],
  ["protein_100", "protein"],
  ["fat_100", "fat"],
  ["carbs_100", "carbs"],
] as const;
type FieldKey = (typeof FIELDS)[number][0];

/** The typed values as numbers, or null when one of them is not a number. */
function typedMacros(values: Record<FieldKey, string>): Macros | null {
  const out = {} as Macros;
  for (const [field, key] of FIELDS) {
    const raw = values[field].trim().replace(",", ".");
    const n = Number(raw);
    if (!raw || !Number.isFinite(n)) return null;
    out[key] = n;
  }
  return out;
}

/**
 * The dish editor. Nutrition per 100 g is typed by hand, or, with "Calculate from the tech card" on
 * (docs/plans/nutrition-from-tech-cards.md, slice 2; dishes.nutrition_from_card), shown read-only as the card's result
 * while the card can be calculated: the database stores the card's values then, whatever is sent. While the card
 * cannot be calculated (no card yet, an ingredient without nutrition…) the fields stay editable and the reason is
 * shown: the dish keeps the typed numbers until the card is complete. Typed by hand with a card that gives other
 * numbers, the form says so and offers the switch. A new dish starts on; an existing one keeps its setting.
 * `card` is the dish's card nutrition (public.dish_nutrition); null when it could not be read. Then, with the switch
 * on, the fields are locked to the stored numbers (the card may still be complete, and its numbers would replace an
 * edit); off, they stay editable.
 */
export function DishForm({ dish, card, locale }: { dish: Dish | null; card: DishNutrition | null; locale: Locale }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveDish, {});
  const [archiveState, archiveAction, archiving] = useActionState<FormState, FormData>(setDishArchived, {});
  const archived = Boolean(dish?.archived_at);
  const t = getAdminDictionary(locale);
  const lang = t.common.fieldLang;

  // The photo is the kit's field (kit/PhotoField.tsx): it uploads at once and posts the URL as photo_url. Save waits
  // for an upload that is still running.
  const [uploading, setUploading] = useState(false);

  // Live preview of one portion, so the cook can sanity-check the per-100 g numbers.
  const [weight, setWeight] = useState(String(dish?.default_weight_g ?? 300));
  const [per100, setPer100] = useState({
    kcal_100: String(dish?.kcal_100 ?? ""),
    protein_100: String(dish?.protein_100 ?? ""),
    fat_100: String(dish?.fat_100 ?? ""),
    carbs_100: String(dish?.carbs_100 ?? ""),
  });
  const portion = (value: string) => {
    const n = (Number(value.replace(",", ".")) * Number(weight)) / 100;
    return Number.isFinite(n) ? Math.round(n) : 0;
  };

  // "Calculate from the tech card": a new dish starts on, an existing one as saved.
  const savedFromCard = dish ? dish.nutrition_from_card === true : true;
  const [fromCard, setFromCard] = useState(savedFromCard);
  const cardValues = card?.state === "ok" ? card.per100 : null;
  // On "from the card" with the card's nutrition unread (card === null, an existing dish), the card may still be
  // complete, and then the database replaces whatever is sent: the fields are locked to the stored numbers rather than
  // letting an edit vanish on save.
  const cardUnread = fromCard && card === null && dish !== null;
  const locked = fromCard && (cardValues !== null || cardUnread);
  const shown: Record<FieldKey, string> =
    fromCard && cardValues !== null
      ? {
          kcal_100: String(cardValues.kcal),
          protein_100: String(cardValues.protein),
          fat_100: String(cardValues.fat),
          carbs_100: String(cardValues.carbs),
        }
      : cardUnread && dish
        ? {
            kcal_100: String(dish.kcal_100),
            protein_100: String(dish.protein_100),
            fat_100: String(dish.fat_100),
            carbs_100: String(dish.carbs_100),
          }
        : per100;
  const typed = typedMacros(per100);
  const differs = !fromCard && cardValues !== null && (typed === null || !sameMacros(typed, cardValues));
  const statusId = "dish-nutrition-status";
  const status = (() => {
    if (cardUnread) return { tone: "text-adm-caution", text: t.dish.nutritionFailedLocked };
    if (card === null) return { tone: "text-adm-caution", text: t.dish.nutritionFailed };
    if (!fromCard) return null;
    if (locked) return { tone: "text-adm-positive", text: t.dish.fromCardOn };
    if (!dish) return { tone: "text-adm-muted", text: t.dish.fromCardNew };
    return { tone: "text-adm-caution", text: t.dish.fromCardUnknown(nutritionReason(t, card) ?? "") };
  })();

  const label = "adm-label";

  // A failed save is reported at the top of the form; Save sits in the top bar, so bring the message into view.
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.error) errorRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [state]);

  // An existing dish saves only when something changed; a new one is always sent (its checks say what is missing).
  // A save leaves for the list, so the fields are read once.
  const formRef = useRef<HTMLFormElement>(null);
  const { dirty } = useDirtyForm(formRef);
  const saveButton = (
    <SaveButton
      form={FORM_ID}
      look="bar"
      dirty={dish === null || dirty}
      pending={pending}
      blocked={uploading}
      label={t.common.save}
      pendingLabel={t.common.saving}
    />
  );

  return (
    <>
      {/* Save in the top bar submits the form by its id (form=), so Enter in a field submits it too. */}
      <TopBarActions>{saveButton}</TopBarActions>

      <form id={FORM_ID} ref={formRef} action={action} className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
        {dish && <input type="hidden" name="id" value={dish.id} />}

        <div ref={errorRef} className="empty:hidden xl:col-span-2">
          {state.error && <Notice tone="negative">{state.error}</Notice>}
          {archived && !state.error && <Notice tone="caution">{t.dishArchive.archivedNotice}</Notice>}
        </div>

        <div className="grid min-w-0 content-start gap-5">
          <Panel title={t.dish.namesTitle}>
            <div className="grid gap-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <label className={label}>
                  {t.dish.name} ({lang.ru})
                  <input name="name_ru" required defaultValue={dish?.name_ru} className="adm-input" />
                </label>
                <label className={label}>
                  {t.dish.name} ({lang.uz})
                  <input name="name_uz" required defaultValue={dish?.name_uz} className="adm-input" />
                </label>
                <EnglishField
                  name="name_en" label={`${t.dish.name} (${lang.en})`} defaultValue={dish?.name_en ?? ""} t={t.englishField}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <label className={label}>
                  {t.dish.ingredients} ({lang.ru})
                  <AutoTextarea name="ingredients_ru" rows={3} defaultValue={dish?.ingredients_ru} className="adm-input" />
                </label>
                <label className={label}>
                  {t.dish.ingredients} ({lang.uz})
                  <AutoTextarea name="ingredients_uz" rows={3} defaultValue={dish?.ingredients_uz} className="adm-input" />
                </label>
                <EnglishField
                  name="ingredients_en" label={`${t.dish.ingredients} (${lang.en})`} rows={3}
                  defaultValue={dish?.ingredients_en ?? ""} t={t.englishField}
                />
              </div>
            </div>
          </Panel>

          <Panel title={t.dish.nutritionTitle} description={t.dish.nutrition}>
            <div className="grid gap-5">
              <div className="grid gap-2">
                {/* Marks that this form carries the switch (saveDish writes it only then). */}
                <input type="hidden" name="nutrition_mode" value="1" />
                {/* The switch as this form loaded it: saveDish writes the switch only when it was changed here, so a
                    form left open while someone else changed it does not turn it back. */}
                {dish && <input type="hidden" name="nutrition_from_card_was" value={savedFromCard ? "1" : "0"} />}
                <SwitchRow
                  label={t.dish.fromCard}
                  hint={t.dish.fromCardHint}
                  name="nutrition_from_card"
                  checked={fromCard}
                  onChange={(event) => setFromCard(event.target.checked)}
                  aria-describedby={status ? statusId : undefined}
                  className="font-semibold sm:max-w-xl"
                />
                {status && (
                  <p id={statusId} className={`text-[16px] font-medium ${status.tone}`} aria-live="polite">
                    {status.text}
                  </p>
                )}
                {differs && cardValues && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-adm-control bg-adm-surface-muted p-3 text-sm">
                    <p className="min-w-0 flex-1 tabular-nums text-adm-text">
                      <span className="font-semibold">{t.dish.differs}</span> {t.dish.cardValues}{" "}
                      <span className="whitespace-nowrap">{macrosText(t, cardValues)}</span>
                    </p>
                    <button type="button" onClick={() => setFromCard(true)} className="adm-btn adm-btn-outline adm-btn-sm">
                      {t.dish.useCard}
                    </button>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                <label className={label}>
                  {t.dish.portion}
                  <input
                    name="default_weight_g" type="number" min="1" step="1" required inputMode="numeric"
                    value={weight} onChange={(e) => setWeight(e.target.value)} className="adm-input tabular-nums"
                  />
                </label>
                {(
                  [
                    ["kcal_100", t.dish.kcal, null],
                    ["protein_100", t.dish.protein, "protein"],
                    ["fat_100", t.dish.fat, "fat"],
                    ["carbs_100", t.dish.carbs, "carbs"],
                  ] as const
                ).map(([key, title, macro]) => (
                  <label key={key} className={label}>
                    {macro ? (
                      <span className="flex items-center gap-1.5">
                        <MacroDot macro={macro} />
                        {title}
                      </span>
                    ) : (
                      title
                    )}
                    <input
                      name={key} type="number" min="0" step="0.1" required inputMode="decimal"
                      value={shown[key]} onChange={(e) => setPer100({ ...per100, [key]: e.target.value })}
                      readOnly={locked} aria-describedby={locked ? statusId : undefined}
                      className={`adm-input tabular-nums ${locked ? "bg-adm-surface-muted" : ""}`}
                    />
                  </label>
                ))}
              </div>
              <p className="rounded-adm-control bg-adm-surface-muted p-3 text-sm tabular-nums text-adm-text" aria-live="polite">
                {t.dish.inPortion(weight || "0")}{" "}
                <b>
                  {portion(shown.kcal_100)} {t.common.kcal}
                </b>{" "}
                ·{" "}
                <MacroLine
                  protein={portion(shown.protein_100)}
                  fat={portion(shown.fat_100)}
                  carbs={portion(shown.carbs_100)}
                  labels={t.common}
                />
              </p>
              {/* The fixed list the order form and the menu filter use (src/lib/allergens.ts). A code an older dish carries
                  that is no longer on the list (honey) stays ticked below it, so a save never drops it silently. */}
              <fieldset aria-describedby="dish-allergens-hint">
                <legend className="text-sm font-semibold text-adm-text">{t.dish.allergens}</legend>
                <div className="mt-1 flex flex-wrap gap-x-6">
                  {[...ALLERGEN_KEYS, ...(dish?.allergens ?? []).filter((code) => !isAllergenKey(code))].map((code) => (
                    <CheckRow key={code} name="allergens" value={code} defaultChecked={dish?.allergens.includes(code)}>
                      {allergenName(code, locale)}
                      {!isAllergenKey(code) && <span className="text-adm-muted"> ({t.dish.allergensOld})</span>}
                    </CheckRow>
                  ))}
                </div>
                <p id="dish-allergens-hint" className="mt-1 text-xs text-adm-muted">
                  {t.dish.allergensHint}
                </p>
              </fieldset>
            </div>
          </Panel>
        </div>

        <div className="grid min-w-0 content-start gap-5">
          <Panel title={t.dish.photo}>
            <PhotoField
              bucket="dish-photos"
              name="photo_url"
              defaultUrl={dish?.photo_url ?? null}
              aspect="4 / 3"
              stacked
              labels={{
                hint: t.dish.photoHint,
                noPhoto: t.dish.noPhoto,
                choose: t.dish.choosePhoto,
                replace: t.dish.replacePhoto,
                uploading: t.dish.uploading,
                remove: t.dish.removePhoto,
                uploadFailed: t.dish.uploadFailed,
              }}
              onUploadingChange={setUploading}
            />
          </Panel>

          <Panel title={t.dish.visibilityTitle}>
            <div className="grid gap-1 text-sm">
              {/* An archived dish is never shown on the site (dishes_archived_not_active, 0023): restore it first. */}
              <SwitchRow
                label={t.dish.active}
                hint={archived ? t.dishArchive.activeHint : undefined}
                name="active"
                defaultChecked={archived ? false : (dish?.active ?? true)}
                disabled={archived}
              />
              <SwitchRow label={t.dish.verified} name="verified" defaultChecked={dish?.verified ?? false} />
              {dish && (
                <Link href={`/tech-cards/${dish.id}`} className="adm-btn adm-btn-ghost adm-btn-sm -ml-3 mt-2 w-fit">
                  <ClipboardList aria-hidden="true" />
                  {t.techCards.openCard}
                </Link>
              )}
            </div>
          </Panel>
        </div>

        <BeforeHydration>
          {/* Until the scripts run, the top bar has no Save: the form keeps its own. */}
          <div className="xl:col-span-2">{saveButton}</div>
        </BeforeHydration>
      </form>

      {dish && (
        <Panel title={t.dishArchive.title} description={archived ? t.dishArchive.archivedLead : t.dishArchive.lead}>
          <form action={archiveAction} className="grid gap-2">
            <input type="hidden" name="id" value={dish.id} />
            <input type="hidden" name="archive" value={archived ? "0" : "1"} />
            {archived ? (
              <button
                type="submit"
                disabled={archiving}
                aria-busy={archiving || undefined}
                className="adm-btn adm-btn-outline adm-btn-sm w-fit"
              >
                {archiving ? t.dishArchive.restoring : t.dishArchive.restore}
              </button>
            ) : (
              <ConfirmDialog
                trigger={t.dishArchive.archive}
                triggerClassName="adm-btn adm-btn-outline adm-btn-sm w-fit"
                disabled={archiving}
                title={t.dishArchive.confirmTitle(localized(dish, "name", locale))}
                description={t.dishArchive.confirmText}
                confirmLabel={t.dishArchive.archive}
                pendingLabel={t.dishArchive.archiving}
                cancelLabel={t.common.cancel}
                pending={archiving}
              />
            )}
            {archiveState.error && <p role="alert" className="text-sm text-adm-negative">{archiveState.error}</p>}
            {archiveState.ok && !archiving && <p role="status" className="text-sm text-adm-positive">{archiveState.ok}</p>}
          </form>
        </Panel>
      )}
    </>
  );
}
