"use client";

import type { Locale } from "@/i18n/config";
import {
  INGREDIENT_ICON_KEYS,
  IngredientIcon,
  ingredientIconLabel,
  type IngredientIconKey,
} from "@/lib/ingredient-icons";

/**
 * A grid of the ingredient icons (src/lib/ingredient-icons.ts) as radio buttons, for a form: the chosen key is sent
 * under `name`. `inherit` puts a first choice with the value "" (an ingredient that shows its category's icon), drawn
 * with that icon. Each choice is a 44 px tile with the icon's name as its accessible name (and tooltip); arrow keys
 * move between them as in any radio group. Uncontrolled unless `value` is given.
 */
export function IconPicker({
  name,
  legend,
  description,
  locale,
  defaultValue,
  value,
  onChange,
  inherit,
}: {
  name: string;
  legend: string;
  description?: string;
  locale: Locale;
  /** "" for the inherit choice. */
  defaultValue?: IngredientIconKey | "";
  value?: IngredientIconKey | "";
  onChange?: (value: IngredientIconKey | "") => void;
  /** The first choice: "as the category", showing the category's icon. */
  inherit?: { label: string; icon: IngredientIconKey };
}) {
  const choices: { value: IngredientIconKey | ""; label: string; icon: IngredientIconKey }[] = [
    ...(inherit ? [{ value: "" as const, label: inherit.label, icon: inherit.icon }] : []),
    ...INGREDIENT_ICON_KEYS.map((key) => ({ value: key, label: ingredientIconLabel(key, locale), icon: key })),
  ];

  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-semibold text-adm-text">{legend}</legend>
      {description && <p className="adm-caption -mt-1">{description}</p>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5">
        {choices.map((choice) => {
          const inheritChoice = choice.value === "";
          return (
            <label
              key={choice.value || "inherit"}
              title={choice.label}
              className={`relative grid min-h-11 cursor-pointer place-items-center rounded-adm-control border border-adm-border text-adm-muted transition-colors hover:bg-adm-hover hover:text-adm-text has-checked:border-adm-accent has-checked:bg-adm-accent-tint has-checked:text-adm-text has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-adm-accent ${inheritChoice ? "border-dashed" : ""}`}
            >
              <input
                type="radio"
                name={name}
                value={choice.value}
                {...(value !== undefined
                  ? { checked: value === choice.value, onChange: () => onChange?.(choice.value) }
                  : { defaultChecked: (defaultValue ?? "") === choice.value, onChange: () => onChange?.(choice.value) })}
                className="sr-only"
              />
              <IngredientIcon icon={choice.icon} className="size-5" />
              <span className="sr-only">{choice.label}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * An ingredient or category icon in a round tinted chip: the success tint for fresh produce, the warm tint for proteins,
 * neutral for the rest (src/lib/ingredient-icons.ts, tone). Decorative: the name beside it says what it is.
 */
export function IngredientIconChip({
  icon,
  tone,
  size = "md",
}: {
  icon: IngredientIconKey;
  tone: "produce" | "protein" | "neutral";
  size?: "sm" | "md";
}) {
  const toneClass = tone === "produce" ? "adm-tone-positive" : tone === "protein" ? "adm-tone-warm" : "adm-tone-neutral";
  return (
    <span
      aria-hidden="true"
      className={`${toneClass} grid shrink-0 place-items-center rounded-full ${size === "sm" ? "size-7" : "size-8"}`}
    >
      <IngredientIcon icon={icon} className={size === "sm" ? "size-3.5" : "size-4"} />
    </span>
  );
}
