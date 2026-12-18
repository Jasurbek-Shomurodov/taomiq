import Image from "next/image";
import type { CSSProperties } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n";
import { allergenName, allergenWords, allergensIn, type AllergenKey } from "@/lib/allergens";
import { LIGHT_MAX_KCAL, dishBadges } from "@/lib/data/badges";
import { localized } from "@/lib/data/localized";
import { dayNutrition, portionNutrition, type MenuEntry } from "@/lib/data/types";
import { DishButton, DishSheet, type DishDetail, type DishSheetLabels } from "./DishSheet";
import { InViewGrow } from "./InViewGrow";
import { DishBadges, DishDataLine, MACRO_FILL, MacroDot, type Macro, type NutritionLabels } from "./dish-parts";
import { DISH_BODY, DISH_CARD, DISH_CARD_BARE, DISH_IMAGE, DISH_LIST } from "./menu-styles";

/** The card opens its sheet: the button's ::after covers it (relative), it reacts to a press and shows the focus ring. */
const DISH_CARD_ACTION =
  "lift relative cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-(color:--focus-ring)";

/** A dish holding a chosen allergen (the menu's ?allergens= filter): a warning outline instead of the hairline border. */
const DISH_CARD_FLAGGED = "!border-warning ring-1 ring-warning";

/**
 * One day's meals as cards (the kcal · Б · Ж · У data line, no portion weight; data badges), plus the day total. All dish text is in
 * the server-rendered card; a tap on a card opens its detail sheet (DishSheet). With `flagged` allergens (the menu's
 * filter), a dish that holds any of them is outlined and says which, in the warning tone. The day total's bars take the
 * macro colours, each with a dot before its label.
 */
export function MenuDay({
  entries,
  targetKcal,
  locale,
  t,
  eagerFirstImage = false,
  flagged = [],
}: {
  entries: MenuEntry[];
  targetKcal: number;
  locale: Locale;
  t: Dictionary;
  /** The first photo may be the largest thing on screen (menu page): load it at once. */
  eagerFirstImage?: boolean;
  /** Allergens the visitor picked on the menu page; the dishes holding them are outlined. */
  flagged?: readonly AllergenKey[];
}) {
  if (entries.length === 0) {
    return (
      <p className="rounded-(--radius-card) border border-dashed border-border bg-card/50 p-8 text-center text-muted-foreground">
        {t.menu.empty}
      </p>
    );
  }

  const badgeText = {
    highProtein: t.menu.badges.highProtein,
    light: t.menu.badges.light.replace("{kcal}", String(LIGHT_MAX_KCAL)),
  };
  const details: DishDetail[] = entries.map((entry) => {
    const n = portionNutrition(entry.dish, entry.weight_g);
    return {
      name: localized(entry.dish, "name", locale),
      slot: t.slots[entry.slot],
      photoUrl: entry.dish.photo_url,
      ingredients: localized(entry.dish, "ingredients", locale),
      // An unknown code is shown as stored rather than hidden: an allergen must never disappear.
      allergens: entry.dish.allergens.map((code) => allergenName(code, locale)),
      badges: dishBadges(n).map((badge) => badgeText[badge]),
      ...n,
    };
  });
  const labels: NutritionLabels = {
    kcal: t.programs.kcal,
    weight: t.menu.weight,
    protein: t.menu.protein,
    fat: t.menu.fat,
    carbs: t.menu.carbs,
    proteinFull: t.menu.proteinFull,
    fatFull: t.menu.fatFull,
    carbsFull: t.menu.carbsFull,
  };
  const sheetLabels: DishSheetLabels = {
    ...labels,
    close: t.nav.close,
    ingredients: t.menu.ingredients,
    allergens: t.menu.allergens,
  };

  // Some dishes with a photo, some without: each row aligns to the top instead of stretching the bare cards.
  const withPhoto = details.filter((dish) => dish.photoUrl).length;
  const mixedPhotos = withPhoto > 0 && withPhoto < details.length;

  // The day's totals count the drinks, as the admin menu board does (dayNutrition); the macros are the dishes'.
  const total = dayNutrition(entries);
  // Share of the day's energy from each macro (4 / 9 / 4 kcal per gram).
  const energy = total.protein * 4 + total.fat * 9 + total.carbs * 4;
  const share = (kcal: number) => (energy > 0 ? kcal / energy : 0);
  const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;

  const cells: { macro: Macro; label: string; value: string; hint: string; ratio: number }[] = [
    {
      macro: "kcal",
      label: t.menu.total,
      value: `${total.kcal} ${t.programs.kcal}`,
      hint: `${t.menu.target} ${targetKcal} · ${t.menu.drinksIncluded.replace("{kcal}", String(total.drinks))}`,
      ratio: targetKcal > 0 ? Math.min(total.kcal / targetKcal, 1) : 0,
    },
    ...(
      [
        ["protein", t.menu.proteinFull, total.protein, share(total.protein * 4)],
        ["fat", t.menu.fatFull, total.fat, share(total.fat * 9)],
        ["carbs", t.menu.carbsFull, total.carbs, share(total.carbs * 4)],
      ] as const
    ).map(([macro, label, grams, ratio]) => ({
      macro,
      label,
      value: `${grams} ${t.menu.weight}`,
      hint: percent(ratio),
      ratio,
    })),
  ];

  return (
    <div>
      <DishSheet dishes={details} labels={sheetLabels}>
        <ul className={`stagger ${DISH_LIST} ${mixedPhotos ? "sm:items-start" : ""}`}>
          {entries.map((entry, index) => {
            const dish = details[index];
            const eager = eagerFirstImage && index === 0;
            const holds = allergensIn(entry.dish.allergens, flagged);
            const flag = holds.length > 0 ? DISH_CARD_FLAGGED : "";
            const contains = holds.length > 0 && (
              <p
                className="mt-1.5 self-start rounded-(--radius-control) bg-warning-tint px-2 py-1 text-sm font-semibold text-warning"
                data-allergen-match={holds.join(",")}
              >
                {t.allergens.contains.replace("{names}", allergenWords(holds, locale))}
              </p>
            );
            const slot = <p className="label text-muted-foreground">{dish.slot}</p>;
            const name = (
              <h3 className="mt-1 text-lg font-bold leading-snug tracking-tight text-foreground sm:mt-0 sm:text-xl">
                <DishButton index={index}>{dish.name}</DishButton>
              </h3>
            );
            const ingredients = dish.ingredients && (
              <p className="mt-1.5 line-clamp-2 text-sm text-muted-foreground">{dish.ingredients}</p>
            );
            const dataLine = (
              <DishDataLine
                kcal={dish.kcal}
                protein={dish.protein}
                fat={dish.fat}
                carbs={dish.carbs}
                labels={labels}
                className="mt-auto pt-3 sm:pt-4"
              />
            );

            // No photo yet: no frame at all. The slot leads the body, then the badges, the name and the data line.
            if (!dish.photoUrl) {
              return (
                <li key={entry.id} className={`${DISH_CARD_BARE} ${DISH_CARD_ACTION} ${flag}`}>
                  {slot}
                  <DishBadges badges={dish.badges} className="mt-2" />
                  <div className="mt-2">{name}</div>
                  {contains}
                  {ingredients}
                  {dataLine}
                </li>
              );
            }

            return (
              <li key={entry.id} className={`${DISH_CARD} ${DISH_CARD_ACTION} ${flag}`}>
                <div className={`zoom ${DISH_IMAGE}`}>
                  <Image
                    src={dish.photoUrl}
                    alt={dish.name}
                    fill
                    sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 112px"
                    loading={eager ? "eager" : undefined}
                    fetchPriority={eager ? "high" : undefined}
                    className="object-cover"
                  />
                  <span className="label absolute left-3 top-3 hidden rounded-full bg-card/90 px-3 py-1.5 text-foreground shadow-sm backdrop-blur-sm sm:inline-block">
                    {dish.slot}
                  </span>
                </div>
                <div className={DISH_BODY}>
                  {/* Phones: the slot, then the badges, on one line. From sm the slot sits on the photo. */}
                  <div
                    className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${dish.badges.length > 0 ? "sm:mb-2" : "sm:hidden"}`}
                  >
                    <div className="sm:hidden">{slot}</div>
                    <DishBadges badges={dish.badges} />
                  </div>
                  {name}
                  {contains}
                  {ingredients}
                  {dataLine}
                </div>
              </li>
            );
          })}
        </ul>
      </DishSheet>

      <InViewGrow>
        <dl className="card mt-5 grid grid-cols-2 gap-px overflow-hidden bg-border sm:grid-cols-4">
          {cells.map((cell) => (
            <div key={cell.label} className="bg-card p-4">
              <dt className="label flex items-center gap-1.5">
                <MacroDot macro={cell.macro} />
                {cell.label}
              </dt>
              <dd className="mt-1 text-2xl font-bold tracking-tight text-foreground tabular-nums">{cell.value}</dd>
              <dd className="text-xs tabular-nums text-muted-foreground">{cell.hint}</dd>
              <dd aria-hidden className="mt-3 h-1 overflow-hidden rounded-full bg-secondary">
                <span
                  className={`grow-x block h-full rounded-full ${MACRO_FILL[cell.macro]}`}
                  style={{ "--bar": cell.ratio.toFixed(3) } as CSSProperties}
                />
              </dd>
            </div>
          ))}
        </dl>
      </InViewGrow>
    </div>
  );
}
