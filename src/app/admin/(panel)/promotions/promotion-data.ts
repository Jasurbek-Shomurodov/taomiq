import { cache } from "react";
import { requireOwner } from "@/lib/admin/auth";
import { getPromotion } from "@/lib/admin/promotion-queries";
import { listDurations, listPrograms } from "@/lib/admin/queries";
import type { Promotion } from "@/lib/data/promotions";
import type { Duration, Program } from "@/lib/data/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PromotionData =
  | { status: "ok"; promotion: Promotion | null; durations: Duration[]; programs: Program[] }
  | { status: "notFound" }
  | { status: "failed" };

/**
 * What the promotion form needs for `/promotions/new` (no promotion) or `/promotions/<id>` (owner only): the
 * promotion, the order lengths and the programs. Shared by the full page ([id]/page.tsx) and its dialog
 * (@modal/(.)[id]), and memoised per request, so the dialog's title and its form read the database once.
 */
export const loadPromotion = cache(async (id: string): Promise<PromotionData> => {
  const { supabase } = await requireOwner();
  if (id !== "new" && !UUID_RE.test(id)) return { status: "notFound" };
  try {
    const [promotion, durations, programs] = await Promise.all([
      id === "new" ? null : getPromotion(supabase, id),
      listDurations(supabase),
      listPrograms(supabase),
    ]);
    if (id !== "new" && !promotion) return { status: "notFound" };
    return { status: "ok", promotion, durations, programs };
  } catch (error) {
    console.error("promotion load failed", error instanceof Error ? error.message : error);
    return { status: "failed" };
  }
});
