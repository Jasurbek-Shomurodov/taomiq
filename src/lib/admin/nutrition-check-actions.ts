"use server";

import { refresh, updateTag } from "next/cache";
import { getAdminDictionary } from "@/i18n/admin";
import { CATALOG_TAG } from "@/lib/data/catalog";
import { notifySiteChange } from "@/lib/indexnow/ping";
import { scheduleTelegramDrain } from "@/lib/telegram/drain";
import { requireOwner } from "./auth";
import { MACRO_KEYS, sameMacros, type Macros } from "./nutrition";
import type { SeenNutrition } from "./nutrition-check";
import { loadNutritionCheck } from "./nutrition-check-queries";

/** Dishes per write: the ids go in the request's address, and the database works each dish's card out again. */
const WRITE_CHUNK = 50;

const isMacros = (value: unknown): value is Macros =>
  typeof value === "object" && value !== null && MACRO_KEYS.every((key) => Number.isFinite((value as Record<string, unknown>)[key]));

/** What the browser sent is a dish with its two sets of values. */
const isSeen = (value: unknown): value is SeenNutrition => {
  if (typeof value !== "object" || value === null) return false;
  const { id, stored, card } = value as Record<string, unknown>;
  return typeof id === "string" && isMacros(stored) && isMacros(card);
};

/**
 * Switches dishes to "Calculate from the tech card" (docs/plans/review-high-fixes.md, slice 8; the owner only): the same
 * write as the dish form's switch (saveDish), so the database's trigger dishes_nutrition_from_card (migration 0033)
 * stores the card's numbers and keeps them equal from then on. Nothing else of the dish is sent.
 *
 * The page may be old: each dish comes with the values the owner saw, and it is switched only when the check would still
 * list it now (in use, typed by hand, with a card that can be calculated and differs) with those very values, stored and
 * from the card. The rest are left alone and counted in the answer. The values sent are only compared, never written.
 * Writes go in parts; when one fails the earlier ones stay, and the answer says how many were switched.
 */
export async function takeNutritionFromCards(seen: SeenNutrition[]): Promise<{ ok?: string; error?: string }> {
  const { supabase, staff } = await requireOwner();
  const t = getAdminDictionary(staff.locale).nutritionCheck;
  const asked = new Map((Array.isArray(seen) ? seen : []).filter(isSeen).map((dish) => [dish.id, dish]));
  if (asked.size === 0) return { error: t.nothingToSwitch };

  let ids: string[];
  try {
    ids = (await loadNutritionCheck(supabase)).diffs
      .filter((now) => {
        const then = asked.get(now.id);
        return then !== undefined && sameMacros(then.stored, now.stored) && sameMacros(then.card, now.card);
      })
      .map((diff) => diff.id);
  } catch (error) {
    console.error("nutrition check: read before the switch failed", error instanceof Error ? error.message : error);
    return { error: t.switchFailed };
  }

  let switched = 0;
  let failed = false;
  for (let i = 0; i < ids.length; i += WRITE_CHUNK) {
    const { data, error } = await supabase
      .from("dishes")
      .update({ nutrition_from_card: true, updated_at: new Date().toISOString() })
      .in("id", ids.slice(i, i + WRITE_CHUNK))
      .eq("nutrition_from_card", false)
      .select("id");
    if (error) {
      console.error("nutrition check: switch failed", error.code);
      failed = true;
      break;
    }
    switched += data?.length ?? 0;
  }

  if (switched > 0) {
    updateTag(CATALOG_TAG);
    notifySiteChange({ kind: "dish" });
    // The owner group's change notice (migration 0042), after the response.
    scheduleTelegramDrain();
  }
  refresh();
  if (failed) return { error: switched > 0 ? t.switchedPartly(switched, ids.length) : t.switchFailed };
  if (switched === 0) return { error: t.nothingToSwitch };
  return { ok: t.switched(switched, asked.size - switched) };
}
