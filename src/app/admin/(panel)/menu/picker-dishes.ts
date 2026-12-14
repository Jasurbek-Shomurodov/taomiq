import { htmlLang, type Locale } from "@/i18n/config";
import { foldSearchText } from "@/lib/admin/dish-status";
import { localized } from "@/lib/data/localized";
import type { Dish } from "@/lib/data/types";
import type { PickerDish } from "./DishPicker";

/**
 * The dish picker's dishes in the reader's language, the second language under the name, every name searchable, sorted
 * by name; `daysOfDish`: per dish id, the cycle days it is on the saved menu. Shared by the day board and the 30 days.
 */
export function pickerDishesOf(dishes: Dish[], daysOfDish: ReadonlyMap<string, ReadonlySet<number>>, locale: Locale): PickerDish[] {
  const second = locale === "ru" ? "uz" : "ru";
  const collator = new Intl.Collator(htmlLang[locale]);
  return dishes
    .map((d) => {
      const name = localized(d, "name", locale);
      const alt = localized(d, "name", second);
      const names = Object.entries(d)
        .filter(([key, value]) => key.startsWith("name_") && typeof value === "string")
        .map(([, value]) => value as string);
      return {
        id: d.id,
        name,
        alt: alt && foldSearchText(alt) !== foldSearchText(name) ? alt : "",
        search: foldSearchText([name, ...names].join(" ")),
        kcal: Number(d.kcal_100),
        protein: Number(d.protein_100),
        fat: Number(d.fat_100),
        carbs: Number(d.carbs_100),
        weight: d.default_weight_g,
        active: d.active && !d.archived_at,
        days: [...(daysOfDish.get(d.id) ?? [])].sort((a, b) => a - b),
      };
    })
    .sort((a, b) => collator.compare(a.name, b.name));
}
