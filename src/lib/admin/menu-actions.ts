"use server";

import { updateTag } from "next/cache";
import { getAdminDictionary } from "@/i18n/admin";
import { CATALOG_TAG } from "@/lib/data/catalog";
import { CYCLE_DAYS, SLOTS, type Slot } from "@/lib/data/types";
import { notifySiteChange } from "@/lib/indexnow/ping";
import { scheduleTelegramDrain } from "@/lib/telegram/drain";
import type { FormState } from "./actions";
import { requireStaff } from "./auth";
import type { BoardRow } from "./menu-board";

/*
 * The menu day board's save (docs/plans/menu-day-board.md, slice 1). Every staff role may write the menu, as before
 * (requireStaff; menu_items' policies check staff). The board sends the calorie levels it shows (`levels`), the day's
 * rows of those levels as the board was loaded (`start`) and as they are now (`rows`).
 *
 * Only the (level, meal) pairs that differ between `start` and `rows` are written: a pair the person did not change is
 * never written or deleted, so a board open for a while does not put back what someone else changed meanwhile. If any
 * changed pair is no longer in the database as it was in `start` (dish and grams; absent on both sides counts as
 * equal), someone else changed it: the whole save is refused and nothing is written.
 *
 * One read of the day, then one upsert of the new or changed rows and one delete of the rows taken off. The two writes
 * are not one transaction (nor is the read before them): a failed delete leaves a removed meal in place, the error is
 * shown, and saving again finishes it. `wrote` tells the board that the database changed, so it reloads its baseline
 * even when the answer is an error.
 */

/** Grams of one portion: whole grams in this range. */
const GRAMS_MIN = 1;
const GRAMS_MAX = 2000;
/** More levels than any real menu has; a guard against a nonsense request. */
const LEVELS_MAX = 60;
const ID_MAX = 64;

const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= ID_MAX;

export type BoardSaveState = FormState & { wrote?: boolean };

type Pair = { dish_id: string; weight_g: number };
const samePair = (a: Pair | undefined, b: Pair | undefined) =>
  a === undefined || b === undefined ? a === b : a.dish_id === b.dish_id && a.weight_g === b.weight_g;
const pairKey = (row: { variant_id: string; slot: string }) => `${row.variant_id}|${row.slot}`;

export async function saveMenuBoardDay(day: number, levels: string[], start: BoardRow[], rows: BoardRow[]): Promise<BoardSaveState> {
  const { supabase, staff } = await requireStaff();
  const t = getAdminDictionary(staff.locale);
  const m = t.menu;
  if (!Number.isInteger(day) || day < 1 || day > CYCLE_DAYS) return { error: m.invalidDay };
  if (!Array.isArray(levels) || levels.length === 0 || levels.length > LEVELS_MAX || !levels.every(isId)) {
    return { error: m.variantNotFound };
  }
  const levelSet = new Set(levels);
  if (levelSet.size !== levels.length) return { error: m.variantNotFound };

  /** Checks a list of rows; `strict` also checks the grams range (the starting rows are what the database held). */
  function check(list: unknown, strict: boolean): { error: string } | Map<string, BoardRow> {
    if (!Array.isArray(list) || list.length > levels.length * SLOTS.length) return { error: m.duplicateMeal };
    const byPair = new Map<string, BoardRow>();
    for (const row of list as BoardRow[]) {
      if (!row || !isId(row.variant_id) || !levelSet.has(row.variant_id)) return { error: m.variantNotFound };
      if (!(SLOTS as readonly string[]).includes(row.slot)) return { error: m.invalidSlot };
      if (!isId(row.dish_id)) return { error: m.dishMissing };
      if (!Number.isInteger(row.weight_g) || (strict && (row.weight_g < GRAMS_MIN || row.weight_g > GRAMS_MAX))) {
        return { error: m.weightRange(GRAMS_MIN, GRAMS_MAX) };
      }
      const key = pairKey(row);
      if (byPair.has(key)) return { error: m.duplicateMeal };
      byPair.set(key, row);
    }
    return byPair;
  }
  const next = check(rows, true);
  if (!(next instanceof Map)) return next;
  const before = check(start, false);
  if (!(before instanceof Map)) return before;

  // The pairs the person changed on the board.
  const changedKeys = [...new Set([...before.keys(), ...next.keys()])].filter((key) => !samePair(before.get(key), next.get(key)));
  if (changedKeys.length === 0) return { ok: m.daySaved(day) };

  const [variants, current] = await Promise.all([
    supabase.from("program_variants").select("id").in("id", levels),
    supabase
      .from("menu_items")
      .select("id, variant_id, slot, dish_id, weight_g")
      .eq("cycle_day", day)
      .in("variant_id", levels),
  ]);
  if (variants.error) {
    console.error("menu board: levels read failed", variants.error.code);
    return { error: t.common.saveFailed(variants.error.message) };
  }
  if ((variants.data ?? []).length !== levels.length) return { error: m.variantNotFound };
  if (current.error) {
    console.error("menu board: day read failed", current.error.code);
    return { error: t.common.saveFailed(current.error.message) };
  }

  type Saved = { id: string; variant_id: string; slot: Slot; dish_id: string; weight_g: number };
  const saved = new Map((current.data as Saved[]).map((row) => [pairKey(row), row]));
  // Someone else changed a pair this save would write: nothing is written.
  if (changedKeys.some((key) => !samePair(saved.get(key), before.get(key)))) return { error: m.changedElsewhere };

  const upserts = changedKeys.map((key) => next.get(key)).filter((row): row is BoardRow => row !== undefined);
  const gone = changedKeys.filter((key) => !next.has(key)).map((key) => saved.get(key)).filter((row): row is Saved => row !== undefined);
  const touched = new Set([...upserts.map((row) => row.variant_id), ...gone.map((row) => row.variant_id)]);

  let error: string | null = null;
  let wrote = false;
  if (upserts.length > 0) {
    const { error: upsertError } = await supabase.from("menu_items").upsert(
      upserts.map((row) => ({ variant_id: row.variant_id, cycle_day: day, slot: row.slot, dish_id: row.dish_id, weight_g: row.weight_g })),
      { onConflict: "variant_id,cycle_day,slot" },
    );
    if (upsertError) {
      console.error("menu board: upsert failed", upsertError.code);
      // menu_items_check_dish (0023): an archived dish is never put on the menu.
      return { error: upsertError.message.includes("dish_archived") ? t.dishArchive.menuArchived : t.common.saveFailed(upsertError.message) };
    }
    wrote = true;
  }
  if (gone.length > 0) {
    const { error: deleteError } = await supabase.from("menu_items").delete().in("id", gone.map((row) => row.id));
    if (deleteError) {
      console.error("menu board: delete failed", deleteError.code);
      error = t.common.saveFailed(deleteError.message);
    } else {
      wrote = true;
    }
  }

  if (wrote) {
    updateTag(CATALOG_TAG);
    notifySiteChange([...touched].map((variantId) => ({ kind: "menu" as const, variantId })));
    // The owner group's change notices (migration 0042), after the response.
    scheduleTelegramDrain();
  }
  return error ? { error, wrote } : { ok: m.daySaved(day), wrote };
}
