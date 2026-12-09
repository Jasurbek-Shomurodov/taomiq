import {
  Amphora,
  Apple,
  Banana,
  Bean,
  Beef,
  Candy,
  Carrot,
  Cherry,
  Citrus,
  Coffee,
  Cookie,
  Croissant,
  Droplet,
  Droplets,
  Drumstick,
  Egg,
  Fish,
  Flame,
  GlassWater,
  Grape,
  IceCreamBowl,
  Leaf,
  LeafyGreen,
  Milk,
  Nut,
  Package,
  Salad,
  ShoppingBag,
  ShoppingBasket,
  Shrimp,
  Tag,
  Utensils,
  Wheat,
  type LucideIcon,
} from "lucide-react";
import { createElement } from "react";
import type { Locale } from "@/i18n/config";

/*
 * The ingredient icon set (docs/plans/ingredient-catalogue-program-cards.md, decision 4): brand line icons from
 * lucide-react, never emoji. A category has one of these keys; an ingredient may have its own, else it shows its
 * category's. Shared by the back office (list, icon picker) and, later, the public site.
 *
 * The keys are stored in the database: migration 0034_ingredient_catalogue.sql holds the same list, in the same
 * order, in the checks ingredient_categories_icon_key and ingredients_icon_key. e2e/ingredient-icons.spec.ts fails
 * when the two drift. A new key needs a migration that widens both checks.
 */
export const INGREDIENT_ICON_KEYS = [
  "poultry",
  "meat",
  "fish",
  "seafood",
  "egg",
  "milk",
  "yogurt",
  "vegetable",
  "greens",
  "salad",
  "herb",
  "apple",
  "banana",
  "berry",
  "citrus",
  "grape",
  "grain",
  "legume",
  "nut",
  "bread",
  "oil",
  "sauce",
  "drop",
  "water",
  "spice",
  "sweet",
  "cookie",
  "coffee",
  "package",
  "label",
  "bag",
  "utensils",
  "basket",
] as const;

export type IngredientIconKey = (typeof INGREDIENT_ICON_KEYS)[number];

/** A category's icon until one is chosen (the column's default in 0034). */
export const DEFAULT_CATEGORY_ICON: IngredientIconKey = "package";

/**
 * The tint of the round icon chip: fresh produce (the success tint), proteins (the warm tint), everything else
 * (neutral). Colour is decoration here; the name always says what the product is.
 */
export type IngredientIconTone = "produce" | "protein" | "neutral";

type IconInfo = { icon: LucideIcon; tone: IngredientIconTone; label: Record<Locale, string> };

const ICONS: Record<IngredientIconKey, IconInfo> = {
  poultry: { icon: Drumstick, tone: "protein", label: { ru: "Птица", uz: "Parranda", uzc: "Парранда" } },
  meat: { icon: Beef, tone: "protein", label: { ru: "Мясо", uz: "Goʻsht", uzc: "Гўшт" } },
  fish: { icon: Fish, tone: "protein", label: { ru: "Рыба", uz: "Baliq", uzc: "Балиқ" } },
  seafood: { icon: Shrimp, tone: "protein", label: { ru: "Морепродукты", uz: "Dengiz mahsulotlari", uzc: "Денгиз маҳсулотлари" } },
  egg: { icon: Egg, tone: "protein", label: { ru: "Яйца", uz: "Tuxum", uzc: "Тухум" } },
  milk: { icon: Milk, tone: "protein", label: { ru: "Молочное", uz: "Sut mahsulotlari", uzc: "Сут маҳсулотлари" } },
  yogurt: { icon: IceCreamBowl, tone: "protein", label: { ru: "Йогурт и творог", uz: "Yogurt va tvorog", uzc: "Йогурт ва творог" } },
  vegetable: { icon: Carrot, tone: "produce", label: { ru: "Овощи", uz: "Sabzavotlar", uzc: "Сабзавотлар" } },
  greens: { icon: LeafyGreen, tone: "produce", label: { ru: "Листовые овощи", uz: "Bargli sabzavotlar", uzc: "Баргли сабзавотлар" } },
  salad: { icon: Salad, tone: "produce", label: { ru: "Салат", uz: "Salat", uzc: "Салат" } },
  herb: { icon: Leaf, tone: "produce", label: { ru: "Зелень", uz: "Koʻkatlar", uzc: "Кўкатлар" } },
  apple: { icon: Apple, tone: "produce", label: { ru: "Фрукты", uz: "Mevalar", uzc: "Мевалар" } },
  banana: { icon: Banana, tone: "produce", label: { ru: "Банан", uz: "Banan", uzc: "Банан" } },
  berry: { icon: Cherry, tone: "produce", label: { ru: "Ягоды", uz: "Rezavorlar", uzc: "Резаворлар" } },
  citrus: { icon: Citrus, tone: "produce", label: { ru: "Цитрусы", uz: "Sitrus mevalar", uzc: "Ситрус мевалар" } },
  grape: { icon: Grape, tone: "produce", label: { ru: "Виноград", uz: "Uzum", uzc: "Узум" } },
  grain: { icon: Wheat, tone: "neutral", label: { ru: "Крупы и мука", uz: "Yorma va un", uzc: "Ёрма ва ун" } },
  legume: { icon: Bean, tone: "neutral", label: { ru: "Бобовые", uz: "Dukkaklilar", uzc: "Дуккаклилар" } },
  nut: { icon: Nut, tone: "neutral", label: { ru: "Орехи и семена", uz: "Yongʻoq va urugʻlar", uzc: "Ёнғоқ ва уруғлар" } },
  bread: { icon: Croissant, tone: "neutral", label: { ru: "Хлеб и выпечка", uz: "Non va pishiriqlar", uzc: "Нон ва пишириқлар" } },
  oil: { icon: Amphora, tone: "neutral", label: { ru: "Масло", uz: "Yogʻ", uzc: "Ёғ" } },
  sauce: { icon: Droplets, tone: "neutral", label: { ru: "Соусы", uz: "Souslar", uzc: "Соуслар" } },
  drop: { icon: Droplet, tone: "neutral", label: { ru: "Жидкости", uz: "Suyuqliklar", uzc: "Суюқликлар" } },
  water: { icon: GlassWater, tone: "neutral", label: { ru: "Вода", uz: "Suv", uzc: "Сув" } },
  spice: { icon: Flame, tone: "neutral", label: { ru: "Специи", uz: "Ziravorlar", uzc: "Зираворлар" } },
  sweet: { icon: Candy, tone: "neutral", label: { ru: "Сладкое", uz: "Shirinliklar", uzc: "Ширинликлар" } },
  cookie: { icon: Cookie, tone: "neutral", label: { ru: "Шоколад и печенье", uz: "Shokolad va pechenye", uzc: "Шоколад ва печенье" } },
  coffee: { icon: Coffee, tone: "neutral", label: { ru: "Кофе и какао", uz: "Qahva va kakao", uzc: "Қаҳва ва какао" } },
  package: { icon: Package, tone: "neutral", label: { ru: "Упаковка", uz: "Qadoq", uzc: "Қадоқ" } },
  label: { icon: Tag, tone: "neutral", label: { ru: "Этикетки", uz: "Yorliqlar", uzc: "Ёрлиқлар" } },
  bag: { icon: ShoppingBag, tone: "neutral", label: { ru: "Пакеты", uz: "Paketlar", uzc: "Пакетлар" } },
  utensils: { icon: Utensils, tone: "neutral", label: { ru: "Приборы", uz: "Vilka va qoshiqlar", uzc: "Вилка ва қошиқлар" } },
  basket: { icon: ShoppingBasket, tone: "neutral", label: { ru: "Прочее", uz: "Boshqa", uzc: "Бошқа" } },
};

export function isIngredientIconKey(value: unknown): value is IngredientIconKey {
  return typeof value === "string" && (INGREDIENT_ICON_KEYS as readonly string[]).includes(value);
}

/** The key as stored, or the fallback for anything unknown (a row written before a key was renamed). */
export function iconKeyOr(value: unknown, fallback: IngredientIconKey): IngredientIconKey {
  return isIngredientIconKey(value) ? value : fallback;
}

/** What an ingredient shows: its own icon, else its category's. */
export function ingredientIconKey(own: string | null, categoryIcon: string | null): IngredientIconKey {
  return isIngredientIconKey(own) ? own : iconKeyOr(categoryIcon, DEFAULT_CATEGORY_ICON);
}

export function ingredientIcon(key: IngredientIconKey): LucideIcon {
  return ICONS[key].icon;
}

/** The icon of a key, decorative (aria-hidden): the name beside it says what it is. */
export function IngredientIcon({ icon, className }: { icon: IngredientIconKey; className?: string }) {
  return createElement(ICONS[icon].icon, { className, "aria-hidden": true });
}

export function ingredientIconTone(key: IngredientIconKey): IngredientIconTone {
  return ICONS[key].tone;
}

export function ingredientIconLabel(key: IngredientIconKey, locale: Locale): string {
  return ICONS[key].label[locale];
}
