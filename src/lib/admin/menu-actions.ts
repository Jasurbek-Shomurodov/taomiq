"use server";

import { updateTag } from "next/cache";
import { getAdminDictionary } from "@/i18n/admin";
import { CATALOG_TAG } from "@/lib/data/catalog";
import { MAX_CYCLE_DAYS, SLOTS, type Slot } from "@/lib/data/types";
import { notifySiteChange } from "@/lib/indexnow/ping";
import { scheduleTelegramDrain } from "@/lib/telegram/drain";
import type { FormState } from "./actions";
import { requireStaff } from "./auth";
import { servedSlots, type BoardRow, type BoardSkip } from "./menu-board";
import { readMenuCycle } from "./queries";

/*
 * The menu day board's save (docs/plans/menu-day-board.md, slice 1). Every staff role may write the menu, as before
 * (requireStaff; menu_items' policies check staff). The board sends the calorie levels it shows (`levels`), the day's
 * rows of those levels as the board was loaded (`start`) and as they are now (`rows`), and the same for the day's skips
 * (`startSkips`, `skips`: menu_skips of migration 0046, the per-level tick of calorie-levels slice 3; staff write them,
 * as menu_items).
 *
 * Only the (level, meal) pairs that differ between `start` and `rows` are written: a pair the person did not change is
 * never written or deleted, so a board open for a while does not put back what someone else changed meanwhile. If any
 * changed pair is no longer in the database as it was in `start` (dish and grams; absent on both sides counts as
 * equal), someone else changed it: the whole save is refused and nothing is written. Only a pair that already is as this
 * save would write it (the same dish, grams and no skip) is no conflict: the board swaps an old main-dish row to its
 * level's copy in every save (levelRows), so another person's save may have written that same row first. Skips go the same way: only the
 * (level, meal) skips added or removed on the board are written, and only if each is still as it was in `startSkips`.
 *
 * A calorie level that has its own recipe copy of a dish (migration 0050; switched on, not archived) never gets the main
 * dish: the board already sends the copy (also for an old saved row on the main dish, levelRows), and a row that still
 * names the main dish (a board loaded before the copy was there, an undo) is written with the level's copy at the copy's
 * own portion: the grams sent were the main dish's. `rows` in the answer are the day's rows with those swaps, for the
 * board's Undo to compare with. The database refuses another level's copy (dish_wrong_level).
 *
 * One read of the day (rows, skips and copies), then one upsert of the new or changed rows, one delete of the rows taken off,
 * one insert of the new skips (after that delete: the database refuses a skip where a dish still is) and one delete of
 * the skips taken off. The writes are not one transaction (nor is the read
 * before them): a failed write leaves part of the day as it was, the error is shown, and saving again finishes it. `wrote` tells the board that the database changed, so it reloads its baseline
 * even when the answer is an error.
 */

/** Grams of one portion: whole grams in this range. */
const GRAMS_MIN = 1;
const GRAMS_MAX = 2000;
/** More levels than any real menu has; a guard against a nonsense request. */
const LEVELS_MAX = 60;
const ID_MAX = 64;

const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= ID_MAX;

/** `rows`: after a save, the levels' rows as they are now in the database (what was sent, with the swaps to level copies). */
export type BoardSaveState = FormState & { wrote?: boolean; rows?: BoardRow[] };

type Pair = { dish_id: string; weight_g: number };
const samePair = (a: Pair | undefined, b: Pair | undefined) =>
  a === undefined || b === undefined ? a === b : a.dish_id === b.dish_id && a.weight_g === b.weight_g;
const pairKey = (row: { variant_id: string; slot: string }) => `${row.variant_id}|${row.slot}`;

export async function saveMenuBoardDay(
  day: number,
  levels: string[],
  start: BoardRow[],
  rows: BoardRow[],
  startSkips: BoardSkip[] = [],
  skips: BoardSkip[] = [],
): Promise<BoardSaveState> {
  const { supabase, staff } = await requireStaff();
  const t = getAdminDictionary(staff.locale);
  const m = t.menu;
  // 1..MAX_CYCLE_DAYS here; the cycle's own length (settings.cycle_days) is checked with the day's read below.
  if (!Number.isInteger(day) || day < 1 || day > MAX_CYCLE_DAYS) return { error: m.invalidDay };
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

  /** Checks a list of skips: levels of the board, meals, no pair twice. */
  function checkSkips(list: unknown): { error: string } | Set<string> {
    if (!Array.isArray(list) || list.length > levels.length * SLOTS.length) return { error: m.duplicateMeal };
    const keys = new Set<string>();
    for (const skip of list as BoardSkip[]) {
      if (!skip || !isId(skip.variant_id) || !levelSet.has(skip.variant_id)) return { error: m.variantNotFound };
      if (!(SLOTS as readonly string[]).includes(skip.slot)) return { error: m.invalidSlot };
      const key = pairKey(skip);
      if (keys.has(key)) return { error: m.duplicateMeal };
      keys.add(key);
    }
    return keys;
  }
  const split = (key: string) => {
    const at = key.lastIndexOf("|");
    return { variant_id: key.slice(0, at), cycle_day: day, slot: key.slice(at + 1) as Slot };
  };
  const nextSkips = checkSkips(skips);
  if (!(nextSkips instanceof Set)) return nextSkips;
  const beforeSkips = checkSkips(startSkips);
  if (!(beforeSkips instanceof Set)) return beforeSkips;

  // A level's meal is a dish or a skip, never both.
  if ([...nextSkips].some((key) => next.has(key)) || [...beforeSkips].some((key) => before.has(key))) return { error: m.duplicateMeal };

  // The pairs the person changed on the board.
  const changedKeys = [...new Set([...before.keys(), ...next.keys()])].filter((key) => !samePair(before.get(key), next.get(key)));
  const changedSkips = [...new Set([...beforeSkips, ...nextSkips])].filter((key) => beforeSkips.has(key) !== nextSkips.has(key));
  if (changedKeys.length === 0 && changedSkips.length === 0) return { ok: m.daySaved(day) };

  const placed = changedKeys.map((key) => next.get(key)).filter((row): row is BoardRow => row !== undefined);
  const [cycle, variants, current, currentSkips, copies] = await Promise.all([
    // A day past the cycle's length (shortened since the board loaded) is kept, not edited: the board no longer shows it.
    readMenuCycle(supabase).catch((error: unknown) => {
      console.error("menu board: cycle read failed", error instanceof Error ? error.message : error);
      return null;
    }),
    // An archived level (migration 0046) is not on the board: a board loaded before it was archived cannot write it.
    supabase.from("program_variants").select("id, meals_per_day").in("id", levels).is("archived_at", null),
    supabase
      .from("menu_items")
      .select("id, variant_id, slot, dish_id, weight_g")
      .eq("cycle_day", day)
      .in("variant_id", levels),
    supabase.from("menu_skips").select("variant_id, slot").eq("cycle_day", day).in("variant_id", levels),
    // The levels' own recipe copies of the dishes this save places.
    placed.length > 0
      ? supabase
          .from("dishes")
          .select("id, base_dish_id, level_variant_id, default_weight_g")
          .in("base_dish_id", [...new Set(placed.map((row) => row.dish_id))])
          .in("level_variant_id", [...new Set(placed.map((row) => row.variant_id))])
          .eq("active", true)
          .is("archived_at", null)
      : { data: [], error: null },
  ]);
  if (!cycle) return { error: m.cycleReadFailed };
  if (day > cycle.days) return { error: m.dayOutsideCycle(day, cycle.days) };
  if (variants.error) {
    console.error("menu board: levels read failed", variants.error.code);
    return { error: t.common.saveFailed(variants.error.message) };
  }
  if ((variants.data ?? []).length !== levels.length) return { error: m.variantNotFound };
  // A skip is only for a meal the level's count serves now (the meals per day may have changed since the board loaded).
  const mealsOf = new Map((variants.data as { id: string; meals_per_day: number }[]).map((v) => [v.id, v.meals_per_day]));
  if (changedSkips.some((key) => nextSkips.has(key) && !servedSlots(mealsOf.get(split(key).variant_id) ?? 0).includes(split(key).slot))) {
    return { error: m.invalidSlot };
  }
  if (current.error) {
    console.error("menu board: day read failed", current.error.code);
    return { error: t.common.saveFailed(current.error.message) };
  }

  if (currentSkips.error) {
    console.error("menu board: skips read failed", currentSkips.error.code);
    return { error: t.common.saveFailed(currentSkips.error.message) };
  }

  if (copies.error) {
    console.error("menu board: level copies read failed", copies.error.code);
    return { error: t.common.saveFailed(copies.error.message) };
  }
  type Copy = { id: string; base_dish_id: string; level_variant_id: string; default_weight_g: number | string };
  const copyOf = new Map((copies.data as Copy[]).map((copy) => [`${copy.base_dish_id}|${copy.level_variant_id}`, copy]));

  type Saved = { id: string; variant_id: string; slot: Slot; dish_id: string; weight_g: number };
  const saved = new Map((current.data as Saved[]).map((row) => [pairKey(row), row]));
  const savedSkips = new Set((currentSkips.data as BoardSkip[]).map(pairKey));
  // The rows to write, each level's own copy in place of a main dish it has one of.
  const upserts = placed.map((row): BoardRow => {
    const copy = copyOf.get(`${row.dish_id}|${row.variant_id}`);
    return copy ? { ...row, dish_id: copy.id, weight_g: Math.round(Number(copy.default_weight_g)) } : row;
  });
  const writes = new Map(upserts.map((row) => [pairKey(row), row]));
  // Someone else changed a meal this save would write, its dish or its skip (one unit per level and meal): nothing is
  // written. Unless the meal already holds exactly the row this save writes.
  const asStarted = (key: string) => samePair(saved.get(key), before.get(key)) && savedSkips.has(key) === beforeSkips.has(key);
  const asWritten = (key: string) => writes.has(key) && samePair(saved.get(key), writes.get(key)) && !savedSkips.has(key);
  if ([...changedKeys, ...changedSkips].some((key) => !asStarted(key) && !asWritten(key))) return { error: m.changedElsewhere };
  const addSkips = changedSkips.filter((key) => nextSkips.has(key)).map(split);
  const dropSkips = changedSkips.filter((key) => !nextSkips.has(key)).map(split);

  const after = new Map([...next, ...writes]);
  const gone = changedKeys.filter((key) => !next.has(key)).map((key) => saved.get(key)).filter((row): row is Saved => row !== undefined);
  const touched = new Set([
    ...upserts.map((row) => row.variant_id),
    ...gone.map((row) => row.variant_id),
    ...changedSkips.map((key) => split(key).variant_id),
  ]);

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
      error ??= t.common.saveFailed(deleteError.message);
    } else {
      wrote = true;
    }
  }
  // After the rows that go: the database refuses a skip where the level still has a dish (menu_skip_has_dish, 0046).
  if (addSkips.length > 0 && error === null) {
    // ignoreDuplicates: a skip someone added at this moment too is the same skip.
    const { error: skipError } = await supabase
      .from("menu_skips")
      .upsert(addSkips, { onConflict: "variant_id,cycle_day,slot", ignoreDuplicates: true });
    if (skipError) {
      console.error("menu board: skip insert failed", skipError.code);
      error = skipError.message.includes("menu_skip_has_dish") ? m.changedElsewhere : t.common.saveFailed(skipError.message);
    } else {
      wrote = true;
    }
  }
  for (const [variantId, slots] of Map.groupBy(dropSkips, (skip) => skip.variant_id)) {
    const { error: dropError } = await supabase
      .from("menu_skips")
      .delete()
      .eq("cycle_day", day)
      .eq("variant_id", variantId)
      .in("slot", slots.map((skip) => skip.slot));
    if (dropError) {
      console.error("menu board: skip delete failed", dropError.code);
      error ??= t.common.saveFailed(dropError.message);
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
  return error ? { error, wrote } : { ok: m.daySaved(day), wrote, rows: [...after.values()] };
}
