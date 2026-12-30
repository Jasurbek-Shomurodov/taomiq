import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getAdminDictionary } from "@/i18n/admin";
import { htmlLang } from "@/i18n/config";
import { requireOwner, requireStaff } from "@/lib/admin/auth";
import { worstFirst } from "@/lib/admin/nutrition-check";
import { loadNutritionCheck, type NutritionCheck } from "@/lib/admin/nutrition-check-queries";
import { localized } from "@/lib/data/localized";
import { Notice } from "../../kit/Notice";
import { PageIntro } from "../../kit/PageIntro";
import { PageSkeleton } from "../../kit/Skeleton";
import { NutritionCheckList } from "./NutritionCheckList";

export async function generateMetadata(): Promise<Metadata> {
  const { staff } = await requireStaff();
  return { title: getAdminDictionary(staff.locale).nutritionCheck.title };
}

/**
 * Dishes → Nutrition check (docs/plans/review-high-fixes.md, slice 8; the owner only): the dishes and level copies whose
 * typed kcal, protein, fat and carbs are not what their tech card gives, worst first, with a switch to the card's
 * numbers for one dish or for all shown. Nothing is switched until the owner presses it: the cards are checked first
 * (each name opens its card).
 */
export default async function NutritionCheckPage() {
  const { supabase, staff } = await requireOwner();
  const { locale } = staff;
  const t = getAdminDictionary(locale);
  const tn = t.nutritionCheck;

  let check: NutritionCheck | null = null;
  try {
    check = await loadNutritionCheck(supabase);
  } catch (error) {
    console.error("nutrition check: load failed", error instanceof Error ? error.message : error);
  }
  if (!check) {
    return (
      <div className="adm-page">
        <Notice tone="negative" retry={{ href: "/nutrition-check", label: t.common.retry }}>
          {tn.loadFailed}
        </Notice>
      </div>
    );
  }

  const collator = new Intl.Collator(htmlLang[locale], { numeric: true });
  const name = (diff: NutritionCheck["diffs"][number]) => `${localized(diff, "name", locale)} ${diff.level ?? ""}`;
  const diffs = check.diffs.sort((a, b) => worstFirst(a, b) || collator.compare(name(a), name(b)));

  return (
    <div className="adm-page">
      <PageIntro>{tn.lead}</PageIntro>
      {check.unknown > 0 && (
        <Notice tone="info">
          {tn.unknown(check.unknown)}{" "}
          <Link href="/tech-cards" className="font-semibold underline underline-offset-4">
            {tn.toCards}
          </Link>
        </Notice>
      )}
      <Suspense fallback={<PageSkeleton layout="table" />}>
        <NutritionCheckList diffs={diffs} locale={locale} />
      </Suspense>
    </div>
  );
}
