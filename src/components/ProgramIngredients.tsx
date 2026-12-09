import type { CSSProperties } from "react";
import type { Dictionary } from "@/i18n";
import { plural, type Locale } from "@/i18n/config";
import { localized } from "@/lib/data/localized";
import type { LevelIngredients, ProgramIngredients as ProgramIngredientsData } from "@/lib/data/program-ingredients";
import type { Program } from "@/lib/data/types";
import { IngredientIcon, ingredientIconTone } from "@/lib/ingredient-icons";
import { INGREDIENT_TONE } from "./ingredient-styles";
import { IngredientLevelTabs } from "./IngredientLevelTabs";

/** Cards in a row step in this many at a time (the reveal's per-card offset, globals.css .ingredient-card). */
const STAGGER = 6;

/**
 * «Из чего готовим» on the program page (docs/plans/ingredient-catalogue-program-cards.md, slice 5): per calorie level,
 * the ingredients its dishes are cooked from, as tag cards grouped by category (from public.program_ingredients, so
 * only what the kitchen's tech cards really use). Every level's list is rendered here, on the server; the chips
 * (IngredientLevelTabs, the one client part) only choose which is shown. A level without a list has no chip, and
 * without any list the section is not rendered at all.
 */
export function ProgramIngredients({
  program,
  ingredients,
  locale,
  t,
  demo = false,
}: {
  program: Program;
  ingredients: ProgramIngredientsData;
  locale: Locale;
  t: Dictionary;
  /** Demonstration data: say so under the lists. */
  demo?: boolean;
}) {
  const levels = program.variants
    .map((variant) => ({ variant, list: ingredients[variant.id] }))
    .filter((level): level is { variant: (typeof program.variants)[number]; list: LevelIngredients } =>
      Boolean(level.list && level.list.count > 0),
    );
  if (levels.length === 0) return null;

  const ti = t.ingredients;
  const idBase = `ingredients-${program.slug}`;

  return (
    <section id="ingredients" aria-labelledby={`${idBase}-title`} className="container-page scroll-mt-24 py-14 md:py-16">
      <h2 id={`${idBase}-title`} className="display-lg text-foreground">
        {ti.title}
      </h2>
      <p className="mt-3 max-w-2xl text-lg leading-relaxed text-muted-foreground">{ti.lead}</p>

      <div className="mt-6">
        <IngredientLevelTabs
          idBase={idBase}
          label={t.programs.levels}
          levels={levels.map(({ variant }) => ({ kcal: variant.kcal, label: `${variant.kcal} ${t.programs.kcal}` }))}
          panels={levels.map(({ variant, list }) => (
            <LevelPanel key={variant.id} idBase={`${idBase}-${variant.kcal}`} list={list} locale={locale} t={t} />
          ))}
        />
      </div>

      {demo && <p className="mt-8 rounded-(--radius-card) bg-info-tint px-4 py-3 text-sm text-foreground">{ti.demoNote}</p>}
    </section>
  );
}

function LevelPanel({
  idBase,
  list,
  locale,
  t,
}: {
  idBase: string;
  list: LevelIngredients;
  locale: Locale;
  t: Dictionary;
}) {
  const ti = t.ingredients;
  return (
    <>
      <p className="text-base font-medium text-foreground tabular-nums">
        {ti.count.replace("{n}", String(list.count)).replace("{products}", plural(list.count, ti.productForms))}
      </p>
      {/* From lg the groups flow in two columns (each group kept whole), so short groups do not leave wide gaps. */}
      <div className="mt-6 lg:columns-2 lg:gap-x-12">
        {list.groups.map((group) => {
          const headingId = `${idBase}-${group.id}`;
          return (
            <section key={group.id} aria-labelledby={headingId} className="mb-7 break-inside-avoid last:mb-0">
              <h3 id={headingId} className="label text-muted-foreground">
                {localized(group, "name", locale)}
              </h3>
              <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] sm:gap-3">
                {group.items.map((item, index) => (
                  <li
                    key={item.id}
                    className="ingredient-card flex min-w-0 items-center gap-2.5 rounded-xl border border-border bg-card p-2 pr-3 sm:gap-3"
                    style={{ "--i": index % STAGGER } as CSSProperties}
                  >
                    <span
                      aria-hidden="true"
                      className={`${INGREDIENT_TONE[ingredientIconTone(item.icon)]} grid size-9 shrink-0 place-items-center rounded-full`}
                    >
                      <IngredientIcon icon={item.icon} className="size-[1.125rem]" />
                    </span>
                    <span className="min-w-0 break-words text-sm font-medium leading-snug text-foreground hyphens-auto">
                      {localized(item, "name", locale)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
