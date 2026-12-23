import { Banknote, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { getAdminDictionary } from "@/i18n/admin";
import { formatSum, htmlLang, numberLang, locales } from "@/i18n/config";
import { requireStaff, requireStockAccess } from "@/lib/admin/auth";
import { foldSearchText } from "@/lib/admin/dish-status";
import {
  countedInPieces,
  hasNutrition,
  isIngredientStatus,
  nutritionBasis,
  type Ingredient,
  type IngredientCategory,
} from "@/lib/admin/ingredients";
import { listCategories, listIngredients } from "@/lib/admin/stock-queries";
import { localized } from "@/lib/data/localized";
import { ingredientIconKey, ingredientIconTone } from "@/lib/ingredient-icons";
import { Notice } from "../../kit/Notice";
import { PageIntro } from "../../kit/PageIntro";
import { TopBarActions } from "../../shell/TopBarSlot";
import { CategoriesPanel, type CategoryRow } from "./CategoriesPanel";
import { IngredientsBrowser, type IngredientGroup, type IngredientListItem, type MissingFilter } from "./IngredientsBrowser";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).ingredients.title };
}

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/**
 * Ingredients (owners and managers; docs/plans/zarkebab-feature-port.md, slice 6): the catalogue the purchases pick
 * from. Loaded whole (a kitchen buys a few hundred things) and filtered in the browser: `?q=` searches the names in
 * any language, `?category=`, `?status=active|archived`, `?nutrition=missing` and `?price=missing` filter. Each row
 * shows the ingredient's nutrition per 100 g or says that it has none yet (docs/plans/nutrition-from-tech-cards.md,
 * slice 1); the list is grouped by category with icons, and "Enter prices" opens the price sheet
 * (docs/plans/ingredient-catalogue-program-cards.md, slice 2). The owner also sees the categories underneath.
 */
export default async function IngredientsPage({ searchParams }: PageProps<"/admin/ingredients">) {
  const { supabase, staff } = await requireStockAccess();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const ti = t.ingredients;
  const params = await searchParams;
  const statusParam = one(params.status);

  let ingredients: Ingredient[] | null = null;
  let categories: IngredientCategory[] | null = null;
  const [ingredientsResult, categoriesResult] = await Promise.allSettled([
    listIngredients(supabase),
    listCategories(supabase),
  ]);
  if (ingredientsResult.status === "fulfilled") ingredients = ingredientsResult.value;
  else console.error("ingredients list failed", errorText(ingredientsResult.reason));
  if (categoriesResult.status === "fulfilled") categories = categoriesResult.value;
  else console.error("ingredient categories failed", errorText(categoriesResult.reason));

  const addLink = (
    <>
      <Link href="/ingredients/prices" title={ti.enterPrices} className="adm-btn adm-btn-outline">
        <Banknote aria-hidden="true" />
        <span className="adm-bar-label">{ti.enterPrices}</span>
      </Link>
      <Link href="/ingredients/new" title={ti.add} className="adm-btn adm-btn-primary">
        <Plus aria-hidden="true" />
        <span className="adm-bar-label">{ti.add}</span>
      </Link>
    </>
  );

  if (!ingredients || !categories) {
    return (
      <div className="adm-page">
        <TopBarActions>{addLink}</TopBarActions>
        <Notice tone="negative" retry={{ href: "/ingredients", label: t.common.retry }}>
          {ti.loadFailed}
        </Notice>
      </div>
    );
  }

  const categoryName = new Map(categories.map((c) => [c.id, localized(c, "name", locale)]));
  const categoryIcon = new Map(categories.map((c) => [c.id, c.icon]));
  const collator = new Intl.Collator(htmlLang[locale]);
  // One decimal at most, as the columns hold it, written the reader's way ("3,6").
  const decimal = new Intl.NumberFormat(numberLang[locale], { maximumFractionDigits: 1 });
  const items: IngredientListItem[] = ingredients
    .map((ingredient) => ({
      id: ingredient.id,
      icon: ingredientIconKey(ingredient.icon, categoryIcon.get(ingredient.category_id) ?? null),
      title: localized(ingredient, "name", locale),
      subtitle: locale === "ru" ? ingredient.name_uz : ingredient.name_ru,
      search: foldSearchText(locales.map((l) => localized(ingredient, "name", l)).join(" ")),
      categoryId: ingredient.category_id,
      iconTone: ingredientIconTone(ingredientIconKey(ingredient.icon, categoryIcon.get(ingredient.category_id) ?? null)),
      onSite: ingredient.show_on_site,
      unit: ti.units[ingredient.unit],
      price:
        ingredient.usual_price === null
          ? null
          : ti.priceText(`${formatSum(ingredient.usual_price)} ${t.common.currency}`, ti.units[ingredient.unit]),
      pieces: ingredient.pieces_per_unit,
      nutrition: hasNutrition(ingredient)
        ? {
            kcal: `${decimal.format(ingredient.kcal_100 ?? 0)} ${t.common.kcal}`,
            macros: [
              `${t.common.p} ${decimal.format(ingredient.protein_100 ?? 0)}`,
              `${t.common.f} ${decimal.format(ingredient.fat_100 ?? 0)}`,
              `${t.common.c} ${decimal.format(ingredient.carbs_100 ?? 0)}`,
            ].join(" · "),
            perMl: nutritionBasis(ingredient.unit) === "ml",
          }
        : null,
      pieceWeight:
        countedInPieces(ingredient.unit) && ingredient.piece_weight_g !== null
          ? ti.nutrition.pieceWeightText(decimal.format(ingredient.piece_weight_g))
          : null,
      needsPieceWeight:
        countedInPieces(ingredient.unit) && hasNutrition(ingredient) && ingredient.piece_weight_g === null,
      archived: ingredient.archived_at !== null,
    }))
    .sort((a, b) => collator.compare(a.title, b.title));

  const usedBy = new Map<string, number>();
  for (const ingredient of ingredients) {
    if (ingredient.archived_at === null) {
      usedBy.set(ingredient.category_id, (usedBy.get(ingredient.category_id) ?? 0) + 1);
    }
  }
  const categoryRows: CategoryRow[] = categories.map((c) => ({ ...c, used: usedBy.get(c.id) ?? 0 }));
  const groups: IngredientGroup[] = categories.map((c) => ({
    id: c.id,
    name: categoryName.get(c.id) ?? c.name_ru,
    icon: c.icon,
    iconTone: ingredientIconTone(c.icon),
  }));
  const missing: MissingFilter =
    one(params.nutrition) === "missing" ? "nutrition" : one(params.price) === "missing" ? "price" : "";

  // "Enter prices" and "Add ingredient" are the toolbar's, at its right end (IngredientsBrowser).
  return (
    <div className="adm-page">
      <PageIntro>{ti.lead}</PageIntro>
      <IngredientsBrowser
        items={items}
        groups={groups}
        initial={{
          q: one(params.q).slice(0, 80),
          category: categoryName.has(one(params.category)) ? one(params.category) : "",
          status: isIngredientStatus(statusParam) ? statusParam : "active",
          missing,
        }}
        locale={locale}
      />
      {staff.role === "owner" && <CategoriesPanel categories={categoryRows} locale={locale} />}
    </div>
  );
}

function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}
