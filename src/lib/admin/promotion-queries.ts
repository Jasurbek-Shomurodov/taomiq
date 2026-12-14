import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PROMOTION_COLUMNS, parsePromotion, parsePromotions, type Promotion } from "@/lib/data/promotions";

/*
 * Reads of public.promotions (migration 0045) through the signed-in session: every staff member reads every promotion
 * (the back office's order form prices with them); the owner manages them. Each throws on a failed read; the pages turn
 * that into a notice.
 */

/** Every promotion, newest first (a handful of rows). */
export async function listPromotions(supabase: SupabaseClient): Promise<Promotion[]> {
  const { data, error } = await supabase
    .from("promotions")
    .select(PROMOTION_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw new Error(`promotions: ${error.code} ${error.message}`);
  return parsePromotions(data);
}

/** One promotion; null when there is no such row. */
export async function getPromotion(supabase: SupabaseClient, id: string): Promise<Promotion | null> {
  const { data, error } = await supabase.from("promotions").select(PROMOTION_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`promotion: ${error.code} ${error.message}`);
  return data ? parsePromotion(data) : null;
}
