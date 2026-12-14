"use server";

import { refresh, updateTag } from "next/cache";
import { getAdminDictionary } from "@/i18n/admin";
import { CATALOG_TAG } from "@/lib/data/catalog";
import { MAX_CYCLE_DAYS } from "@/lib/data/types";
import { notifySiteChange } from "@/lib/indexnow/ping";
import { scheduleTelegramDrain } from "@/lib/telegram/drain";
import { requireOwner } from "./auth";
import { readCycleLength } from "./menu-cycle";

/*
 * The menu cycle's length on Kitchen → Menu (docs/plans/menu-cycle-length.md), owner only. One call of
 * public.set_menu_cycle (migration 0049) writes the length and, when today's cycle day is past the new length, the
 * anchor (today becomes day 1), in one transaction; the database checks the owner and the range again. No menu row is
 * touched: days past the new length are kept and come back when the cycle is lengthened.
 */

export type CycleSaveState = { ok?: string; error?: string; days?: number };

export async function setMenuCycle(days: number): Promise<CycleSaveState> {
  const { supabase, staff } = await requireOwner();
  const m = getAdminDictionary(staff.locale).menu;
  const length = Number.isInteger(days) ? readCycleLength(String(days)) : null;
  if (length === null) return { error: m.cycleLength.invalid(MAX_CYCLE_DAYS) };

  const { data, error } = await supabase.rpc("set_menu_cycle", { p_days: length });
  if (error) {
    console.error("menu cycle: save failed", error.code, error.message);
    if (error.code === "42501") return { error: m.cycleLength.denied };
    if (error.code === "22023") return { error: m.cycleLength.invalid(MAX_CYCLE_DAYS) };
    return { error: m.cycleLength.failed };
  }
  const saved = typeof (data as { days?: unknown } | null)?.days === "number" ? (data as { days: number }).days : length;

  // The site reads both settings through the catalogue cache: the days on /menu, "Day n of N", the home page's chips.
  updateTag(CATALOG_TAG);
  notifySiteChange({ kind: "setting", name: "cycleDays" });
  refresh();
  // The change notice of the save (migration 0042: the settings audit), after the response.
  scheduleTelegramDrain();
  return { ok: m.cycleLength.saved(saved), days: saved };
}
