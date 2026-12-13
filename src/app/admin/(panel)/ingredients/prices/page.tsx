import type { Metadata } from "next";
import { getAdminDictionary } from "@/i18n/admin";
import { htmlLang } from "@/i18n/config";
import { requireStaff, requireStockAccess } from "@/lib/admin/auth";
import type { Ingredient, IngredientCategory } from "@/lib/admin/ingredients";
import { listCategories, listIngredients, loadPriceLastChanged } from "@/lib/admin/stock-queries";
import { localized } from "@/lib/data/localized";
import { ingredientIconKey, ingredientIconTone } from "@/lib/ingredient-icons";
import { Notice } from "../../../kit/Notice";
import { PageIntro } from "../../../kit/PageIntro";
import { TopBarBack, TopBarTitle } from "../../../shell/TopBarSlot";
import { PriceSheet, type PriceGroup, type PriceRow } from "./PriceSheet";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).ingredients.prices.title };
}

/**
 * The price sheet (owners and managers; docs/plans/ingredient-catalogue-program-cards.md, slice 2): every ingredient in
 * use, grouped by category, with one field for its usual price per purchase unit, so a hundred prices are typed in one
 * sitting and saved together. `?price=missing` opens it on the ingredients without a price. Archived ingredients are
 * not listed (their price is changed in their own form). Each row says when its price last changed (migration 0037).
 */
export default async function PricesPage({ searchParams }: PageProps<"/admin/ingredients/prices">) {
  const { supabase, staff } = await requireStockAccess();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const ti = t.ingredients;
  const params = await searchParams;
  const priceParam = Array.isArray(params.price) ? params.price[0] : params.price;

  // When each price last changed (migration 0037): a failed read only leaves the dates out.
  const lastChangedLoad = loadPriceLastChanged(supabase).catch((error: unknown) => {
    console.error("price last-changed load failed", error instanceof Error ? error.message : error);
    return new Map<string, string>();
  });
  let ingredients: Ingredient[] | null = null;
  let categories: IngredientCategory[] | null = null;
  try {
    [ingredients, categories] = await Promise.all([listIngredients(supabase), listCategories(supabase)]);
  } catch (error) {
    console.error("price sheet load failed", error instanceof Error ? error.message : error);
  }
  const lastChanged = await lastChangedLoad;

  const chrome = (
    <>
      <TopBarBack href="/ingredients" label={ti.back} />
      <TopBarTitle>{ti.prices.title}</TopBarTitle>
    </>
  );

  if (!ingredients || !categories) {
    return (
      <div className="adm-page adm-page-form">
        {chrome}
        <Notice tone="negative" retry={{ href: "/ingredients/prices", label: t.common.retry }}>
          {ti.loadFailed}
        </Notice>
      </div>
    );
  }

  const collator = new Intl.Collator(htmlLang[locale]);
  const categoryIcon = new Map(categories.map((c) => [c.id, c.icon]));
  const rows: PriceRow[] = ingredients
    .filter((ingredient) => ingredient.archived_at === null)
    .map((ingredient) => {
      const icon = ingredientIconKey(ingredient.icon, categoryIcon.get(ingredient.category_id) ?? null);
      return {
        id: ingredient.id,
        title: localized(ingredient, "name", locale),
        subtitle: locale === "ru" ? ingredient.name_uz : ingredient.name_ru,
        categoryId: ingredient.category_id,
        icon,
        iconTone: ingredientIconTone(icon),
        unit: ti.units[ingredient.unit],
        price: ingredient.usual_price,
        changedAt: lastChanged.get(ingredient.id) ?? null,
      };
    })
    .sort((a, b) => collator.compare(a.title, b.title));
  const groups: PriceGroup[] = categories.map((c) => ({
    id: c.id,
    name: localized(c, "name", locale),
    icon: c.icon,
    iconTone: ingredientIconTone(c.icon),
  }));

  return (
    <div className="adm-page adm-page-form">
      {chrome}
      <PageIntro>{ti.prices.lead}</PageIntro>
      <PriceSheet rows={rows} groups={groups} initialMissing={priceParam === "missing"} locale={locale} />
    </div>
  );
}
