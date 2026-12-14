import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAdminDictionary } from "@/i18n/admin";
import { requireStaff } from "@/lib/admin/auth";
import { readLevelCopyNote, type LevelCopyNote } from "@/lib/admin/level-copies";
import type { DishNutrition } from "@/lib/admin/nutrition";
import { loadDishNutrition } from "@/lib/admin/tech-card-queries";
import { localized } from "@/lib/data/localized";
import type { Dish } from "@/lib/data/types";
import { Notice } from "../../../kit/Notice";
import { TopBarBack, TopBarTitle } from "../../../shell/TopBarSlot";
import { DishForm } from "../DishForm";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).dish.title };
}

/** A dish without a tech card (a new one, or one public.dish_nutrition does not list). */
const NO_CARD: DishNutrition = {
  state: "none",
  lines: 0,
  batchOutputG: null,
  per100: null,
  missingNutrition: 0,
  missingPiece: 0,
  fromCard: false,
  differs: null,
};

/**
 * `/dishes/new` creates a dish; `/dishes/<id>` edits one. A full page: back to the list and Save in the top bar. The
 * dish's tech card nutrition (public.dish_nutrition, 0033) feeds the form's "Calculate from the tech card" switch.
 */
export default async function DishPage({ params }: PageProps<"/admin/dishes/[id]">) {
  const { id } = await params;
  const { supabase, staff } = await requireStaff();
  const t = getAdminDictionary(staff.locale);

  let dish: Dish | null = null;
  // A new dish has no card yet. Null: the card's nutrition could not be read (the form says so and stays usable).
  let card: DishNutrition | null = NO_CARD;
  // A calorie level's recipe copy (migration 0050): which level, and a link to its main dish.
  let copy: LevelCopyNote | null = null;
  if (id !== "new") {
    const [{ data }, nutrition] = await Promise.all([
      supabase.from("dishes").select("*").eq("id", id).maybeSingle(),
      loadDishNutrition(supabase).catch((error: unknown) => {
        console.error("dish: nutrition read failed", error instanceof Error ? error.message : error);
        return null;
      }),
    ]);
    if (!data) notFound();
    dish = data as Dish;
    card = nutrition === null ? null : (nutrition.get(dish.id) ?? NO_CARD);
    copy = await readLevelCopyNote(supabase, dish);
  }

  return (
    <div className="adm-page adm-page-form">
      <TopBarBack href="/dishes" label={t.dish.back} />
      <TopBarTitle>
        <span className="adm-truncate">{dish ? localized(dish, "name", staff.locale) : t.dish.newTitle}</span>
      </TopBarTitle>
      {copy ? (
        <Notice tone="info">
          {t.dish.levelCopy(copy.level)}{" "}
          <Link href={`/dishes/${copy.mainId}`} className="font-semibold underline underline-offset-4">
            {t.dish.toMainDish}
          </Link>
        </Notice>
      ) : (
        dish?.code && <p className="adm-caption">{t.dish.kitchenCode(dish.code)}</p>
      )}
      {/* The editor: panels (names, nutrition, photo, visibility), Save in the top bar, delete underneath. */}
      <DishForm dish={dish} card={card} locale={staff.locale} />
    </div>
  );
}
